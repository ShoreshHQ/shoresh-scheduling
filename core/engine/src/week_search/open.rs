//! Why a cell stays Open (GEN-9.6): what can be told of a cell on its own, and the reason each cell
//! still Open is given once the search is done.

use std::rc::Rc;

use serde_json::Value;

use super::{DayWhy, overlaps_kept};
use crate::week_options::{Shortfall, allowed, busy_at, runs_here};
use crate::week_repair::Trade;
use crate::week_rules::OpenWhy;
use crate::week_state::{Board, Cell, Slot, WeekState};

/// The group and activity a cell's reason names: who a fuller day would leave short (GEN-8.16),
/// or who a trade gave a minimum (GEN-8.31).
#[derive(Debug, Clone, PartialEq)]
pub struct Cost {
    /// The group.
    pub group_id: Value,
    /// The activity.
    pub activity_id: Value,
}

impl Cost {
    /// GEN-8.16: the first group and activity (in the build's order) further short now than before.
    pub(super) fn of(board: &Board, now: &Shortfall, before: &Shortfall) -> Option<Self> {
        let (k, _) = now.iter().find(|&(k, missing)| missing > before.of(k))?;
        let (group, act) = board.group_and_act(k);
        Some(Self {
            group_id: board.group_id(group).clone(),
            activity_id: board.act(act).id.clone(),
        })
    }
}

/// A cell still Open and why (GEN-9.6).
#[derive(Debug, Clone, PartialEq)]
pub struct OpenCell {
    /// The cell.
    pub cell: Cell,
    /// Its reason.
    pub why: OpenWhy,
    /// The group and activity the reason names, when it names one.
    pub cost: Option<Cost>,
}

/// A cell nothing can go in on its own: kept time overlaps it, nothing is for the group, no length
/// fits.
pub(super) fn plainly_open(st: &WeekState, s: &Slot) -> bool {
    overlaps_kept(st, s.group, s.period)
        || st.board.eligible(s.group).is_empty()
        || !fits_alone(st, s)
}

/// Whether any activity set up for the group fits this cell's gap at its full length, alone.
fn fits_alone(st: &WeekState, s: &Slot) -> bool {
    let board = &st.board;
    board.eligible(s.group).iter().any(|&a| {
        board.fits_day(a, s.period)
            && board
                .covers_clear(a, s.period)
                .all(|(p, clear)| clear && st.search.free_at.get(board.cell(s.group, p)).is_some())
    })
}

/// GEN-8.31: whether a trade still holds as the week ends: the group that gained has at least as
/// many of the activity as once it gained it, and no more than its minimum.
fn trade_holds(st: &WeekState, t: &Trade) -> bool {
    let n = st.sessions(t.group, t.act);
    n >= t.count && n <= st.board.act(t.act).min
}

/// GEN-9.6: why each cell still Open is Open.
pub fn explain_open(st: &mut WeekState) {
    let mut cells = Vec::new();
    for s in &st.free_slots.clone() {
        if !st.assigned.has(s.cell) {
            let (why, cost) = reason(st, s);
            cells.push(OpenCell {
                cell: s.cell,
                why,
                cost,
            });
        }
    }
    st.search.open_cells = cells;
}

/// GEN-3.15, 7.5, 8.15 to 8.17, 8.31: why this cell is Open, in the order a director would look: a
/// trade that still holds, busy at an overlapping time, nothing set up for the group, nothing runs
/// then, no length fits, then what the search proved or that it ran out.
fn reason(st: &mut WeekState, s: &Slot) -> (OpenWhy, Option<Cost>) {
    let board = Rc::clone(&st.board);
    let trades = [
        st.search.trade_open.get(s.cell),
        st.repairs.trade.get(s.cell),
    ];
    if let Some(t) = trades.into_iter().flatten().find(|t| trade_holds(st, t)) {
        let cost = Cost {
            group_id: board.group_id(t.group).clone(),
            activity_id: board.act(t.act).id.clone(),
        };
        return (OpenWhy::Trade, Some(cost));
    }
    let found = st.search.day_why.get(s.day).clone();
    let found = found.unwrap_or(DayWhy::Unfinished);
    let proven = found == DayWhy::Proven;
    let own = board.eligible(s.group);
    if overlaps_kept(st, s.group, s.period) || (proven && busy_at(st, s.group, s.period)) {
        return (OpenWhy::Overlap, None);
    }
    if own.is_empty() {
        return (OpenWhy::NoneFor, None);
    }
    if !own.iter().any(|&a| runs_here(st, a, s.period)) {
        return (OpenWhy::OffTime, None);
    }
    if !fits_alone(st, s) {
        return (OpenWhy::Length, None);
    }
    match found {
        DayWhy::MinCost(cost) => (OpenWhy::MinCost, cost),
        DayWhy::Unfinished => (OpenWhy::Budget, None),
        // Proven by searching the day, and nothing allowed fits it as the week stands.
        DayWhy::Proven => {
            let mut own = own.iter();
            let fits = own.any(|&a| allowed(st, a, s.group, s.period).is_some());
            let why = if fits {
                OpenWhy::Searched
            } else {
                OpenWhy::Full
            };
            (why, None)
        }
    }
}
