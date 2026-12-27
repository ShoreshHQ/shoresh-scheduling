//! Every cell still empty, one at a time (GEN-4.5, 4.6, 6.1, 6.2).

use std::rc::Rc;

use super::{Round, Suits};
use crate::order::sort_by_key;
use crate::progress::Now;
use crate::week_options::can_place;
use crate::week_state::{Act, Board, Slot, WeekState};

/// GEN-4.5: the cells with the fewest choices first, as they stand before any is filled; each takes
/// the activity that best keeps the early goal, then the one the group has had least, then the one
/// adding the fewest walks, then by the tie key.
pub(super) fn fill(st: &mut WeekState, slots: &[Slot], round: Round) {
    let board = Rc::clone(&st.board);
    // A cell filled since the round began is counted too: its checks are work done (GEN-8.8).
    let mut order: Vec<(usize, &Slot)> = Vec::new();
    for s in slots {
        order.push((choices(st, &board, s, round).count(), s));
    }
    order.retain(|&(n, _)| n > 0);
    sort_by_key(&mut order, |&(n, _)| n);
    for (_, s) in order {
        if st.assigned.has(s.cell) {
            continue;
        }
        st.tell(Now::at_cell("options", 3, s));
        st.pause();
        let fit: Vec<Act> = choices(st, &board, s, round).collect();
        let ranked = fit
            .into_iter()
            .map(|a| (a, Suits::new(st, a, s, st.count(s.group, a))));
        let best = ranked.min_by(|(_, x), (_, y)| x.order(y));
        if let Some((a, _)) = best {
            st.place(a, s.group, s.period);
            st.tell(Now {
                activity: Some(a),
                ..Now::at_cell("place", 4, s)
            });
            st.pause();
        }
    }
}

/// The round's activities that fit the cell cleanly.
fn choices<'a>(
    st: &'a mut WeekState,
    board: &'a Board,
    s: &'a Slot,
    round: Round,
) -> impl Iterator<Item = Act> + 'a {
    let own = board.eligible(s.group).iter().copied();
    own.filter(move |&a| round.takes(board, a) && can_place(st, a, s.group, s.period))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::super::tests::{camp, placed};

    /// GEN-4.5: the cell with the fewest choices first: Bunk 2 can only swim, so it has the one
    /// seat and Bunk 1 does art.
    #[test]
    fn gen_4_5_the_fewest_choices_first() {
        let acts = json!([
            { "id": "art", "name": "Art" }, { "id": "swim", "name": "Swim" }
        ]);
        let mut c = camp(&["g1", "g2"], 1, 1, &acts);
        c["eligibilities"] = json!([{ "id": "e", "activity": "art", "group": "g1" }]);
        for st in placed(&c) {
            assert_eq!(st.held("g1", 0, "b0"), Some("art"));
            assert_eq!(st.held("g2", 0, "b0"), Some("swim"));
        }
    }

    /// GEN-4.5, 6.2: of what fits, the one the group has had least.
    #[test]
    fn gen_4_5_the_one_had_least() {
        let acts = json!([
            { "id": "art", "name": "Art" }, { "id": "drama", "name": "Drama" },
            { "id": "swim", "name": "Swim" }
        ]);
        for st in placed(&camp(&["g1"], 6, 1, &acts)) {
            for a in st.board.acts() {
                assert_eq!(st.count(st.group_id("g1"), a), 2);
            }
        }
    }
}
