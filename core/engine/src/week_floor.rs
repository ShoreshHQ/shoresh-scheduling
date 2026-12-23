//! Step 8's floor (GEN-8.19 to 8.23, `weekFloor.js`): a full build is never emptier than the week
//! as it was imported. When the first build fills fewer cells than the imported week, a second
//! build starts from it: what the director keeps stays, the imported week's activity goes into
//! every other cell where it is still allowed, and the rest is filled as "fill the open cells"
//! fills it. [`crate::steps`] runs it and compares the two.

use std::rc::Rc;

use serde_json::Value;

use crate::cell::{CARRIES_ON, starts_activity};
use crate::checks::{CheckModel, Checked, ShownDay, counted_cells};
use crate::grid::{identity, read_row, slot};
use crate::js::{Ledger, text, truthy};
use crate::read::Model;
use crate::setup::Activity;
use crate::setup::{Day, list};
use crate::week_fixed::read_grid;
use crate::week_options::allowed;
use crate::week_rules::rule;
use crate::week_state::{Act, Day as WeekDay, Group, Kept, Period, WeekState};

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

/// An imported activity placement: its group, first period, activity and length.
struct Placement {
    group: Group,
    period: Period,
    act: Act,
    length: usize,
}

/// The imported week's activity placements, day, then group in build order, then time block
/// (placementsOf): those of an activity still set up, in a block this week has.
fn placements_of(st: &WeekState, import_days: &[Day]) -> Vec<Placement> {
    let board = &st.board;
    let mut out = Vec::new();
    // The frames match (sameFrame), so the imported day's blocks are this week's.
    for (d, day) in board.week_days().zip(import_days) {
        for group in board.grid_groups() {
            let Some(cells) = day.cells.get(board.group_id(group)) else {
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
                let here = board.periods_of(d).get(b).copied();
                let Some(period) = here.or_else(|| board.period_called(d, "undefined")) else {
                    continue;
                };
                let Some(act) = board.act_with_id(cell.item.get("id").unwrap_or(&Value::Null))
                else {
                    continue;
                };
                out.push(Placement {
                    group,
                    period,
                    act,
                    length,
                });
            }
        }
    }
    out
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
    let board = Rc::clone(&st.board);
    for p in placements_of(&st, import_days) {
        let k = board.cell(p.group, p.period);
        // A count of blocks: small, so exactly a float.
        #[allow(clippy::cast_precision_loss)]
        let same_length = board.act(p.act).span == p.length as f64;
        if !same_length || !st.to_fill.has(k) || st.assigned.has(k) {
            continue;
        }
        if allowed(&mut st, p.act, p.group, p.period).is_none() {
            continue;
        }
        st.place(p.act, p.group, p.period);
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
    let board = &st.board;
    board
        .week_days()
        .zip(&model.days)
        .map(|(d, day)| {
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
                    let g = board.group_called(&text(group.get("id")));
                    let cells: Vec<String> = board
                        .periods_of(d)
                        .iter()
                        .map(|&p| {
                            let Some(k) = g.map(|g| board.cell(g, p)) else {
                                return String::new();
                            };
                            if let Some(Kept { item, head }) = st.kept_cells.get(k) {
                                if !*head {
                                    return CARRIES_ON.to_owned();
                                }
                                // A kept activity shows its name as setup has it now.
                                let current = (item.get("kind").and_then(Value::as_str)
                                    == Some("A"))
                                .then(|| board.act_with_id(item.get("id").unwrap_or(&Value::Null)))
                                .flatten();
                                return number_of(current.map_or_else(
                                    || item.clone(),
                                    |a| activity_item(board.act(a)),
                                ));
                            }
                            let Some(&act) = st.assigned.get(k) else {
                                return String::new();
                            };
                            if st.span_tails.has(k) {
                                return CARRIES_ON.to_owned();
                            }
                            number_of(activity_item(board.act(act)))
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
    let board = &st.board;
    for (k, Kept { item, head }) in st.kept_cells.iter() {
        if *head && item.get("kind").and_then(Value::as_str) == Some("A") {
            let cut = board.cut(k);
            let date = cut
                .day
                .and_then(|d: WeekDay| model.days.get(board.day_number(d)))
                .map_or_else(|| "undefined".to_owned(), |day| text(Some(&day.date)));
            let (g, b) = (board.group_text(cut.group), board.block(cut.period));
            let key = format!("{date}|{g}|{b}");
            if !locked.contains(&key) {
                locked.push(key);
            }
        }
    }
    locked
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use crate::setup::read_parts_of_day;
    use serde_json::json;

    /// An empty week and the week as imported (its groups in another order): g3's swim at b0
    /// with the lake already full, two hikes one block long (hike runs two), an activity setup no
    /// longer has, g2's activity at a weekly max of 0, g2's arts at a hall g1's arts fills in an
    /// overlapping block, and g3's swim in a block it is away.
    const CAMP: &str = r#"{"programId": "p", "weekId": "w", "mode": "full", "groups": [{"id": "g1", "name": "G1", "division": "jr"}, {"id": "g2", "name": "G2", "division": "sr"}, {"id": "g3", "name": "G3", "division": "jr", "availability": "MorningOnly"}], "timeBlocks": [{"id": "b0", "partOfDay": "Morning"}, {"id": "b1", "partOfDay": "Morning"}, {"id": "b2", "partOfDay": "Morning"}, {"id": "b3", "partOfDay": "Afternoon"}], "activities": [{"id": "swim", "name": "Swim", "location": "lake", "groupsAtOnce": 1, "timesPerWeekMin": 2, "timesPerWeekMax": 1, "sortOrder": 1}, {"id": "arts", "name": "Arts", "location": "hall", "groupsAtOnce": 3, "sameDivisionOnly": true, "sortOrder": 2}, {"id": "hike", "name": "Hike", "location": "trail", "length": 2, "groupsAtOnce": 2, "sortOrder": 3, "timesPerWeekMin": 1}, {"id": "zero", "name": "Zero", "timesPerWeekMax": 0, "sortOrder": 4}, {"id": "offy", "name": "Offy", "sortOrder": 5, "offTimes": [{"id": "o1", "activity": "offy", "timeBlock": "b0", "day": "Monday"}]}], "locations": [{"id": "lake", "groupsThatFit": 1}, {"id": "hall", "groupsThatFit": 1}, {"id": "trail", "groupsThatFit": 2}], "locks": [{"date": "2026-07-06", "groupId": "g1", "blockId": "b3"}], "days": [{"dateValue": "2026-07-06", "blocks": [{"id": "b0", "startTime": "09:00", "endTime": "10:00"}, {"id": "b1", "startTime": "10:00", "endTime": "11:00"}, {"id": "b2", "startTime": "10:30", "endTime": "11:30"}, {"id": "b3", "startTime": "13:00", "endTime": "14:00"}], "groups": [{"id": "g1", "name": "G1"}, {"id": "g2", "name": "G2"}, {"id": "g3", "name": "G3"}], "items": [{"kind": "A", "id": "swim", "name": "Swim"}, {"kind": "A", "id": "arts", "name": "Arts"}, {"kind": "A", "id": "hike", "name": "Hike"}, {"kind": "A", "id": "zero", "name": "Zero"}, {"kind": "A", "id": "offy", "name": "Offy"}, {"kind": "F", "id": "fx", "name": "Flag"}], "rows": ["", "", ""]}], "eligibilities": [{"id": "e1", "activity": "hike", "group": "g1"}], "imported": [{"dateValue": "2026-07-06", "blocks": [{"id": "b0", "startTime": "09:00", "endTime": "10:00"}, {"id": "b1", "startTime": "10:00", "endTime": "11:00"}, {"id": "b2", "startTime": "10:30", "endTime": "11:30"}, {"id": "b3", "startTime": "13:00", "endTime": "14:00"}], "groups": [{"id": "g3", "name": "G3"}, {"id": "g2", "name": "G2"}, {"id": "g1", "name": "G1"}], "items": [{"kind": "A", "id": "swim", "name": "Swim"}, {"kind": "A", "id": "hike", "name": "Hike"}, {"kind": "A", "id": "gone", "name": "Gone"}, {"kind": "A", "id": "zero", "name": "Zero"}, {"kind": "A", "id": "arts", "name": "Arts"}], "rows": ["1,2,3,1", "2,4,5,", "1,5,,"]}]}"#;

    /// GEN-8.21: what today's JavaScript seeds from CAMP (weekFloor.js seedFromImport): g1's swim
    /// and arts only, after 4 rule checks.
    #[test]
    fn gen_8_21_seeds_only_what_every_limit_allows() {
        let camp: Value = serde_json::from_str(CAMP).unwrap();
        let model = read_setup(&camp).unwrap();
        let imported: Vec<&Value> = list(camp.get("imported")).iter().collect();
        let days = crate::setup::read_days(&imported, &read_parts_of_day(camp.get("timeBlocks")));
        let (st, placed) = seed_from_import(&model, &days);
        assert_eq!(placed, 2);
        let assigned: Vec<(String, String)> = st
            .assigned
            .iter()
            .map(|(k, a)| (st.board.cell_text(k), st.board.act_text(*a).to_owned()))
            .collect();
        assert_eq!(
            assigned,
            [
                ("g1|0|b0".into(), "swim".into()),
                ("g1|0|b1".into(), "arts".into())
            ]
        );
        assert_eq!(st.rule_checks, 4);
    }

    /// actById (weekState.js) is a Map: of two activities sharing an id the last wins, and a
    /// number id is not its text. Swim set up twice, two blocks long then one: the imported
    /// one-block swim is seeded as the second; a swim whose id is the number 1 is no swim "1".
    #[test]
    fn gen_8_21_finds_an_activity_as_act_by_id_does() {
        let mut camp: Value = serde_json::from_str(CAMP).unwrap();
        let mut twice = camp["activities"][0].clone();
        twice["length"] = json!(2);
        camp["activities"].as_array_mut().unwrap().insert(0, twice);
        let model = read_setup(&camp).unwrap();
        let st = WeekState::new(&model);
        // Today's JavaScript builds them in this order (sameness.js: activities sharing an id
        // share the last one's settings key).
        let order: Vec<String> = st
            .board
            .acts()
            .map(|a| format!("{}{}", st.board.act_text(a), st.board.act(a).span))
            .collect();
        assert_eq!(
            order,
            ["zero1", "offy1", "arts1", "swim2", "swim1", "hike2"]
        );
        let swim = st.board.act_with_id(&json!("swim")).unwrap();
        assert_eq!(st.board.length(swim), 1);
        assert!(st.board.act_with_id(&json!(1)).is_none());
        let imported: Vec<&Value> = list(camp.get("imported")).iter().collect();
        let days = crate::setup::read_days(&imported, &read_parts_of_day(camp.get("timeBlocks")));
        let (st, placed) = seed_from_import(&model, &days);
        assert_eq!(placed, 2);
        assert_eq!(st.held("g1", 0, "b0"), Some("swim"));
    }

    /// GEN-8.20: the frame is the days, each day's blocks in order and its groups in any order;
    /// a day that couldn't be read never matches.
    #[test]
    fn gen_8_20_same_frame() {
        let camp: Value = serde_json::from_str(CAMP).unwrap();
        let day = &camp["days"][0];
        let imported = &camp["imported"][0];
        assert!(same_frame(&[day], &[imported]));
        assert!(!same_frame(&[day], &[]));
        let mut other = imported.clone();
        other["blocks"] = json!([{ "id": "b1" }, { "id": "b0" }, { "id": "b2" }, { "id": "b3" }]);
        assert!(!same_frame(&[day], &[&other]));
        let mut other = imported.clone();
        other["groups"] = json!([{ "id": "g1" }, { "id": "g2" }]);
        assert!(!same_frame(&[day], &[&other]));
        let mut other = imported.clone();
        other["dateValue"] = json!("2026-07-07");
        assert!(!same_frame(&[day], &[&other]));
        let mut other = imported.clone();
        other["problem"] = json!("unreadable");
        assert!(!same_frame(&[day], &[&other]));
        // A day more in the imported week, though every day of this week matches.
        let mut more = imported.clone();
        more["dateValue"] = json!("2026-07-07");
        assert!(!same_frame(&[day], &[imported, &more]));
    }

    /// GEN-8.19: the imported week's count, over the cells this week counts: a cell an activity
    /// carries on into counts, a fixed activity's or an away cell doesn't.
    #[test]
    fn gen_8_19_counts_the_imported_week_over_this_weeks_cells() {
        let camp: Value = serde_json::from_str(CAMP).unwrap();
        let model = read_setup(&camp).unwrap();
        let parts = read_parts_of_day(camp.get("timeBlocks"));
        let cx = crate::why::check_model(&camp, &model, &parts, Vec::new());
        // A row has a cell per time block (as a written week's do): `""` is one Open cell.
        let mut day = camp["days"][0].clone();
        day["rows"] = json!([",,,", ",,,", ",,,"]);
        let days = vec![ShownDay::read(&day)];
        let mut imported = camp["imported"][0].clone();
        imported["rows"] = json!(["1,^,3,1", ",,,", "1,5,,"]);
        // g3: swim, its carry-on, an unknown activity (an activity all the same); b3 away.
        // g1: swim, arts; b3 locked Open.
        assert_eq!(imported_filled(&cx, &days, &[&imported]), 5);
    }

    fn checked(filled: usize, short: &[(&str, f64)], max_bends: usize) -> Checked {
        let mut rest = serde_json::Map::new();
        rest.insert("cells".into(), json!({ "filled": filled }));
        let by: Vec<Value> = short
            .iter()
            .map(|(g, m)| json!({ "activityId": "a", "groupId": g, "missing": m }))
            .collect();
        rest.insert("stillNeeded".into(), json!(vec![""; by.len()]));
        rest.insert("stillNeededBy".into(), Value::Array(by));
        Checked {
            placements: Vec::new(),
            bends: (0..max_bends)
                .map(|i| (i.to_string(), vec![rule::WEEKLY_MAX]))
                .collect(),
            flags: Vec::new(),
            whole_flags: Vec::new(),
            rest,
        }
    }

    /// GEN-8.4 (engine.js worse): more lines still needed is worse; as many, more bends.
    #[test]
    fn gen_8_4_worse_weighs_lines_then_bends() {
        assert!(worse(
            &checked(0, &[("g", 1.0), ("g", 1.0)], 0),
            &checked(0, &[("g", 1.0)], 5)
        ));
        assert!(!worse(
            &checked(0, &[("g", 1.0)], 5),
            &checked(0, &[("g", 1.0), ("g", 1.0)], 0)
        ));
        assert!(worse(
            &checked(0, &[("g", 1.0)], 3),
            &checked(0, &[("g", 1.0)], 2)
        ));
        assert!(!worse(
            &checked(0, &[("g", 1.0)], 2),
            &checked(0, &[("g", 1.0)], 2)
        ));
    }

    /// GEN-8.22: more cells filled wins; as many, fewer groups short, then fewer sessions short,
    /// then fewer weekly-limit bends; a tie keeps the first build.
    #[test]
    fn gen_8_22_fuller_breaks_each_tie_in_order() {
        assert!(fuller(&checked(5, &[("g1", 9.0)], 9), &checked(4, &[], 0)));
        assert!(!fuller(&checked(4, &[], 0), &checked(5, &[("g1", 9.0)], 9)));
        assert!(fuller(
            &checked(5, &[("g1", 5.0), ("g1", 1.0)], 9),
            &checked(5, &[("g1", 1.0), ("g2", 1.0)], 0)
        ));
        assert!(fuller(
            &checked(5, &[("g1", 1.0)], 9),
            &checked(5, &[("g2", 2.0)], 0)
        ));
        assert!(fuller(
            &checked(5, &[("g1", 1.0)], 1),
            &checked(5, &[("g2", 1.0)], 2)
        ));
        assert!(!fuller(
            &checked(5, &[("g1", 1.0)], 2),
            &checked(5, &[("g2", 1.0)], 2)
        ));
    }
}
