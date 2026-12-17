//! Step 8's floor (GEN-8.19 to 8.23, `weekFloor.js`): a full build is never emptier than the week
//! as it was imported. When the first build fills fewer cells than the imported week, a second
//! build starts from it: what the director keeps stays, the imported week's activity goes into
//! every other cell where it is still allowed, and the rest is filled as "fill the open cells"
//! fills it. [`crate::steps`] runs it and compares the two.

use serde_json::Value;

use crate::cell::{CARRIES_ON, starts_activity};
use crate::checks::{CheckModel, Checked, counted_cells, slots};
use crate::js::{Ledger, text, truthy};
use crate::read::Model;
use crate::setup::{Day, list};
use crate::week_fixed::read_grid;
use crate::week_options::allowed;
use crate::week_rules::rule;
use crate::week_state::{WeekState, block_text, cell_key};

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

/// GEN-8.19: how many of the cells this week counts the imported week holds an activity in
/// (importedFilled). cx: the first build's check model; days: its written week.
pub fn imported_filled(cx: &CheckModel, days: &[Value], imported: &[&Value]) -> usize {
    let mut rows: Ledger<Vec<String>> = Ledger::new();
    counted_cells(cx, days)
        .iter()
        .filter(|c| {
            let date = c.day.get("dateValue");
            let k = format!("{}|{}", text(date), text(Some(&c.group_id)));
            if !rows.has(&k) {
                let other = imported.iter().rev().find(|o| o.get("dateValue") == date);
                let g = other.and_then(|o| {
                    list(o.get("groups"))
                        .iter()
                        .position(|x| x.get("id") == Some(&c.group_id))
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
        // actById: by the activity's own id.
        let Some(act) = st.acts.iter().find(|a| a.id == p.act_id).cloned() else {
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

/// GEN-8.22: whether checked week a (the build from the imported week) is kept over b (the first
/// build): more cells filled; as many, fewer groups short of a weekly minimum, then fewer
/// sessions short, then fewer weekly-limit bends; still a tie keeps the first (fuller).
pub fn fuller(a: &Checked, b: &Checked) -> bool {
    let rank = |c: &Checked| -> [f64; 4] {
        let mut groups: Vec<&Value> = Vec::new();
        for (g, _, _) in &c.still_needed_by {
            if !groups.contains(&g) {
                groups.push(g);
            }
        }
        // Counts of cells, groups and bends: small, so exactly floats.
        #[allow(clippy::cast_precision_loss)]
        [
            -(c.filled as f64),
            groups.len() as f64,
            c.still_needed_by.iter().fold(0.0, |s, (_, _, m)| s + m),
            c.bends_of(rule::WEEKLY_MAX) as f64,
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
            .map(|(k, v)| (k.clone(), v.clone()))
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
        let st = WeekState::new(&model);
        let cx = CheckModel::new(&model, &parts, &st);
        // A row has a cell per time block (as a written week's do): `""` is one Open cell.
        let mut day = camp["days"][0].clone();
        day["rows"] = json!([",,,", ",,,", ",,,"]);
        let days = vec![day];
        let mut imported = camp["imported"][0].clone();
        imported["rows"] = json!(["1,^,3,1", ",,,", "1,5,,"]);
        // g3: swim, its carry-on, an unknown activity (an activity all the same); b3 away.
        // g1: swim, arts; b3 locked Open.
        assert_eq!(imported_filled(&cx, &days, &[&imported]), 5);
    }

    fn checked(filled: usize, short: &[(&str, f64)], max_bends: usize) -> Checked {
        Checked {
            bends: vec![(
                rule::WEEKLY_MAX,
                (0..max_bends).map(|i| i.to_string()).collect(),
            )],
            still_needed_by: short
                .iter()
                .map(|(g, m)| (Value::from(*g), Value::from("a"), *m))
                .collect(),
            filled,
        }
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
