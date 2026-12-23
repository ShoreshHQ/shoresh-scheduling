//! GEN-8.31: the cells a last-resort chain left Open so a group gets a minimum, kept to be said.

use crate::week_repair::Trade;
use crate::week_search::SearchMove;
use crate::week_state::{Act, Group, WeekState};

/// Keeps each cell the chain left Open with the group and activity it was left for. The chain may
/// also have filled a cell that was Open; then one cell it left is that Open cell moved (the same
/// day and time block first, then the same group, else the chain's first), and keeps its own
/// reason.
pub(super) fn note(st: &mut WeekState, group: Group, act: Act, moves: &[SearchMove]) {
    let cut = |m: &SearchMove| st.board.cut(m.cell);
    let opened = moves.iter().filter(|m| m.from.is_some() && m.to.is_none());
    let mut opened: Vec<&SearchMove> = opened.collect();
    for filled in moves.iter().filter(|m| m.from.is_none() && m.to.is_some()) {
        let then = |m: &&SearchMove| cut(m).period == cut(filled).period;
        let theirs = |m: &&SearchMove| cut(m).group == cut(filled).group;
        let at = opened.iter().position(then);
        let at = at.or_else(|| opened.iter().position(theirs)).unwrap_or(0);
        if at < opened.len() {
            opened.remove(at);
        }
    }
    let count = st.sessions(group, act);
    for m in opened {
        let cut = st.board.cut(m.cell);
        let left = st.board.cell(cut.group, cut.period);
        let trade = Trade { group, act, count };
        st.search.trade_open.set(left, trade);
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::super::tests::week;
    use super::*;
    use crate::week_state::Cell;

    /// GEN-8.31: a chain that fills an Open cell moves that cell's Open to one it empties: at the
    /// same time first, then in the same group, else the chain's first; the rest are traded.
    #[test]
    fn gen_8_31_a_moved_open_cell_prefers_the_same_group() {
        let acts = json!([{ "id": "swim", "name": "Swim", "timesPerWeekMin": 1 }]);
        let mut st = week(2, &["g", "h"], &acts, &json!([]));
        let (g, swim) = (st.group_id("g"), st.act_id("swim"));
        let m = |cell: Cell, from: Option<Act>, to: Option<Act>| SearchMove {
            cell,
            from,
            to,
            why: "minimum",
            to_fill: Vec::new(),
        };
        let moves = [
            m(st.cell_id("h", 0, "b1"), Some(swim), None),
            m(st.cell_id("g", 1, "b1"), Some(swim), None),
            m(st.cell_id("g", 0, "b0"), None, Some(swim)),
        ];
        note(&mut st, g, swim, &moves);
        let traded: Vec<Cell> = st.search.trade_open.keys().collect();
        assert_eq!(traded, [st.cell_id("h", 0, "b1")]);
    }
}
