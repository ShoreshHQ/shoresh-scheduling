//! GEN-8.24, 8.29: every way a chain can go on, each tried in turn and undone. A session goes into
//! its group's cells on a day the group doesn't have it; what was there is lifted, or another
//! group's session that fills the activity or its place; the cells left empty get something else.

use super::chain::{Chain, Placement, Step};
use crate::week_options::{allowed, head_of};
use crate::week_state::{Act, Cell, Group, Period, WeekState};

impl<'a> Chain<'a> {
    /// Tries every way to do what is left in at most `placements` more, and weighs each chain that
    /// ends. Sessions to place first, then the emptied cells: a cell is refilled once nothing else
    /// is going to take it.
    pub fn run(&mut self, placements: u32) {
        if self.spent() {
            return;
        }
        if let Some((act, group)) = self.owed.pop() {
            if let Some(more) = placements.checked_sub(1) {
                self.place_session(act, group, more);
            }
            self.owed.push((act, group));
        } else if let Some(cell) = self.emptied.pop() {
            self.refill(cell, placements);
            self.emptied.push(cell);
        } else {
            self.weigh();
        }
    }

    /// An emptied cell gets any one-block activity allowed for its group there.
    fn refill(&mut self, cell: Cell, placements: u32) {
        if self.st.assigned.has(cell) {
            self.run(placements);
            return;
        }
        let board = self.board;
        let cut = board.cut(cell);
        let (group, period) = (cut.group, cut.period);
        let mut something_fits = false;
        for &act in board.eligible(group) {
            if self.spent() {
                return;
            }
            let one_block = board.length(act) == 1;
            // The last resort leaves a cell Open only when nothing allowed is left for its group
            // there, a longer activity starting there included.
            if !one_block && (!self.last_resort || something_fits) {
                continue;
            }
            self.tried();
            if !self.allowed(act, group, period) {
                continue;
            }
            something_fits = true;
            if one_block {
                let mark = self.mark();
                self.place(act, group, period);
                self.run(placements);
                self.undo_to(mark);
            }
        }
        // Or left Open, when the chain fills another cell in its place; in the last resort, only
        // another group's cell, and only when nothing allowed fits it.
        if !self.last_resort || !(something_fits || group == self.short) {
            self.run(placements);
        }
    }

    /// The session in each of the places it could start.
    fn place_session(&mut self, act: Act, group: Group, more: u32) {
        for periods in self.starts(act, group) {
            let Some(&first) = periods.first() else {
                continue;
            };
            if self.spent() {
                return;
            }
            self.tried();
            let mark = self.mark();
            if self.clear(act, group, periods) {
                if self.allowed(act, group, first) {
                    self.place(act, group, first);
                    self.run(more);
                } else if more > 0 {
                    self.make_room(act, group, periods, more);
                }
            }
            self.undo_to(mark);
        }
    }

