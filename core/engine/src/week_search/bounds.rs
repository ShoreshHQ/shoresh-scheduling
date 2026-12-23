//! The most more cells a day's undecided cells could still fill, however they are filled: never
//! less than the truth, so the day search may drop a branch these say can't beat its best. Three
//! bounds, the dearest last: each group's activities (once a day each), each time block's seats,
//! and a flow from groups to activities to places (GEN-8.15).
//!
//! Counts are `f64`: how many groups another program sends may be any number above 0.

use std::rc::Rc;

use super::flow::{Flow, Node};
use crate::js::{max, min};
use crate::week_state::{Act, Board, Day, Group, IdSet, Period, Place, Table, WeekState};

/// A group's or a time block's undecided cells, and the activities that could cover them.
#[derive(Debug, Clone, Default)]
struct Tally {
    cells: f64,
    acts: IdSet<Act>,
}

impl Tally {
    fn clear(&mut self) {
        self.cells = 0.0;
        self.acts.clear();
    }
}

/// The undecided cells of a day and what could go in them.
#[derive(Debug)]
pub(super) struct Bounds {
    board: Rc<Board>,
    day: Day,
    by_group: Table<Group, Tally>,
    by_period: Table<Period, Tally>,
    /// The periods each activity could start in.
    starts: Table<Act, IdSet<Period>>,
}

/// The seats an activity has left in a period: its groups at once, less who is there.
fn seats_left(st: &WeekState, a: Act, p: Period) -> f64 {
    let Some(at_once) = st.board.act(a).at_once else {
        return f64::INFINITY;
    };
    let then = st.board.act_time(a, p);
    #[allow(clippy::cast_precision_loss)]
    let users = st.activity_users.list(then).len() as f64;
    at_once - users - st.board.others_doing(then)
}

/// The groups that still fit at a place in a period.
fn fit_left(st: &WeekState, (l, fit): (Place, f64), p: Period) -> f64 {
    let then = st.board.place_time(l, p);
    #[allow(clippy::cast_precision_loss)]
    let there = st.place_usage.list(then).len() as f64;
    fit - there - st.board.others_there(then)
}

/// The most sessions, each `long` blocks, that start where they may (`starts`, by block), with at
/// most `caps` at once in each block and `most` in all.
///
/// As many as fit at each start, earliest first. No choice beats it: sessions are all one length,
/// so moving one to an earlier start that has room frees every later block it held.
fn sessions_most(long: usize, mut caps: Vec<f64>, starts: &[bool], most: f64) -> f64 {
    let mut held = 0.0;
    for (t, _) in starts.iter().enumerate().filter(|(_, may)| **may) {
        let Some(covered) = caps.get_mut(t..).and_then(|c| c.get_mut(..long)) else {
            continue;
        };
        let n = covered.iter().fold(most - held, |n, &c| min(n, c.floor()));
        covered.iter_mut().for_each(|c| *c -= n);
        held += n;
    }
    held
}

impl Bounds {
    pub fn new(board: &Rc<Board>, day: Day) -> Self {
        Self {
            board: Rc::clone(board),
            day,
            by_group: Table::filled(board.group_count(), Tally::default()),
            by_period: Table::filled(board.period_count(), Tally::default()),
            starts: Table::filled(board.acts().count(), IdSet::default()),
        }
    }

    /// Forgets every cell.
    pub fn clear(&mut self) {
        self.by_group.rows_mut().iter_mut().for_each(Tally::clear);
        self.by_period.rows_mut().iter_mut().for_each(Tally::clear);
        self.starts.rows_mut().iter_mut().for_each(IdSet::clear);
    }

    /// One more undecided cell, a group's in a period, and the activities that could start there.
    pub fn add(&mut self, g: Group, p: Period, acts: impl Iterator<Item = Act>) {
        if let Some(there) = self.by_period.get_mut(p) {
            there.cells += 1.0;
        }
        let Some(own) = self.by_group.get_mut(g) else {
            return;
        };
        own.cells += 1.0;
        for a in acts {
            own.acts.insert(a);
            if let Some(starts) = self.starts.get_mut(a) {
                starts.insert(p);
            }
            for q in self.board.covers(a, p) {
                if let Some(there) = self.by_period.get_mut(q) {
                    there.acts.insert(a);
                }
            }
        }
    }

    fn acts_in<'a>(&'a self, tally: &'a Tally) -> impl Iterator<Item = Act> + 'a {
        self.board.acts().filter(|&a| tally.acts.has(a))
    }

    /// The time blocks with a cell to fill.
    fn periods(&self) -> impl Iterator<Item = (Period, &Tally)> {
        let all = self.by_period.ids().zip(self.by_period.rows());
        all.filter(|(_, there)| there.cells > 0.0)
    }

    /// The most by adding up: each group's cells, or each time block's, on their own.
    pub fn by_sums(&self, st: &WeekState) -> f64 {
        let mut by_group = 0.0;
        for own in self.by_group.rows() {
            let blocks = self
                .acts_in(own)
                .fold(0.0, |n, a| n + self.board.act(a).span);
            by_group += min(own.cells, blocks);
        }
        let mut by_period = 0.0;
        let mut places = Vec::new();
        for (p, there) in self.periods() {
            by_period += min(there.cells, self.seats_at(st, p, there, &mut places));
        }
        min(by_group, by_period)
    }

