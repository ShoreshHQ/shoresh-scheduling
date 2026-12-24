//! GEN-8.3: one more session of an activity for a group, by an ejection chain: lift what sits in
//! the cells it needs, place it, and put back what that left short, itself by a chain.

use super::chain::Chain;
use crate::week_options::{blocked_by, can_place};
use crate::week_rules::rule;
use crate::week_state::{Act, Cell, Group, IdSet, Slot};

/// The cells a session would take, and the head of the multi-block placement to lift for each that
/// has one.
struct Room {
    cells: Vec<Cell>,
    spans: Vec<Cell>,
}

impl Chain<'_> {
    /// GEN-8.3: one more session of `act` for the group, in the first of its cells where that ends
    /// whole, chains up to `depth` deep. `held`: cells that stay as they are. `most_empty`: the
    /// most empty cells the week may have then (GEN-8.4).
    pub fn raise(
        &mut self,
        act: Act,
        group: Group,
        depth: u32,
        held: &IdSet<Cell>,
        most_empty: Option<i64>,
    ) -> bool {
        for head in self.cells.by_group.get(group) {
            if self.spent() {
                return false;
            }
            let Some(room) = self.room(act, head, held) else {
                continue;
            };
            let mark = self.mark();
            if self.raise_at(act, head, &room, depth, held)
                && most_empty.is_none_or(|most| self.st.empty_cells <= most)
            {
                return true;
            }
            self.undo_to(mark);
        }
        false
    }

    /// GEN-8.2: whether the group has its weekly minimum of the activity, or can be given one more
    /// by a chain one less deep.
    pub fn keep_minimum(&mut self, act: Act, group: Group, depth: u32, held: &IdSet<Cell>) -> bool {
        self.st.sessions(group, act) >= self.st.board.act(act).min
            || (depth > 0 && self.raise(act, group, depth - 1, held, None))
    }

    /// The room for a session starting here; none when it can't be made: the activity isn't the
    /// group's or its length doesn't fit, or a cell isn't one to fill, is held, has the activity
    /// already, or has a placement that can't be lifted.
    fn room(&self, act: Act, head: &Slot, held: &IdSet<Cell>) -> Option<Room> {
        let st = &self.st;
        if !st.board.is_for(act, head.group) || !st.board.fits_day(act, head.period) {
            return None;
        }
        let periods = st.board.covers(act, head.period);
        let cells: Vec<Cell> = periods.map(|p| st.board.cell(head.group, p)).collect();
        let mut spans = Vec::new();
        for &k in &cells {
            if held.has(k) || !st.to_fill.has(k) || self.holds(k, act) {
                return None;
            }
            if !st.assigned.has(k) || self.is_single(k) {
                continue;
            }
            let span = self.span_over(k)?;
            if self.span_cells(span).iter().any(|&x| held.has(x)) {
                return None;
            }
            spans.push(span);
        }
        Some(Room { cells, spans })
    }

    /// The session placed here and everything it moved put right; false when it can't be, for the
    /// caller to undo.
    fn raise_at(
        &mut self,
        act: Act,
        head: &Slot,
        room: &Room,
        depth: u32,
        held: &IdSet<Cell>,
    ) -> bool {
        let mut lifted: Vec<Act> = Vec::new();
        let mut vacated: Vec<Cell> = Vec::new();
        for &span in &room.spans {
            // Not the session's own cells: where keys with a "|" in an id lay one placement over
            // another, putting the rest right can empty one again, and it isn't refilled.
            let beyond = self.span_cells(span).into_iter();
            vacated.extend(beyond.filter(|x| !room.cells.contains(x)));
            lifted.extend(self.lift(span));
        }
        for &k in &room.cells {
            lifted.extend(self.lift(k));
        }
        let blocker = blocked_by(self.st, act, head.group, head.period);
        let moved = if blocker == Some(rule::GROUPS_AT_ONCE) && depth > 0 {
            self.free_a_seat(act, head, held)
        } else {
            Vec::new()
        };
        if !can_place(self.st, act, head.group, head.period) {
            return false;
        }
        self.place(act, head.group, head.period);

        let mut held = held.clone();
        held.extend(room.cells.iter().copied());
        held.extend(moved.iter().map(|s| s.cell));
        // A peer's cell is refilled as the peer it is: with a "|" in an id, its key can also name
        // another slot.
        let at = &self.cells.at;
        lifted
            .iter()
            .all(|&l| self.keep_minimum(l, head.group, depth, &held))
            && vacated.iter().all(|&k| self.refill(k, *at.get(k)))
            && moved
                .iter()
                .all(|s| self.keep_minimum(act, s.group, depth, &held))
            && moved.iter().all(|s| self.refill(s.cell, Some(*s)))
    }

    /// Lifts other groups' sessions of the activity in this period, one at a time, until it can go
    /// here; the cells they left.
    fn free_a_seat(&mut self, act: Act, head: &Slot, held: &IdSet<Cell>) -> Vec<Slot> {
        let mut moved = Vec::new();
        for s in self.cells.by_period.get(head.period) {
            if !self.may_move(s.cell, act, held) {
                continue;
            }
            self.unplace(act, s.group, s.period);
            moved.push(*s);
            if can_place(self.st, act, head.group, head.period) {
                break;
            }
        }
        moved
    }
}
