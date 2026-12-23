//! Repair 2 (GEN-8.3, 8.4): every group short of an activity's weekly minimum gets more sessions of
//! it, each by a chain.

use std::rc::Rc;

use super::chain::{Chain, May};
use super::{Cells, Trade};
use crate::progress::Now;
use crate::week_state::{Act, Group, IdSet, WeekState};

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
            st.tell(|b| Now {
                group: b.group_id(group).clone(),
                activity: b.act(act).id.clone(),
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
/// GEN-8.31: the cells it left Open in another group's row are remembered with the group that
/// gained and its activity, to be said as a trade if they end Open. A group's own cells keep their
/// own reason.
fn raise(st: &mut WeekState, cells: &Cells, act: Act, group: Group, lift_spans: bool) -> bool {
    let empty = st.empty_cells;
    let may = May {
        lift_spans,
        leave_open: st.lenient_repair,
    };
    let mut chain = Chain::new(st, cells, may);
    if !chain.raise(act, group, DEPTH, &IdSet::default(), Some(empty)) {
        return false;
    }
    for cell in chain.left_open() {
        // The group its key names.
        if cells.board.cut(cell).group != group && !st.assigned.has(cell) {
            let count = st.sessions(group, act);
            st.repairs.trade.set(cell, Trade { group, act, count });
        }
    }
    true
}
