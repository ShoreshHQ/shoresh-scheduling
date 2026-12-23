//! Step 8's floor (GEN-8.19 to 8.23, `weekFloor.js`): a full build is never emptier than the week
//! as it was imported. When the first build fills fewer cells than the imported week, a second
//! build starts from it: what the director keeps stays, the imported week's activity goes into
//! every other cell where it is still allowed, and the rest is filled as "fill the open cells"
//! fills it. [`crate::week_reference::steps`] runs it and compares the two.

use serde_json::Value;

use crate::cell::{CARRIES_ON, starts_activity};
use crate::checks::{CheckModel, Checked, ShownDay, counted_cells};
use crate::grid::{identity, read_row, slot};
use crate::js::{Ledger, text, truthy};
use crate::read::Model;
use crate::setup::Activity;
use crate::setup::{Day, list};
use crate::week_reference::week_fixed::read_grid;
use crate::week_reference::week_options::allowed;
use crate::week_reference::week_state::{WeekState, block_text, cell_key};
use crate::week_rules::rule;

/// `list.map(x => x.id).join("|")`: a missing or null id joins as "".
fn ids(list_of: &[Value]) -> Vec<String> {
    list_of
        .iter()
        .map(|x| match x.get("id") {
            None | Some(Value::Null) => String::new(),
            Some(v) => text(Some(v)),
        })
        .collect()
}

/// A day's frame: its time blocks' ids in order, and its groups' ids sorted (frameOf).
fn frame_of(day: &Value) -> (String, String) {
    let mut groups = ids(list(day.get("groups")));
    // `.sort()` with no comparator: by UTF-16 code units.
    groups.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));
    (ids(list(day.get("blocks"))).join("|"), groups.join("|"))
}

/// GEN-8.20: whether the imported week's days, time blocks and groups are still this week's.
/// A day that couldn't be read is not a match (sameFrame).
pub fn same_frame(days: &[&Value], imported: &[&Value]) -> bool {
    if days.len() != imported.len() {
        return false;
    }
    days.iter().all(|day| {
        // A Map by date: the last day of a date wins.
        let other = imported
            .iter()
            .rev()
            .find(|o| o.get("dateValue") == day.get("dateValue"));
        let Some(other) = other else { return false };
        if truthy(other.get("problem")) || truthy(day.get("problem")) {
            return false;
        }
        frame_of(day) == frame_of(other)
    })
}

/// What each of group g's cells holds on a day (`grid.js` slots).
fn slots(day: &Value, g: usize) -> Vec<String> {
    read_row(list(day.get("rows")).get(g), day.get("items"))
        .iter()
        .map(|c| slot(c.as_ref()))
        .collect()
}

/// GEN-8.19: how many of the cells this week counts the imported week holds an activity in
/// (importedFilled). cx: the first build's check model; days: its written week.
pub fn imported_filled(cx: &CheckModel<'_>, days: &[ShownDay], imported: &[&Value]) -> usize {
    let mut rows: Ledger<Vec<String>> = Ledger::new();
    counted_cells(days, cx)
        .iter()
        .filter(|c| {
            let date = days.get(c.d).map(|d| &d.date_value);
            let k = format!("{}|{}", text(date), c.group_id);
            if !rows.has(&k) {
                // A Map by date: the last day of a date wins.
                let other = imported.iter().rev().find(|o| o.get("dateValue") == date);
                // The group by its id as the day holds it.
                let group = days.get(c.d).map(|d| d.group_value(&c.group_id));
                let g = other.and_then(|o| {
                    list(o.get("groups"))
                        .iter()
                        .position(|x| x.get("id") == group.as_ref())
                });
                let row = match (other, g) {
                    (Some(o), Some(g)) => slots(o, g),
                    _ => Vec::new(),
                };
                rows.set(k.clone(), row);
            }
            let slot = rows
                .get(&k)
                .and_then(|r| r.get(c.b))
                .cloned()
                .unwrap_or_default();
            starts_activity(slot.strip_prefix(CARRIES_ON).unwrap_or(&slot))
        })
        .count()
}

/// An imported activity placement: its day, group, first block, activity and length.
struct Placement {
    d: usize,
    group_id: Value,
    block: String,
    act_id: Value,
    length: usize,
}

