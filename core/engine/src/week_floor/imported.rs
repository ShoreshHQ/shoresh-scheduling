//! The week as it was imported, beside this week as built: whether its frame is still this week's,
//! and how full it was.

use std::collections::HashMap;

use crate::cell::{owner, starts_activity};
use crate::checks::{CheckModel, ShownDay, counted_cells};
use crate::order::sort_by;

/// The imported day of this day's date.
fn same_day<'i>(day: &ShownDay, imported: &'i [ShownDay]) -> Option<&'i ShownDay> {
    let mut imported = imported.iter();
    imported.find(|other| other.date_value == day.date_value)
}

/// A day's frame: its time blocks' ids in order, and its groups' ids in any order.
fn frame_of(day: &ShownDay) -> [Vec<&str>; 2] {
    let blocks = day.blocks.iter().map(|b| b.id.as_str()).collect();
    let mut groups: Vec<&str> = day.groups.iter().map(|g| g.id.as_str()).collect();
    sort_by(&mut groups, Ord::cmp);
    [blocks, groups]
}

/// GEN-8.20: whether the imported week's days, time blocks and groups are still this week's. A
/// day that couldn't be read matches none.
pub(super) fn same_frame(days: &[ShownDay], imported: &[ShownDay]) -> bool {
    let same = |a: &ShownDay, b: &ShownDay| !a.problem && !b.problem && frame_of(a) == frame_of(b);
    let mut days_in_order = days.iter();
    days.len() == imported.len()
        && days_in_order.all(|day| same_day(day, imported).is_some_and(|other| same(day, other)))
}

/// The imported row of a group on this day's date; empty when it has none.
fn row_of<'i>(day: &ShownDay, group: &str, imported: &'i [ShownDay]) -> &'i [String] {
    let row = same_day(day, imported).and_then(|other| other.slots.get(other.row_of(group)?));
    row.map_or(&[], Vec::as_slice)
}

/// GEN-8.19: how many of the cells this week counts the imported week held an activity in, one
/// carrying on included. `days`: the first build's week; `m`: what it is checked with.
pub(super) fn filled(m: &CheckModel<'_>, days: &[ShownDay], imported: &[ShownDay]) -> usize {
    // A group's row on a day is asked for at each of its cells.
    let mut rows: HashMap<(usize, String), &[String]> = HashMap::new();
    let mut count = 0;
    for c in counted_cells(days, m) {
        let Some(day) = days.get(c.d) else { continue };
        let row = rows
            .entry((c.d, c.group_id.clone()))
            .or_insert_with(|| row_of(day, &c.group_id, imported));
        let held = row.get(c.b);
        count += usize::from(held.is_some_and(|slot| starts_activity(owner(slot))));
    }
    count
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::super::tests::CAMP;
    use super::*;
    use crate::read::read_setup;
    use crate::setup::read_parts_of_day;

    /// GEN-8.20: the frame is the days, each day's blocks in order and its groups in any order;
    /// a day that couldn't be read never matches.
    #[test]
    fn gen_8_20_same_frame() {
        let same_frame = |days: &[&Value], imported: &[&Value]| {
            let [days, imported] =
                [days, imported].map(|l| l.iter().map(|d| ShownDay::read(d)).collect::<Vec<_>>());
            super::same_frame(&days, &imported)
        };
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
        assert_eq!(filled(&cx, &days, &[ShownDay::read(&imported)]), 5);
    }
}
