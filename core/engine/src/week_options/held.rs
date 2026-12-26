//! What a group already has at a time.

use crate::week_state::{Cell, Group, Period, WeekState};

/// Whether the group holds anything at a time overlapping this cell (GEN-3.9).
pub fn busy_at(st: &WeekState, g: Group, p: Period) -> bool {
    st.board.peers(p).iter().any(|&q| {
        let k = st.board.cell(g, q);
        st.assigned.has(k) || st.kept_keys.has(k)
    })
}

/// The head cell of the placement covering k: k itself unless it is a tail, or when no head comes
/// before it that day.
pub fn head_of(st: &WeekState, k: Cell) -> Cell {
    if st.span_tails.has(k) {
        head_before(st, k).unwrap_or(k)
    } else {
        k
    }
}

/// The nearest cell before k in its group's day that isn't a tail.
fn head_before(st: &WeekState, k: Cell) -> Option<Cell> {
    let board = &st.board;
    let (group, period) = board.sides(k);
    let day = board.periods_of(board.day_of(period)).iter();
    let before = day.take(board.index_of(period)).rev();
    before
        .map(|&p| board.cell(group, p))
        .find(|&back| !st.span_tails.has(back))
}
