//! Repair 1 (GEN-8.1): an empty cell is filled directly, or by lifting one placement in its way
//! and refilling the cell that left.

use serde_json::Value;

use super::{Cells, fits};
use crate::progress::Now;
use crate::week_state::{Cell, IdSet, Slot, WeekState};

/// The desktop's limits: how deep, and how many lifts for each cell.
const DEPTH: u32 = 3;
const LIFTS_PER_CELL: i64 = 300;

/// Repair 1 over every empty cell, again while a sweep fills one. A cell lifted from is always
/// filled again, so each such sweep leaves fewer empty and they end. Stops when the run's work is spent.
pub(super) fn repair(st: &mut WeekState, cells: &Cells) {
    let mut filled = true;
    while filled {
        filled = false;
        for u in &cells.all {
            if st.assigned.has(u.cell) {
                continue;
            }
            if st.out_of_run_work() {
                return;
            }
            st.tell(|b| Now::at_cell(b, "fill", 8, u, Value::Null, Value::Null));
            st.pause();
            st.repairs.lift_budget = LIFTS_PER_CELL;
            filled |= fill(st, cells, u, DEPTH, &mut IdSet::default());
        }
    }
}

/// Fills the cell with what fits best, or by a reshuffle up to `depth` deep.
fn fill(st: &mut WeekState, cells: &Cells, u: &Slot, depth: u32, held: &mut IdSet<Cell>) -> bool {
    // A multi-block activity put in the cell before may cover this one.
    if st.assigned.has(u.cell) {
        return true;
    }
    if let Some(&best) = fits(st, cells, u).first() {
        st.place(best, u.group, u.period);
        return true;
    }
    if depth == 0 {
        return false;
    }
    held.insert(u.cell);
    let filled = lift_one(st, cells, u, depth, held);
    held.remove(u.cell);
    filled
}

/// Lifts one placement of the same group or the same period, fills the cell, and refills the one
/// lifted from; undone when it can't. Never lifts an activity to below its weekly minimum
/// (GEN-8.2).
fn lift_one(
    st: &mut WeekState,
    cells: &Cells,
    u: &Slot,
    depth: u32,
    held: &mut IdSet<Cell>,
) -> bool {
    for s in &cells.all {
        if st.repairs.lift_budget <= 0 {
            return false;
        }
        let in_the_way = s.group == u.group || s.period == u.period;
        if !in_the_way || held.has(s.cell) || st.span_tails.has(s.cell) {
            continue;
        }
        let Some(&lifted) = st.assigned.get(s.cell) else {
            continue;
        };
        let spare = st.sessions(s.group, lifted) > cells.board.act(lifted).min;
        if cells.board.length(lifted) != 1 || !spare {
            continue;
        }
        st.repairs.lift_budget -= 1;
        st.unplace(lifted, s.group, s.period);
        for a in fits(st, cells, u) {
            st.place(a, u.group, u.period);
            if fill(st, cells, s, depth - 1, held) {
                return true;
            }
            st.unplace(a, u.group, u.period);
        }
        st.place(lifted, s.group, s.period);
    }
    false
}
