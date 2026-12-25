//! Repair 2 (GEN-8.3, 8.4): every group short of an activity's weekly minimum gets more sessions of
//! it, each by a chain.

use std::rc::Rc;

use super::chain::{Chain, May};
use super::{Cells, Trade};
use crate::progress::Now;
use crate::week_state::{Act, Cell, Group, IdSet, WeekState};

/// GEN-8.3: how deep a chain goes, and the work of its own a chain that lifts multi-block
/// placements has.
const DEPTH: u32 = 3;
const SPAN_LIFT_WORK: i64 = 5000;

/// Repair 2, activity by activity in settings order, group by group in the build's order. Stops
/// when the run's work is spent.
pub(super) fn min_repair(st: &mut WeekState, cells: &Cells) {
    let board = Rc::clone(&cells.board);
    let pairs = board
        .acts()
        .flat_map(|act| board.grid_groups().map(move |group| (act, group)));
    let count = board.acts().count() * board.grid_groups().count();
    for (i, (act, group)) in pairs.enumerate() {
        // Each pair is a part of the bar, in turn.
        st.part(i, count);
        if !board.is_for(act, group) {
            continue;
        }
        let min = board.act(act).min;
        // As many passes as the minimum always suffice, but for a camp that gives two activities
        // one id: a chain then puts back only the last one's minimum, and could take back the
        // session it gave without end.
        let mut passes = 0.0;
        while passes <= min && st.sessions(group, act) < min {
            if st.out_of_run_work() {
                return;
            }
            st.tell(Now {
                group: Some(group),
                activity: Some(act),
                ..Now::of("short", 8)
            });
            st.pause();
            if !raise_one(st, cells, act, group) {
                break;
            }
            passes += 1.0;
        }
    }
}

/// One more session. Only when a chain fails may one lift multi-block placements, on work of its
/// own.
fn raise_one(st: &mut WeekState, cells: &Cells, act: Act, group: Group) -> bool {
    if raise(st, cells, act, group, false) {
        return true;
    }
    let shared = std::mem::replace(&mut st.repairs.work_left, SPAN_LIFT_WORK);
    let raised = raise(st, cells, act, group, true);
    st.repairs.work_left = shared;
    raised
}

/// One more session by one chain that leaves no more cells empty than it found (GEN-8.4).
fn raise(st: &mut WeekState, cells: &Cells, act: Act, group: Group, lift_spans: bool) -> bool {
    let empty = st.empty_cells;
    let may = May {
        lift_spans,
        leave_open: st.lenient_repair,
    };
    let mut chain = Chain::new(st, cells, may);
    let raised = chain.raise(act, group, DEPTH, &IdSet::default(), Some(empty));
    if raised {
        let left = chain.left_open();
        remember_left(st, &left, act, group);
    }
    raised
}

/// GEN-8.31: the cells a kept chain left Open in another group's row are remembered with the group
/// that gained and its activity, to be said as a trade if they end Open. A group's own cells keep
/// their own reason, and the chain may have filled one after all.
fn remember_left(st: &mut WeekState, left: &[Cell], act: Act, group: Group) {
    for &cell in left {
        // The group its key names.
        if st.board.cut(cell).group != group && !st.assigned.has(cell) {
            let count = st.sessions(group, act);
            st.repairs.trade.set(cell, Trade { group, act, count });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::ready;
    use super::*;
    use serde_json::json;

    /// GEN-8.3: two activities called "swim", 3 a week and 1 a week. The chain that gives the first
    /// a second session puts Arts back where Swim was, since one is enough for the last "swim": no
    /// session gained, however often. One pass more than the minimum, and it stops.
    #[test]
    fn gen_8_3_two_activities_of_one_id_end() {
        let acts = json!([
            { "id": "swim", "name": "First", "timesPerWeekMin": 3, "sortOrder": 1 },
            { "id": "arts", "name": "Arts", "timesPerWeekMin": 1, "sortOrder": 2 },
            { "id": "swim", "name": "Last", "timesPerWeekMin": 1, "sortOrder": 3 }
        ]);
        let mut st = ready(&["g1"], 2, 1, &acts);
        let (swim, arts, g1) = (st.act_id("swim"), st.act_id("arts"), st.group_id("g1"));
        st.place(swim, g1, st.period_id(0, "b0"));
        st.place(arts, g1, st.period_id(1, "b0"));
        st.watch = Some(Box::default());
        let cells = Cells::new(&st);
        min_repair(&mut st, &cells);
        assert_eq!(st.told(), 4);
        assert_eq!((st.count(g1, swim), st.count(g1, arts)), (1, 1));
    }

    /// GEN-8.3, 8.8: a chain that lifts multi-block placements has work of its own: only the first
    /// chain's two steps, one for each of the group's cells, come out of the pass's.
    #[test]
    fn gen_8_3_the_span_lift_spends_its_own_work() {
        let swim = json!([
            { "id": "swim", "name": "Swim", "timesPerWeekMin": 2, "timesPerWeekMax": 1 }
        ]);
        let mut st = ready(&["g1"], 1, 2, &swim);
        st.place(st.act_id("swim"), st.group_id("g1"), st.period_id(0, "b0"));
        let (cells, work) = (Cells::new(&st), st.repairs.work_left);
        min_repair(&mut st, &cells);
        assert_eq!(st.repairs.work_left, work - 2);
        assert_eq!(st.repairs.min_budget, 1498);
        assert_eq!(SPAN_LIFT_WORK, 5000);
    }

    /// GEN-8.31: of the cells a chain left, only another group's still empty is a trade.
    #[test]
    fn gen_8_31_only_another_groups_empty_cell_is_a_trade() {
        let swim = json!([{ "id": "swim", "name": "Swim" }]);
        let mut st = ready(&["g1", "g2"], 1, 2, &swim);
        let (swim, g1, g2) = (st.act_id("swim"), st.group_id("g1"), st.group_id("g2"));
        st.place(swim, g2, st.period_id(0, "b1"));
        let [own, empty, filled] =
            [("g1", "b0"), ("g2", "b0"), ("g2", "b1")].map(|(g, b)| st.cell_id(g, 0, b));
        remember_left(&mut st, &[own, empty, filled], swim, g1);
        assert_eq!(st.repairs.trade.keys().collect::<Vec<_>>(), [empty]);
    }

    /// GEN-8.31: whose cell it is, its key says: "a|0"'s cells read as "a"'s, so they are no trade
    /// of "a"'s.
    #[test]
    fn gen_8_31_a_cell_is_the_group_its_key_names() {
        let swim = json!([{ "id": "swim", "name": "Swim" }]);
        let mut st = ready(&["a", "a|0"], 1, 1, &swim);
        let (swim, a, cell) = (
            st.act_id("swim"),
            st.group_id("a"),
            st.cell_id("a|0", 0, "b0"),
        );
        remember_left(&mut st, &[cell], swim, a);
        assert_eq!(st.repairs.trade.keys().next(), None);
    }
}
