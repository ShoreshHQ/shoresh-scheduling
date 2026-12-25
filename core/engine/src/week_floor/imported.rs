//! The week as it was imported, beside this week as built: whether its frame is still this week's,
//! and how full it was.

use std::collections::HashMap;

use serde_json::Value;

use crate::cell::{owner, starts_activity};
use crate::checks::{CheckModel, ShownDay, ShownGroup, counted_cells};
use crate::js::compare_text;

/// The imported day of this day's date, the last if several have it.
fn same_day<'i>(day: &ShownDay, imported: &'i [ShownDay]) -> Option<&'i ShownDay> {
    let mut last_first = imported.iter().rev();
    last_first.find(|other| other.date_value == day.date_value)
}

/// A day's frame: its time blocks' ids in order, and its groups' ids in any order, each joined as
/// one text. An id that is null or missing is blank there.
fn frame_of(day: &ShownDay) -> [String; 2] {
    fn id<'d>(value: &Value, text: &'d str) -> &'d str {
        if value.is_null() { "" } else { text }
    }
    let blocks = day.blocks.iter().map(|b| id(&b.id_value, &b.id));
    let groups = day.groups.iter().map(|g| id(&g.id_value, &g.id));
    let (blocks, mut groups): (Vec<&str>, Vec<&str>) = (blocks.collect(), groups.collect());
    groups.sort_by(|a, b| compare_text(a, b));
    [blocks.join("|"), groups.join("|")]
}

/// GEN-8.20: whether the imported week's days, time blocks and groups are still this week's. A
/// day that couldn't be read matches none.
pub(super) fn same_frame(days: &[ShownDay], imported: &[ShownDay]) -> bool {
    let same = |a: &ShownDay, b: &ShownDay| !a.problem && !b.problem && frame_of(a) == frame_of(b);
    let mut days_in_order = days.iter();
    days.len() == imported.len()
        && days_in_order.all(|day| same_day(day, imported).is_some_and(|other| same(day, other)))
}

/// The imported row of a group on this day's date; empty when it has none. A group sent with no
/// id at all is never found.
fn row_of<'i>(day: &ShownDay, group: &str, imported: &'i [ShownDay]) -> &'i [String] {
    let id = day.group_value(group);
    let sent = |g: &ShownGroup| !(g.id_value.is_null() && g.id == "undefined");
    let row = same_day(day, imported).and_then(|other| {
        let mut groups = other.groups.iter();
        let at = groups.position(|g| sent(g) && g.id_value == id)?;
        other.slots.get(at)
    });
    row.map_or(&[], Vec::as_slice)
}

/// GEN-8.19: how many of the cells this week counts the imported week held an activity in, one
/// carrying on included. `days`: the first build's week; `m`: what it is checked with.
pub(super) fn filled(m: &CheckModel<'_>, days: &[ShownDay], imported: &[ShownDay]) -> usize {
    // Days of one date share the row the first of them found.
    let mut rows: HashMap<String, &[String]> = HashMap::new();
    let mut count = 0;
    for c in counted_cells(days, m) {
        let Some(day) = days.get(c.d) else { continue };
        let row = rows
            .entry(format!("{}|{}", day.date, c.group_id))
            .or_insert_with(|| row_of(day, &c.group_id, imported));
        let held = row.get(c.b);
        count += usize::from(held.is_some_and(|slot| starts_activity(owner(slot))));
    }
    count
}

#[cfg(test)]
mod tests {
    use serde_json::json;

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

    /// A week of one day and one group, sent as these.
    fn one_group(days: &[&Value]) -> Vec<ShownDay> {
        let day = |group: &&Value| {
            ShownDay::read(
                &json!({ "dateValue": "2026-07-06", "blocks": [{ "id": "b0" }],
                "groups": [group], "items": [{ "kind": "A", "id": "swim" }], "rows": ["1"] }),
            )
        };
        days.iter().map(day).collect()
    }

    /// GEN-8.20: a missing, a null and a blank id read alike in a frame, but a group sent with no
    /// id finds no row; days of one date share the last imported day's.
    #[test]
    fn gen_8_20_a_blank_id_in_a_frame() {
        let (missing, null, blank) = (json!({}), json!({ "id": null }), json!({ "id": "" }));
        let camp = json!({ "groups": [{ "id": "g" }], "activities": [{ "id": "swim" }],
                           "days": [{ "dateValue": "2026-07-06" }] });
        let model = read_setup(&camp).unwrap();
        let parts = read_parts_of_day(None);
        let cx = crate::why::check_model(&camp, &model, &parts, Vec::new());
        for (this, last_year, found) in [
            (&missing, &null, 1),
            (&null, &null, 1),
            (&blank, &blank, 1),
            (&null, &missing, 0),
            (&missing, &missing, 0),
            (&blank, &null, 0),
        ] {
            let (days, imported) = (one_group(&[this]), one_group(&[last_year]));
            assert!(same_frame(&days, &imported));
            assert_eq!(filled(&cx, &days, &imported), found, "{this} {last_year}");
        }
        // Two days of one date: the second has the row the first found, even for another id that
        // reads the same.
        let text = json!({ "id": "null" });
        let here = one_group(&[&null]);
        assert_eq!(filled(&cx, &one_group(&[&null, &text]), &here), 2);
        assert_eq!(filled(&cx, &one_group(&[&text, &null]), &here), 0);
        let days = one_group(&[&null, &null]);
        assert_eq!(filled(&cx, &days, &one_group(&[&missing, &null])), 2);
        assert_eq!(filled(&cx, &days, &one_group(&[&null, &missing])), 0);
    }

    /// GEN-8.20: a frame's ids are read with a "|" between them, blocks and groups alike, so an id
    /// that holds one reads as two ids.
    #[test]
    fn gen_8_20_a_bar_in_a_frames_id() {
        let week = |of: &str, ids: &[&str]| {
            let ids: Vec<Value> = ids.iter().map(|id| json!({ "id": id })).collect();
            let mut day = json!({ "dateValue": "2026-07-06", "blocks": [], "groups": [],
                                  "items": [], "rows": [] });
            day[of] = ids.into();
            vec![ShownDay::read(&day)]
        };
        for of in ["blocks", "groups"] {
            let one = week(of, &["a|b"]);
            assert!(same_frame(&one, &week(of, &["a", "b"])), "{of}");
            assert!(!same_frame(&one, &week(of, &["a"])), "{of}");
        }
    }
}