/// The imported week's activity placements, day, then group in build order, then time block
/// (placementsOf).
fn placements_of(model: &Model, import_days: &[Day]) -> Vec<Placement> {
    let mut out = Vec::new();
    for (d, day) in import_days.iter().enumerate() {
        for group_id in &model.group_ids {
            let Some(cells) = day.cells.get(group_id) else {
                continue;
            };
            for (b, cell) in cells.iter().enumerate() {
                let Some(cell) = cell else { continue };
                if cell.carries_on || cell.item.get("kind").and_then(Value::as_str) != Some("A") {
                    continue;
                }
                let mut length = 1;
                while cells
                    .get(b + length)
                    .is_some_and(|c| c.as_ref().is_some_and(|c| c.carries_on))
                {
                    length += 1;
                }
                // The frames match (sameFrame), so the imported day's blocks are this week's.
                let block = model
                    .days
                    .get(d)
                    .and_then(|day| day.blocks.get(b))
                    .map_or_else(|| "undefined".to_owned(), block_text);
                out.push(Placement {
                    d,
                    group_id: group_id.clone(),
                    block,
                    act_id: cell.item.get("id").cloned().unwrap_or(Value::Null),
                    length,
                });
            }
        }
    }
    out
}

/// An activity as built by its id as JavaScript's `actById` finds it: a Map keyed by the raw id
/// (1 and "1" differ), the last activity of an id winning.
fn act_by_id<'a>(st: &'a WeekState, id: &Value) -> Option<&'a Activity> {
    st.acts.iter().rev().find(|a| a.id == *id)
}

/// GEN-8.21: the week a seeded build starts from (seedFromImport): this week's days with every
/// activity a full build would clear taken out, then the imported week's activity in each cell
/// still free where every limit allows it (a weekly max may be gone over; a max of 0 never is,
/// LOCK-4.12). Returns the state, whose kept cells are the director's, and how many went in.
pub fn seed_from_import(model: &Model, import_days: &[Day]) -> (WeekState, usize) {
    let mut full = model.clone();
    full.mode = "full";
    let mut st = WeekState::new(&full);
    read_grid(&mut st);
    let mut placed = 0;
    for p in placements_of(model, import_days) {
        let Some(act) = act_by_id(&st, &p.act_id).cloned() else {
            continue;
        };
        let k = cell_key(&text(Some(&p.group_id)), p.d, &p.block);
        // A count of blocks: small, so exactly a float.
        #[allow(clippy::cast_precision_loss)]
        let same_length = act.span == p.length as f64;
        let open = st.open_slot_by_key.as_ref().is_some_and(|s| s.has(&k));
        if !same_length || !open || st.assigned.has(&k) {
            continue;
        }
        if allowed(&mut st, &act, &p.group_id, p.d, &p.block).is_none() {
            continue;
        }
        st.place(&act, &text(Some(&p.group_id)), p.d, &p.block);
        placed += 1;
    }
    (st, placed)
}

/// Cells filled of a checked week (`cells.filled`).
pub fn filled(c: &Checked) -> usize {
    c.rest
        .get("cells")
        .and_then(|x| x.get("filled"))
        .and_then(Value::as_u64)
        .and_then(|n| usize::try_from(n).ok())
        .unwrap_or(0)
}

/// GEN-8.22: whether checked week a (the build from the imported week) is kept over b (the first
/// build): more cells filled; as many, fewer groups short of a weekly minimum, then fewer
/// sessions short, then fewer weekly-limit bends; still a tie keeps the first (fuller).
pub fn fuller(a: &Checked, b: &Checked) -> bool {
    let rank = |c: &Checked| -> [f64; 4] {
        let short = list(c.rest.get("stillNeededBy"));
        let mut groups: Vec<&Value> = Vec::new();
        for n in short {
            let g = n.get("groupId").unwrap_or(&Value::Null);
            if !groups.contains(&g) {
                groups.push(g);
            }
        }
        let weekly = c
            .bends
            .iter()
            .flat_map(|(_, rules)| rules.iter())
            .filter(|r| **r == rule::WEEKLY_MAX)
            .count();
        // Counts of cells, groups and bends: small, so exactly floats.
        #[allow(clippy::cast_precision_loss)]
        [
            -(filled(c) as f64),
            groups.len() as f64,
            short.iter().fold(0.0, |s, n| {
                s + n.get("missing").and_then(Value::as_f64).unwrap_or(f64::NAN)
            }),
            weekly as f64,
        ]
    };
    let (ra, rb) = (rank(a), rank(b));
    for (x, y) in ra.iter().zip(rb.iter()) {
        // `!==` then `<`, as JavaScript compares: NaN differs from everything and is never less.
        if x != y {
            return x < y;
        }
    }
    false
}