    /// The periods of each place the activity could go, in day and block order: cells of the
    /// group's that may change, on a day it doesn't have the activity.
    fn starts(&self, act: Act, group: Group) -> Vec<&'a [Period]> {
        let board = self.board;
        let without = |&d: &_| !self.st.on_day(group, d, act);
        let runs = board
            .week_days()
            .filter(without)
            .flat_map(|d| board.periods_of(d).windows(board.length(act).max(1)));
        let may_change = |&p: &Period| movable(self.st, board.cell(group, p));
        runs.filter(|run| run.iter().all(may_change)).collect()
    }

    /// Lifts whatever is in the group's cells then, for the activity to go there. False when a
    /// placement there reaches a kept cell, or is the activity's own.
    fn clear(&mut self, act: Act, group: Group, periods: &[Period]) -> bool {
        let mut lifted = Vec::new();
        for &p in periods {
            let Some(there) = placement_at(self.st, self.board.cell(group, p)) else {
                continue;
            };
            if there.act == act || !self.may_lift(there) {
                return false;
            }
            self.take(Step::Lifted(there));
            lifted.push(there);
        }
        self.owe(&lifted, group, periods);
        true
    }

    /// The activity, or its place, is full then: another group's session there makes room.
    fn make_room(&mut self, act: Act, group: Group, periods: &[Period], more: u32) {
        let board = self.board;
        let Some(&first) = periods.first() else {
            return;
        };
        let (day, place) = (board.day_of(first), board.place_of(act));
        // One set for every call but the ones inside another, which start their own.
        let mut seen = std::mem::take(&mut self.seen);
        seen.clear();
        for other in board.grid_groups().filter(|&h| h != group) {
            for &p in periods {
                // The block the cell's key names: with a "|" in an id, maybe another, or none.
                let then = board.period_on(day, board.cut(board.cell(group, p)).period);
                let Some(there) = then.and_then(|q| placement_at(self.st, board.cell(other, q)))
                else {
                    continue;
                };
                let head = board.cell(there.group, there.period);
                if seen.has(head) {
                    continue;
                }
                seen.insert(head);
                let shares_place = place.is_some() && board.place_of(there.act) == place;
                if there.act != act && !shares_place || !self.may_lift(there) {
                    continue;
                }
                if self.spent() {
                    return;
                }
                self.tried();
                let mark = self.mark();
                self.take(Step::Lifted(there));
                if self.allowed(act, group, first) {
                    self.place(act, group, first);
                    self.owe(&[there], other, &[]);
                    let new = !self.groups.contains(&other);
                    if new {
                        self.groups.push(other);
                    }
                    self.run(more - 1);
                    if new {
                        self.groups.pop();
                    }
                }
                self.undo_to(mark);
            }
        }
        self.seen = seen;
    }

    fn place(&mut self, act: Act, group: Group, period: Period) {
        self.take(Step::Placed(Placement { act, group, period }));
    }

    /// GEN-8.25: whether the activity can go there with at most its weekly max bent.
    fn allowed(&mut self, act: Act, group: Group, period: Period) -> bool {
        allowed(self.st, act, group, period).is_some()
    }

    fn may_lift(&self, x: Placement) -> bool {
        x.cells(self.board).all(|k| movable(self.st, k))
    }
}

/// GEN-8.25: whether the cell is one the search may change: never a kept one.
fn movable(st: &WeekState, k: Cell) -> bool {
    st.search.free_at.get(k).is_some() && !st.kept_keys.has(k)
}

/// The placement covering a cell.
fn placement_at(st: &WeekState, k: Cell) -> Option<Placement> {
    if !st.assigned.has(k) {
        return None;
    }
    let head = head_of(st, k);
    let cut = st.board.cut(head);
    Some(Placement {
        act: *st.assigned.get(head)?,
        group: cut.group,
        period: cut.period,
    })
}

#[cfg(test)]
mod tests {
    use std::rc::Rc;

    use serde_json::json;

    use super::super::tests::{put, week_of};
    use super::*;

    /// GEN-8.24: a session never takes the place of one of its own activity. Group "g|0"'s cell at
    /// block "b" and group "g"'s at "0|b" have one key, `g|0|0|b`: Swim there is no session of
    /// "g|0"'s, and still isn't lifted for one.
    #[test]
    fn gen_8_24_an_activity_never_makes_way_for_itself() {
        let acts = json!([{ "id": "swim", "name": "Swim", "timesPerWeekMin": 1 },
                          { "id": "arts", "name": "Arts" }]);
        for (held, clears) in [("swim", false), ("arts", true)] {
            let blocks = ["0", "b", "0|b"];
            let mut st = week_of(1, &blocks, &["g", "g|0"], &acts, &json!([]));
            put(&mut st, held, "g", 0, "0|b");
            let (swim, group) = (st.act_id("swim"), st.group_id("g|0"));
            let there = [st.period_id(0, "b")];
            let board = Rc::clone(&st.board);
            let mut chain = Chain::new(&mut st, &board, (group, swim), 1, false);
            assert_eq!(chain.clear(swim, group, &there), clears);
        }
    }
}
