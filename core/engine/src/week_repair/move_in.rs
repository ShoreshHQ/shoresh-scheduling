//! Repair 3 (GEN-8.6): an empty cell every fitting activity is kept out of by one of its own
//! sessions gets that session, and the cell it left is filled the same way.

use serde_json::Value;

use super::chain::{Chain, May};
use super::{Cells, by_rank, fits};
use crate::progress::Now;
use crate::week_options::{blocked_by, can_place};
use crate::week_rules::rule;
use crate::week_state::{Act, Cell, IdSet, Slot, WeekState};

/// How many moves deep.
const DEPTH: u32 = 4;

/// How a cell was filled.
enum Filled {
    /// Something fitted.
    Directly,
    /// A session moved in.
    MovedIn(Move),
}

/// A session moved into an empty cell.
struct Move {
    act: Act,
    /// The cell it left.
    from: Slot,
    /// Whether it was another group's, which had the activity's last seat then; else the group's
    /// own.
    last_seat: bool,
}

/// Repair 3 over every empty cell, on a fresh pass of work. Stops when the run's work is spent.
pub(super) fn fill_repair(st: &mut WeekState, cells: &Cells) {
    st.repairs.work_left = st.repairs.work_per_pass;
    for (i, u) in cells.all.iter().enumerate() {
        if st.assigned.has(u.cell) {
            continue;
        }
        if st.out_of_run_work() {
            return;
        }
        st.part(i, cells.all.len());
        st.tell(|b| Now::at_cell(b, "fill", 8, u, Value::Null, Value::Null));
        st.pause();
        let mut chain = Chain::new(st, cells, May::default());
        if let Some(Filled::MovedIn(m)) = chain.fill(u, DEPTH, &mut IdSet::default()) {
            tell_move(st, u, &m);
        }
    }
}

/// The move that filled u, told to the screen: another group moved to another activity in its cell
/// (`full`), or the group's own session moved into u (`shift`). A cell filled directly is not told.
fn tell_move(st: &mut WeekState, u: &Slot, m: &Move) {
    let instead = st.assigned.get(m.from.cell).copied();
    st.tell(|b| {
        let id = b.act(m.act).id.clone();
        if m.last_seat {
            Now::at_cell(b, "full", 8, &m.from, id, b.text_of(instead))
        } else {
            Now::at_cell(b, "shift", 8, u, id, Value::Null)
        }
    });
    st.pause();
}

impl Chain<'_> {
    /// Fills an empty cell with what fits best, or by moving sessions in up to `depth` deep.
    fn fill(&mut self, u: &Slot, depth: u32, held: &mut IdSet<Cell>) -> Option<Filled> {
        if let Some(&best) = fits(self.st, self.cells, u).first() {
            self.place(best, u.group, u.period);
            return Some(Filled::Directly);
        }
        if depth == 0 {
            return None;
        }
        held.insert(u.cell);
        let moved = self.move_in(u, depth, held);
        held.remove(u.cell);
        moved.map(Filled::MovedIn)
    }

    /// Moves a session of one of the group's activities into the cell, fills the cell it left, and
    /// keeps the minimum of the group it left.
    fn move_in(&mut self, u: &Slot, depth: u32, held: &mut IdSet<Cell>) -> Option<Move> {
        let board = &self.cells.board;
        let own = board.eligible(u.group).iter().copied();
        let mut acts: Vec<Act> = own.filter(|&a| board.length(a) == 1).collect();
        by_rank(self.st, u.group, &mut acts);
        for act in acts {
            if self.spent() {
                return None;
            }
            // Whose session keeps it out: the group's own, or another group's in this period.
            let blocker = blocked_by(self.st, act, u.group, u.period);
            let (pool, last_seat) = match blocker {
                Some(rule::ONCE_A_DAY | rule::WEEKLY_MAX) => {
                    (self.cells.by_group.get(u.group), false)
                }
                Some(rule::GROUPS_AT_ONCE) => (self.cells.by_period.get(u.period), true),
                _ => continue,
            };
            let sessions = pool.iter().filter(|s| self.may_move(s.cell, act, held));
            let mut sessions: Vec<Slot> = sessions.copied().collect();
            // The same day first (a stable sort).
            sessions.sort_by_key(|s| s.day != u.day);
            for from in sessions {
                if self.spent() {
                    break;
                }
                let mark = self.mark();
                self.unplace(act, from.group, from.period);
                if can_place(self.st, act, u.group, u.period) {
                    self.place(act, u.group, u.period);
                    if self.fill(&from, depth - 1, held).is_some()
                        && self.keep_minimum(act, from.group, depth, held)
                    {
                        return Some(Move {
                            act,
                            from,
                            last_seat,
                        });
                    }
                }
                self.undo_to(mark);
            }
        }
        None
    }
}
