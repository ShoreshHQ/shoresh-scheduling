//! GEN-3.11: the draws that break a tie the same way every time.

use crate::js::text;
use crate::random::stream_for;
use crate::week_state::{Act, Slot, Table, WeekState};

/// GEN-3.11: stable tie-break keys, drawn once per (cell, activity) from a stream seeded by the
/// program, week, option and cell: never a random sort.
pub fn draw_tie_keys(st: &mut WeekState) {
    let board = &st.board;
    let mut ties = Table::filled(board.cell_act_count(), None);
    for s in &st.free_slots {
        let day = st.model.days.get(board.day_number(s.day));
        let date = text(day.map(|d| &d.date));
        let (group, block) = (board.group_text(s.group), board.block(s.period));
        let mut stream = stream_for(&format!("{}|{date}|{group}|{block}", st.model.seed));
        for a in board.acts() {
            let draw = stream.next_draw();
            if let Some(tie) = ties.get_mut(board.cell_act(s.cell, a)) {
                *tie = Some(draw);
            }
        }
    }
    st.tie_keys = ties;
}

/// A cell's tie-break draw for an activity.
pub fn tie_of(st: &WeekState, s: &Slot, a: Act) -> Option<f64> {
    *st.tie_keys.get(st.board.cell_act(s.cell, a))
}

#[cfg(test)]
mod tests {
    use super::super::tests::{built, camp, three};
    use super::*;

    /// GEN-3.11: the same camp draws the same tie-break keys, one per cell and activity.
    #[test]
    fn gen_3_11_tie_keys_are_drawn_from_the_seed() {
        let c = camp(&three(), ",,");
        let mut a = built(&c);
        let mut b = built(&c);
        draw_tie_keys(&mut a);
        draw_tie_keys(&mut b);
        assert_eq!(a.tie_keys.rows().len(), 6);
        assert_eq!(a.tie_keys.rows(), b.tie_keys.rows());
        let mut want = stream_for(&format!("{}|2026-07-06|g1|b0", a.model.seed));
        let first = a.board.acts().next().unwrap();
        assert_eq!(tie_of(&a, &a.free_slots[0], first), Some(want.next_draw()));
    }
}