/// GEN-8.4 (`engine.js` worse): a leaves more lines still needed, or as many with more bends.
pub fn worse(a: &Checked, b: &Checked) -> bool {
    let short = |c: &Checked| list(c.rest.get("stillNeeded")).len();
    let bends = |c: &Checked| c.bends.iter().map(|(_, r)| r.len()).sum::<usize>();
    if short(a) != short(b) {
        return short(a) > short(b);
    }
    bends(a) > bends(b)
}

/// An activity as a written week names it (`engine.js` activityItem).
fn activity_item(act: &Activity) -> Value {
    serde_json::json!({ "kind": "A", "id": act.id, "name": act.name, "gone": false })
}

/// Each day in Manual Build's shape: items in the order cells first use them, rows rebuilt
/// (`engine.js` writeDays).
pub fn write_days(model: &Model, st: &WeekState) -> Vec<Value> {
    model
        .days
        .iter()
        .map(|day| {
            let mut items: Vec<Value> = Vec::new();
            let mut numbers: Ledger<usize> = Ledger::new();
            let mut number_of = |item: Value| -> String {
                let id = identity(&item);
                if let Some(n) = numbers.get(&id) {
                    return n.to_string();
                }
                items.push(item);
                numbers.set(id, items.len());
                items.len().to_string()
            };
            let rows: Vec<Value> = list(day.frame.get("groups"))
                .iter()
                .map(|group| {
                    let g = text(group.get("id"));
                    let cells: Vec<String> = day
                        .blocks
                        .iter()
                        .map(|block| {
                            let k = crate::week_reference::week_state::cell_key(
                                &g,
                                day.index,
                                &crate::week_reference::week_state::block_text(block),
                            );
                            if let Some((item, head)) = st.kept_cells.get(&k) {
                                if !*head {
                                    return CARRIES_ON.to_owned();
                                }
                                // A kept activity shows its name as setup has it now.
                                let current = (item.get("kind").and_then(Value::as_str)
                                    == Some("A"))
                                .then(|| act_by_id(st, item.get("id").unwrap_or(&Value::Null)))
                                .flatten();
                                return number_of(
                                    current.map_or_else(|| item.clone(), activity_item),
                                );
                            }
                            let Some(act_id) = st.assigned.get(&k).filter(|a| !a.is_empty()) else {
                                return String::new();
                            };
                            if st.span_tails.has(&k) {
                                return CARRIES_ON.to_owned();
                            }
                            st.act_by_id(act_id)
                                .and_then(|i| st.acts.get(i))
                                .map_or_else(String::new, |a| number_of(activity_item(a)))
                        })
                        .collect();
                    Value::from(cells.join(","))
                })
                .collect();
            let mut out = day.frame.as_object().cloned().unwrap_or_default();
            out.insert("items".into(), Value::Array(items));
            out.insert("rows".into(), Value::Array(rows));
            Value::Object(out)
        })
        .collect()
}

/// The placements (head keys "date|groupId|firstBlockId") of activities a build kept
/// (`engine.js` lockedPlacements).
pub fn locked_placements(model: &Model, st: &WeekState) -> Vec<String> {
    let mut locked = Vec::new();
    for (k, (item, head)) in st.kept_cells.iter() {
        if *head && item.get("kind").and_then(Value::as_str) == Some("A") {
            let mut it = k.split('|');
            let (Some(g), Some(d), Some(b)) = (it.next(), it.next(), it.next()) else {
                continue;
            };
            let date = d
                .parse::<usize>()
                .ok()
                .and_then(|d| model.days.get(d))
                .map_or_else(|| "undefined".to_owned(), |day| text(Some(&day.date)));
            let key = format!("{date}|{g}|{b}");
            if !locked.contains(&key) {
                locked.push(key);
            }
        }
    }
    locked
}
