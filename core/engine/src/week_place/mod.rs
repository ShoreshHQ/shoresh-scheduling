//! Steps 4 to 6 of the protocol (`docs/engine/protocol.md`, GEN-4.1 to 4.6, 6.1, 6.2;
//! `weekPlace.js`): place by priority, then top up. A round for high-priority activities, then one
//! for low (GEN-4.1), each in this order:
//!
//! - [`spans`]: multi-block activities first, up to each group's weekly minimum, spread across the
//!   days (GEN-4.2, 4.3).
//! - [`scarce`], in the high round of a tight week only: the activities more groups want than can
//!   have them at once, period by period, by a [`matching`] (GEN-4.4).
//! - [`cells`]: every cell still empty, fewest choices first (GEN-4.5, 6.1, 6.2).
//!
//! Nothing placed here is taken out again. Every rule check is made in the desktop's order, those
//! that decide nothing included: they are the build's work (GEN-8.8).

mod cells;
mod matching;
mod scarce;
mod spans;

use std::cmp::Ordering;

use crate::week_options::{early_score, tie_of, walks_added};
use crate::week_rules::priority_rank;
use crate::week_state::{Act, Board, Group, Slot, WeekState};

/// Which activities a round places (GEN-4.1).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Round {
    High,
    Low,
}

impl Round {
    fn takes(self, board: &Board, a: Act) -> bool {
        let high = priority_rank(board.act(a).priority) == priority_rank("high");
        high == (self == Self::High)
    }
}

/// Steps 4 to 6 (GEN-4.1): the high round over every cell to fill, then the low round over the
/// cells it left empty.
pub fn place_by_priority(st: &mut WeekState) {
    let mut slots = st.open_slots.clone();
    spans::place(st, Round::High);
    st.pause();
    scarce::place(st);
    st.pause();
    cells::fill(st, &slots, Round::High);
    // The low round has the second half of the rounds' part of the bar.
    st.part(1, 2);
    slots.retain(|s| !st.assigned.has(s.cell));
    spans::place(st, Round::Low);
    st.pause();
    cells::fill(st, &slots, Round::Low);
}

/// The group's cells to fill that nothing is in yet, in order.
fn empty_slots(st: &WeekState, g: Group) -> impl Iterator<Item = Slot> + '_ {
    let own = st.open_slots_by_group.get(g).iter();
    own.filter_map(|&i| st.open_slots.get(i).copied())
        .filter(|s| !st.assigned.has(s.cell))
}

/// The weekly minimum of the activity its id names.
fn weekly_min(board: &Board, a: Act) -> f64 {
    board.act(board.named_act(a)).min
}

/// How well an activity suits a cell, compared field by field, the least best (GEN-4.3, 4.5, 4.6).
#[derive(Debug, Clone, Copy)]
struct Suits {
    /// What the early-in-the-week goal wants (GEN-3.13).
    early: i8,
    /// The sessions there are already, as the step counts them.
    had: u32,
    /// The walks between areas of camp it adds.
    walks: i8,
    /// The tie-break draw (GEN-3.11).
    tie: f64,
}

impl Suits {
    fn new(st: &WeekState, a: Act, s: &Slot, had: u32) -> Self {
        let tie = tie_of(st, s, a);
        // Step 3 draws one for every free cell and activity, and only free cells are filled.
        debug_assert!(tie.is_some(), "no tie key for {s:?}");
        Self {
            early: early_score(st, a, s.group, s.day),
            had,
            walks: walks_added(st, a, s.group, s.period),
            tie: tie.unwrap_or(f64::INFINITY),
        }
    }

    fn order(&self, other: &Self) -> Ordering {
        let whole = |x: &Self| (x.early, x.had, x.walks);
        whole(self)
            .cmp(&whole(other))
            .then(self.tie.total_cmp(&other.tie))
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;
    use crate::read::read_setup;
    use crate::week_fixed::read_grid;
    use crate::week_options::{draw_tie_keys, read_early_goals};

    /// Days of so many blocks, an hour each, from Monday, every cell to fill.
    pub(super) fn camp(groups: &[&str], days: usize, blocks: usize, activities: &Value) -> Value {
        let block = |b: usize| {
            json!({ "id": format!("b{b}"), "startTime": format!("{:02}:00", 9 + b),
                    "endTime": format!("{:02}:00", 10 + b) })
        };
        let day = |d: usize| {
            json!({ "dateValue": format!("2026-07-{:02}", 6 + d),
                    "blocks": (0..blocks).map(block).collect::<Vec<_>>(),
                    "groups": groups.iter().map(|g| json!({ "id": g })).collect::<Vec<_>>(),
                    "items": [], "rows": vec![",".repeat(blocks - 1); groups.len()] })
        };
        let named = |g: &&str| json!({ "id": g, "name": g, "division": "jr" });
        json!({ "programId": "p", "weekId": "w", "activities": activities,
                "groups": groups.iter().map(named).collect::<Vec<_>>(),
                "days": (0..days).map(day).collect::<Vec<_>>() })
    }

    /// The camp's week up to step 3.
    pub(super) fn ready(camp: &Value) -> WeekState {
        let mut st = WeekState::new(&read_setup(camp).unwrap());
        read_grid(&mut st);
        draw_tie_keys(&mut st);
        read_early_goals(&mut st);
        st
    }

    /// The same camp's options 1 to 12, each placed: what no tie-break draw may change holds in all.
    pub(super) fn placed(camp: &Value) -> Vec<WeekState> {
        let options = (1..=12).map(|option| {
            let mut camp = camp.clone();
            camp["option"] = json!(option);
            let mut st = ready(&camp);
            place_by_priority(&mut st);
            st
        });
        options.collect()
    }

    /// GEN-4.1: high priority goes first: it has the one seat there is.
    #[test]
    fn gen_4_1_high_priority_first() {
        let acts = json!([
            { "id": "art", "name": "Art" },
            { "id": "swim", "name": "Swim", "priority": "High" }
        ]);
        for st in placed(&camp(&["g1"], 1, 1, &acts)) {
            assert_eq!(st.held("g1", 0, "b0"), Some("swim"));
        }
    }

    /// GEN-4.3, 4.5, 4.6: the early goal, then the fewest sessions, then the fewest walks, then the
    /// tie-break draw.
    #[test]
    fn what_suits_a_cell_best() {
        let suits = |early, had, walks, tie| Suits {
            early,
            had,
            walks,
            tie,
        };
        let best_first = [
            suits(-1, 9, 2, 0.9),
            suits(0, 0, 2, 0.9),
            suits(0, 1, -1, 0.9),
            suits(0, 1, 0, 0.1),
            suits(0, 1, 0, 0.2),
            suits(1, 0, -2, 0.0),
        ];
        assert!(best_first.is_sorted_by(|x, y| x.order(y).is_lt()));
    }
}
