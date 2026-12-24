//! GEN-8.21: the week the build from the imported week starts from.

use std::rc::Rc;

use crate::grid::activity_id;
use crate::kept::runs_of;
use crate::read::Model;
use crate::setup::Day;
use crate::week_fixed::read_grid;
use crate::week_options::allowed;
use crate::week_state::WeekState;

/// This week with only what the director keeps, then the imported week's activity in each cell
/// still free where every limit allows it (a weekly max may be gone over; a max of 0 never is,
/// LOCK-4.12), day by day, group by group in the build's order, block by block. One no longer
/// running, or of another length now, is left out. The cells kept in the state returned are the
/// director's. `model`: a full build's; `imported`: days of the same frame (GEN-8.20).
pub(super) fn seed(model: &Model, imported: &[Day]) -> WeekState {
    let mut st = WeekState::new(model);
    read_grid(&mut st);
    let board = Rc::clone(&st.board);
    for (d, day) in board.week_days().zip(imported) {
        for g in board.grid_groups() {
            let cells = day.cells.get(board.group_id(g));
            for run in runs_of(cells.map_or(&[], Vec::as_slice)) {
                let Some(a) = activity_id(&run.item).and_then(|id| board.act_with_id(id)) else {
                    continue;
                };
                // Frames alike can still differ in blocks when an id holds a "|": one past this
                // week's reads as a block with no id does.
                let here = board.periods_of(d).get(run.first).copied();
                let Some(p) = here.or_else(|| board.period_called(d, "undefined")) else {
                    continue;
                };
                let k = board.cell(g, p);
                let fits = board.length(a) == run.length;
                if fits
                    && st.to_fill.has(k)
                    && !st.assigned.has(k)
                    && allowed(&mut st, a, g, p).is_some()
                {
                    st.place(a, g, p);
                }
            }
        }
    }
    st
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::super::tests::CAMP;
    use super::*;
    use crate::read::read_setup;
    use crate::setup::{list, read_days, read_parts_of_day};

    /// GEN-8.21: what today's JavaScript seeds from CAMP (weekFloor.js seedFromImport): g1's swim
    /// and arts only, after 4 rule checks.
    #[test]
    fn gen_8_21_seeds_only_what_every_limit_allows() {
        let camp: Value = serde_json::from_str(CAMP).unwrap();
        let model = read_setup(&camp).unwrap();
        let imported: Vec<&Value> = list(camp.get("imported")).iter().collect();
        let days = read_days(&imported, &read_parts_of_day(camp.get("timeBlocks")));
        let st = seed(&model, &days);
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
        let days = read_days(&imported, &read_parts_of_day(camp.get("timeBlocks")));
        let st = seed(&model, &days);
        assert_eq!(st.assigned.len(), 2);
        assert_eq!(st.held("g1", 0, "b0"), Some("swim"));
    }
    /// GEN-8.20, 8.21: "a|b" and "a", "b" read as one frame, so the imported week can have more
    /// blocks than this one. An activity past this week's last block goes where a block with no
    /// id is, and nowhere without one.
    #[test]
    fn gen_8_21_a_block_past_this_weeks() {
        let seeded = |blocks: Value| {
            let camp = json!({ "groups": [{ "id": "g" }], "activities": [{ "id": "swim" }],
                "days": [{ "dateValue": "2026-07-06", "blocks": blocks,
                           "groups": [{ "id": "g" }], "items": [], "rows": [""] }] });
            let imported = json!({ "dateValue": "2026-07-06",
                "blocks": [{ "id": "a" }, { "id": "b" }, { "id": "c" }], "groups": [{ "id": "g" }],
                "items": [{ "kind": "A", "id": "swim" }], "rows": [",,1"] });
            let model = read_setup(&camp).unwrap();
            let days = read_days(&[&imported], &read_parts_of_day(None));
            let st = seed(&model, &days);
            let cells = st.assigned.iter().map(|(k, _)| st.board.cell_text(k));
            cells.collect::<Vec<_>>()
        };
        assert_eq!(seeded(json!([{ "id": "a|b" }, {}])), ["g|0|undefined"]);
        assert!(seeded(json!([{ "id": "a|b" }, { "id": "c" }])).is_empty());
    }
}