    /// Seats left in a period for the activities that could cover it: groups at once, then the
    /// places they share. `places`: room to work in.
    fn seats_at(
        &self,
        st: &WeekState,
        p: Period,
        there: &Tally,
        places: &mut Vec<((Place, f64), f64)>,
    ) -> f64 {
        places.clear();
        let mut seats = 0.0;
        for a in self.acts_in(there) {
            let left = seats_left(st, a, p);
            match self.board.shared_place(a) {
                None => seats += left,
                Some(at) => match places.iter_mut().find(|((l, _), _)| *l == at.0) {
                    Some((_, want)) => *want += left,
                    None => places.push((at, left)),
                },
            }
        }
        let shared = places.iter();
        seats + shared.fold(0.0, |n, &(at, want)| n + min(want, fit_left(st, at, p)))
    }

    /// The most by a flow from groups to activities to places, looking no further than `enough`.
    pub fn by_flow(&self, st: &WeekState, enough: f64) -> f64 {
        let board = &self.board;
        let mut flow = Flow::new(board);
        for (g, own) in self.by_group.ids().zip(self.by_group.rows()) {
            flow.join(Node::Source, Node::Group(g), own.cells);
            for a in self.acts_in(own) {
                flow.join(Node::Group(g), Node::Act(a), board.act(a).span);
            }
        }
        let mut places: Vec<(Place, f64)> = Vec::new();
        for a in board.acts() {
            let cells = self.cells_most(st, a);
            let shared = board.shared_place(a);
            let to = shared.map_or(Node::Sink, |(l, _)| Node::Place(l));
            flow.join(Node::Act(a), to, cells);
            if let Some(at) = shared
                && cells > 0.0
                && !places.contains(&at)
            {
                places.push(at);
            }
        }
        for at in places {
            let here = |a| board.place_of(a) == Some(at.0);
            let mut room = 0.0;
            for (p, there) in self.periods() {
                if self.acts_in(there).any(here) {
                    room += min(max(0.0, fit_left(st, at, p)), there.cells);
                }
            }
            flow.join(Node::Place(at.0), Node::Sink, room);
        }
        flow.most(enough)
    }

    /// The most cells one activity could fill: its sessions, at most one a group.
    fn cells_most(&self, st: &WeekState, a: Act) -> f64 {
        let groups = self.by_group.rows().iter();
        let groups = groups.fold(0.0, |n, own| if own.acts.has(a) { n + 1.0 } else { n });
        if groups == 0.0 {
            return 0.0;
        }
        let cap = |p: Period| {
            let there = self.by_period.get(p);
            if there.acts.has(a) {
                max(0.0, min(seats_left(st, a, p), there.cells))
            } else {
                0.0
            }
        };
        let day = self.board.periods_of(self.day);
        // A block id the day has twice is one period, at its last place.
        let starts = |(t, &p): (usize, &Period)| {
            self.starts.get(a).has(p) && self.board.index_of(p) == Some(t)
        };
        let long = self.board.length(a);
        if long == 1 {
            let at = day.iter().enumerate().filter(|&x| starts(x));
            return min(groups, at.fold(0.0, |n, (_, &p)| n + cap(p)));
        }
        let caps = day.iter().map(|&p| cap(p)).collect();
        let starts: Vec<bool> = day.iter().enumerate().map(starts).collect();
        self.board.act(a).span * sessions_most(long, caps, &starts, groups)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::random::Mulberry32;

    /// Every way to start sessions, one block after another.
    fn best_of_all(long: usize, caps: &[f64], starts: &[bool], most: f64, t: usize) -> f64 {
        if t == starts.len() {
            return 0.0;
        }
        let mut best = best_of_all(long, caps, starts, most, t + 1);
        let covered = caps.get(t..t + long);
        if starts[t] && most >= 1.0 && covered.is_some_and(|c| c.iter().all(|&c| c >= 1.0)) {
            let mut less = caps.to_vec();
            less[t..t + long].iter_mut().for_each(|c| *c -= 1.0);
            best = best.max(1.0 + best_of_all(long, &less, starts, most - 1.0, t));
        }
        best
    }

    /// GEN-8.15: earliest first holds as many sessions as any choice, over random days.
    #[test]
    fn gen_8_15_earliest_first_holds_the_most_sessions() {
        let mut dice = Mulberry32::new(8);
        let mut draw = |n: f64| (dice.next_draw() * n).floor();
        let mut held = 0.0;
        for _ in 0..3000 {
            let blocks = 1 + draw(6.0) as usize;
            let long = 1 + draw(4.0) as usize;
            let caps: Vec<f64> = (0..blocks).map(|_| draw(8.0) / 2.0).collect();
            let starts: Vec<bool> = (0..blocks).map(|_| draw(3.0) > 0.0).collect();
            let most = draw(6.0);
            let want = best_of_all(long, &caps, &starts, most, 0);
            assert_eq!(sessions_most(long, caps, &starts, most), want);
            held += want;
        }
        assert!(held > 1000.0);
    }
}
