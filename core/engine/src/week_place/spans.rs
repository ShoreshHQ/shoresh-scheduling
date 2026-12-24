//! Multi-block activities, first in their round while there is room for their whole length
//! (GEN-4.2, 4.3).

use std::cmp::Reverse;
use std::collections::HashMap;
use std::rc::Rc;

use super::{Round, Suits, empty_slots, weekly_min};
use crate::week_options::can_place;
use crate::week_state::{Act, Day, Group, Slot, WeekState};

/// GEN-4.2: the round's multi-block activities, longest first; for each, the groups take turns, a
/// session a turn, up to the weekly minimum.
pub(super) fn place(st: &mut WeekState, round: Round) {
    let board = Rc::clone(&st.board);
    let long = |&a: &Act| round.takes(&board, a) && board.length(a) > 1;
    let mut acts: Vec<Act> = board.acts().filter(long).collect();
    acts.sort_by_key(|&a| Reverse(board.length(a)));
    // The groups given each activity on each day; two activities sharing an id count as one.
    let mut that_day: HashMap<(Act, Day), u32> = HashMap::new();
    for a in acts {
        let (named, min) = (board.named_act(a), weekly_min(&board, a));
        let groups: Vec<Group> = board
            .grid_groups()
            .filter(|&g| board.is_for(a, g))
            .collect();
        let mut turns = 0.0;
        while turns < min {
            for &g in &groups {
                if st.sessions(g, a) >= min {
                    continue;
                }
                let on = |d: Day| that_day.get(&(named, d)).copied().unwrap_or(0);
                if let Some(s) = best_start(st, a, g, on) {
                    st.place(a, g, s.period);
                    *that_day.entry((named, s.day)).or_insert(0) += 1;
                }
            }
            turns += 1.0;
        }
    }
}

/// GEN-4.3, 4.6: where the group's next session goes: of the cells it can start in, the one on the
/// day that best keeps the early goal, then on the day holding fewest of the activity so far, then
/// adding the fewest walks, then by the tie key.
fn best_start(st: &mut WeekState, a: Act, g: Group, on: impl Fn(Day) -> u32) -> Option<Slot> {
    let mut starts: Vec<Slot> = empty_slots(st, g).collect();
    starts.retain(|s| can_place(st, a, g, s.period));
    let ranked = starts.iter().map(|s| (s, Suits::new(st, a, s, on(s.day))));
    let best = ranked.min_by(|(_, x), (_, y)| x.order(y));
    best.map(|(s, _)| *s)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::super::tests::{camp, placed, ready};
    use super::*;
    use crate::week_state::Id;

    /// GEN-4.2, 4.3: a multi-block activity goes in first, up to its minimum, on different days
    /// (the day holding fewest of it so far); GEN-6.1: the rest fills with what still fits.
    #[test]
    fn gen_4_2_spans_first_spread_across_days() {
        let acts = json!([
            { "id": "hike", "name": "Hike", "length": 2, "timesPerWeekMin": 2, "timesPerWeekMax": 2 },
            { "id": "swim", "name": "Swim" }
        ]);
        for st in placed(&camp(&["g1"], 3, 2, &acts)) {
            let (g1, hike) = (st.group_id("g1"), st.act_id("hike"));
            assert_eq!(st.count(g1, hike), 2);
            let hike_days = st.board.week_days().filter(|d| st.on_day(g1, *d, hike));
            assert_eq!(hike_days.count(), 2);
            // The third day: Swim once (once a day, GEN-3.3), its other cell left for later steps.
            assert_eq!(st.empty_cells, 1);
        }
    }

    /// GEN-4.2: the longest first, while there is room for its whole length.
    #[test]
    fn gen_4_2_the_longest_first() {
        let acts = json!([
            { "id": "boat", "name": "Boat", "length": 2, "timesPerWeekMin": 1 },
            { "id": "hike", "name": "Hike", "length": 3, "timesPerWeekMin": 1 }
        ]);
        for st in placed(&camp(&["g1"], 1, 4, &acts)) {
            assert_eq!(st.count(st.group_id("g1"), st.act_id("hike")), 1);
        }
    }

    /// GEN-4.2: the groups take turns: with two sessions to give, each group has one before either
    /// has its second.
    #[test]
    fn gen_4_2_groups_take_turns() {
        let acts = json!([{ "id": "hike", "name": "Hike", "length": 2, "timesPerWeekMin": 2 }]);
        for st in placed(&camp(&["g1", "g2"], 2, 2, &acts)) {
            let hike = st.act_id("hike");
            for g in ["g1", "g2"] {
                assert_eq!(st.count(st.group_id(g), hike), 1, "{g}");
            }
        }
    }

    /// GEN-4.3: the day holding fewest of the activity so far, over every group: with room for all
    /// four on either day, two groups go on each.
    #[test]
    fn gen_4_3_the_day_holding_fewest_so_far() {
        let acts = json!([
            { "id": "hike", "name": "Hike", "length": 2, "timesPerWeekMin": 1, "noGroupLimit": true }
        ]);
        let mut st = ready(&camp(&["g1", "g2", "g3", "g4"], 2, 2, &acts));
        place(&mut st, Round::High);
        assert!(st.assigned.is_empty());
        place(&mut st, Round::Low);
        let hike = st.act_id("hike");
        for d in [0, 1].map(Day::new) {
            let there = st.board.grid_groups().filter(|&g| st.on_day(g, d, hike));
            assert_eq!(there.count(), 2);
        }
    }
    /// GEN-4.2, 4.3: two activities sharing an id fill a day as one: Bunk 1's three-block hike and
    /// Bunk 2's two-block one, all it has room for, go on different days.
    #[test]
    fn gen_4_2_a_shared_id_loads_a_day_as_one() {
        let hike = |length: u32| {
            json!({ "id": "hike", "name": "Hike", "length": length, "timesPerWeekMin": 1,
                    "noGroupLimit": true })
        };
        let mut c = camp(&["g1", "g2"], 2, 3, &json!([hike(3), hike(2)]));
        for d in 0..2 {
            c["days"][d]["items"] = json!([{ "kind": "S", "id": "s", "name": "Show" }]);
            c["days"][d]["rows"] = json!([",,", "1,,"]);
        }
        for option in 1..=12 {
            c["option"] = json!(option);
            let mut st = ready(&c);
            place(&mut st, Round::Low);
            let day = |g: &str| {
                let hiking = |&d: &usize| st.held(g, d, "b1") == Some("hike");
                (0..2).find(hiking).unwrap()
            };
            assert_ne!(day("g1"), day("g2"));
        }
    }
}
