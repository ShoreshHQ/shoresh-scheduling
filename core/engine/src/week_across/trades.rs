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

    use super::super::tests::{moved, week_of};
    use super::*;

    /// The cells kept as trades for g's Swim after a chain left these Open and filled this one.
    fn traded(opened: &[(&str, usize, &str)], filled: Option<(&str, usize, &str)>) -> Vec<String> {
        let acts = json!([{ "id": "swim", "name": "Swim", "timesPerWeekMin": 1 }]);
        let blocks = ["b0", "b1", "0", "0|b"];
        let mut st = week_of(2, &blocks, &["g", "h", "k"], &acts, &json!([]));
        let opened = opened.iter().map(|&(g, d, b)| (g, d, b, "swim", ""));
        let filled = filled.map(|(g, d, b)| (g, d, b, "", "swim"));
        let moves: Vec<SearchMove> = opened.chain(filled).map(|m| moved(&st, m)).collect();
        let (g, swim) = (st.group_id("g"), st.act_id("swim"));
        note(&mut st, g, swim, &moves);
        let cells = st.search.trade_open.keys();
        cells.map(|c| st.board.cell_text(c)).collect()
    }

    /// GEN-8.31: a chain that fills an Open cell moves that cell's Open to one it empties: at the
    /// same time first, then in the same group, else the chain's first; the rest are traded.
    #[test]
    fn gen_8_31_a_moved_open_cell_is_no_trade() {
        let opened = [("h", 0, "b1"), ("g", 1, "b1"), ("h", 0, "b0")];
        let of = |filled| traded(&opened, filled);
        assert_eq!(of(None), ["h|0|b1", "g|1|b1", "h|0|b0"]);
        assert_eq!(of(Some(("g", 0, "b0"))), ["h|0|b1", "g|1|b1"]);
        assert_eq!(of(Some(("g", 1, "b0"))), ["h|0|b1", "h|0|b0"]);
        assert_eq!(of(Some(("k", 1, "b0"))), ["g|1|b1", "h|0|b0"]);
    }

    /// The cell kept is the one the opened cell's key names, as it reads back: with a "|" in the
    /// block's id, another.
    #[test]
    fn a_trade_is_kept_by_the_cell_its_key_names() {
        assert_eq!(traded(&[("h", 0, "0|b")], None), ["h|0|0"]);
    }
}
