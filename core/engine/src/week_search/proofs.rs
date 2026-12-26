//! GEN-8.15: that a day already holds the most it can, proven without searching it. Two limits on
//! the whole day: each group's day on its own added up, and each time block's seats added up. A
//! group's day or a time block full on its own never proves a cell.

use std::rc::Rc;

use super::flow::{Flow, Node};
use super::open::plainly_open;
use super::{free_on, groups_on, out_of_work, overlaps_kept};
use crate::js::{max, min, text};
use crate::week_rules::OpenWhy;
use crate::week_state::{Act, Board, Day, Group, IdSet, Period, Place, Slot, WeekState};

/// "Step 8 budget": steps a group's day may take to be measured on its own before that proof is
/// skipped.
const GROUP_DAY_WORK: i64 = 20000;

/// Whether the day already holds the most it can: as many cells filled as the smaller of the two
/// limits. Both read only what never moves, so each day's is worked out once, its work charged to
/// the build's.
pub(super) fn day_holds_most(st: &mut WeekState, d: Day) -> bool {
    if st.search.day_limit.get(d).is_none() {
        // No limit by group once a group's can't be told.
        let mut groups = groups_on(st, d).into_iter();
        let by_group = groups.try_fold(0.0, |n, g| {
            if out_of_work(st) {
                return None;
            }
            st.pause();
            Some(n + group_day_most(st, g, d)?)
        });
        let most = min(by_group.unwrap_or(f64::INFINITY), by_periods(st, d));
        if let Some(limit) = st.search.day_limit.get_mut(d) {
            *limit = Some(most);
        }
    }
    at_its_limit(st, d)
}

/// Whether the day is filled to its limit, once that is worked out ([`day_holds_most`]).
#[allow(clippy::cast_precision_loss)]
fn at_its_limit(st: &WeekState, d: Day) -> bool {
    let free = free_on(st, d).iter();
    let filled = free.filter(|s| st.assigned.has(s.cell)).count() as f64;
    st.search
        .day_limit
        .get(d)
        .is_some_and(|most| filled >= most)
}

/// The days a cell is left Open on because of how that very day was searched. A reason that rests
/// on what never moves (nothing fits the cell alone, the day holds the most it ever could), or is no
/// proof (the search ran out of work, a trade for a minimum), holds however the other cells of the
/// week are arranged; these days' reasons hold only while each group keeps the day's activities.
/// `Searched` stays in the list to be careful: no camp tried so far, made up or recorded, left a
/// cell Open for it. It takes a day proven full with a cell something still fits, and moves between
/// days come after a day's search, so it isn't shown that none can.
pub fn days_proven_as_they_are(st: &WeekState) -> IdSet<Day> {
    let mut days = IdSet::default();
    for c in &st.search.open_cells {
        let by_its_day = matches!(
            c.why,
            OpenWhy::Overlap | OpenWhy::Searched | OpenWhy::Full | OpenWhy::MinCost
        );
        if let Some(s) = st.search.free_at.get(c.cell)
            && by_its_day
            && !plainly_open(st, s)
            && !at_its_limit(st, s.day)
        {
            days.insert(s.day);
        }
    }
    days
}

/// Each time block's most, added up; each looks at every free cell of the day.
fn by_periods(st: &mut WeekState, d: Day) -> f64 {
    let mut periods: Vec<Period> = Vec::new();
    for s in free_on(st, d) {
        if !periods.contains(&s.period) {
            periods.push(s.period);
        }
    }
    let cells = free_on(st, d).len();
    let mut most = 0.0;
    for p in periods {
        most += period_most(st, p);
        st.search.work_left -= 1;
        st.search.look_at(cells);
    }
    most
}

/// The search of one group's day on its own.
struct GroupDay<'a> {
    board: &'a Board,
    free: IdSet<Period>,
    cells: Vec<Period>,
    acts: Vec<Act>,
    taken: IdSet<Period>,
    /// The activities already in.
    used: IdSet<Act>,
    best: f64,
    work: i64,
}

impl GroupDay<'_> {
    fn clashes(&self, p: Period) -> bool {
        self.taken.has(p) || self.board.peers(p).iter().any(|&q| self.taken.has(q))
    }

    /// Whether every period the activity would take from this one is there and free.
    fn has_room(&self, a: Act, p: Period) -> bool {
        self.board.fits_day(a, p)
            && self
                .board
                .covers_clear(a, p)
                .all(|(q, clear)| clear && self.free.has(q) && !self.clashes(q))
    }

    /// Tries the cells from the i-th on, `room` being the length of every activity not yet in.
    /// None when it took too long to be sure.
    fn go(&mut self, i: usize, filled: f64, room: f64) -> Option<()> {
        self.work += 1;
        if self.work > GROUP_DAY_WORK {
            return None;
        }
        self.best = max(self.best, filled);
        #[allow(clippy::cast_precision_loss)]
        let left = (self.cells.len() - i) as f64;
        let Some(&p) = self.cells.get(i) else {
            return Some(());
        };
        if filled + min(left, room) <= self.best {
            return Some(());
        }
        let board = self.board;
        for n in 0..self.acts.len() {
            let Some(&a) = self.acts.get(n) else {
                continue;
            };
            if self.used.has(a) || !self.has_room(a, p) {
                continue;
            }
            let span = board.act(a).span;
            self.used.insert(a);
            self.taken.extend(board.covers(a, p));
            self.go(i + 1, filled + span, room - span)?;
            board.covers(a, p).for_each(|q| self.taken.remove(q));
            self.used.remove(a);
        }
        self.go(i + 1, filled, room)
    }
}

/// The most cells a group's day can hold on its own, other groups aside: each activity it is set
/// up for and doesn't already have that day in a kept cell, at most once, at its full length, in
/// free cells whose times don't overlap. None when that takes too long to be sure. Its steps are
/// charged to the build's work.
fn group_day_most(st: &mut WeekState, g: Group, d: Day) -> Option<f64> {
    let board = Rc::clone(&st.board);
    let free: IdSet<Period> = free_on(st, d)
        .iter()
        .filter(|s| s.group == g && !overlaps_kept(st, g, s.period))
        .map(|s| s.period)
        .collect();
    let day = board.periods_of(d).iter().copied();
    let cells: Vec<Period> = day.filter(|&p| free.has(p)).collect();
    let Some(&first) = cells.first() else {
        return Some(0.0);
    };
    let own = st.search.free_at.get(board.cell(g, first)).as_ref();
    let kept = kept_acts(st, g, d);
    let acts: Vec<Act> = own
        .map_or(&[][..], |s| board.eligible(s.group))
        .iter()
        .copied()
        .filter(|&a| !kept.has(a))
        .collect();
    let room = acts.iter().fold(0.0, |n, &a| n + board.act(a).span);
    let mut day = GroupDay {
        board: &board,
        free,
        cells,
        acts,
        taken: IdSet::default(),
        used: IdSet::default(),
        best: 0.0,
        work: 0,
    };
    let done = day.go(0, 0.0, room);
    st.search.work_left -= day.work;
    st.search.looks_left -= day.work;
    done.map(|()| day.best)
}

/// The activities the group has in a kept cell that day (once a day counts them).
fn kept_acts(st: &WeekState, g: Group, d: Day) -> IdSet<Act> {
    let board = &st.board;
    let mut acts = IdSet::default();
    for (k, kept) in st.kept_cells.iter() {
        let (group, period) = board.sides(k);
        if group == g && board.day_of(period) == d && text(kept.item.get("kind")) == "A" {
            let id = kept.item.get("id");
            acts.extend(id.and_then(|id| board.act_with_id(id)));
        }
    }
    acts
}

/// The most groups a time block can hold, by a flow: each group with a free cell then to an
/// activity it is set up for and that runs then, each activity up to its groups at once, each
/// place up to its groups that fit, after kept cells and other programs. Once a day and same
/// division are left out, so this is never less than the truth (GEN-3.14).
fn period_most(st: &WeekState, p: Period) -> f64 {
    let board = &st.board;
    let here: Vec<&Slot> = free_on(st, board.day_of(p))
        .iter()
        .filter(|s| s.period == p && !overlaps_kept(st, s.group, p))
        .collect();
    #[allow(clippy::cast_precision_loss)]
    let float = |n: usize| n as f64;
    let kept = |g: Group| st.kept_keys.has(board.cell(g, p));
    let many = float(here.len());
    let mut flow = Flow::new(board);
    let mut places: Vec<Place> = Vec::new();
    for a in board.acts() {
        let left = board.act(a).at_once.map_or(many, |at_once| {
            let then = board.act_time(a, p);
            let users = st.activity_users.list(then).iter();
            at_once - board.others_doing(then) - float(users.filter(|u| kept(u.group)).count())
        });
        let Some((l, fit)) = board.shared_place(a) else {
            flow.join(Node::Act(a), Node::Sink, min(left, many));
            continue;
        };
        flow.join(Node::Act(a), Node::Place(l), min(left, many));
        if !places.contains(&l) {
            places.push(l);
            let there = board.place_time(l, p);
            let users = st.place_usage.list(there).iter();
            let users = float(users.filter(|o| kept(o.group)).count());
            let left = fit - board.others_there(there) - users;
            flow.join(Node::Place(l), Node::Sink, left);
        }
    }
    for s in &here {
        flow.join(Node::Source, Node::Group(s.group), 1.0);
        // Its first block only (`setup.js` runsAt).
        for &a in board
            .eligible(s.group)
            .iter()
            .filter(|&&a| !board.off_at(a, p))
        {
            flow.join(Node::Group(s.group), Node::Act(a), 1.0);
        }
    }
    flow.most(many)
}

#[cfg(test)]
mod tests {
    use super::super::start_search;
    use super::super::tests::{camp, ready, two_blocks};
    use super::*;
    use crate::week_state::Id;
    use serde_json::{Value, json};

    /// GEN-8.15, "Step 8 budget": a group's day too large to measure on its own within 20,000
    /// steps gives no limit (never a wrong one), and its steps are charged to the build's work.
    #[test]
    fn gen_8_15_a_group_day_too_large_to_measure_gives_no_limit() {
        // A chain of blocks each overlapping the next, and as many one-block activities: at most
        // every other block holds one, but the bound counts every block, so the search can't
        // stop early.
        let n = 10;
        let names: Vec<(String, String, String)> = (0..n)
            .map(|i| {
                let start = 8 * 60 + 30 * i;
                (
                    format!("b{i:02}"),
                    format!("{:02}:{:02}", start / 60, start % 60),
                    format!("{:02}:{:02}", (start + 45) / 60, (start + 45) % 60),
                )
            })
            .collect();
        let blocks: Vec<(&str, &str, &str)> = names
            .iter()
            .map(|(a, b, c)| (a.as_str(), b.as_str(), c.as_str()))
            .collect();
        let acts: Vec<Value> = (0..n)
            .map(|i| json!({ "id": format!("a{i:02}"), "name": format!("A{i:02}") }))
            .collect();
        let row = vec![""; n].join(",");
        let mut st = ready(&camp(&blocks, &Value::Array(acts), &row, &json!([])));
        start_search(&mut st);
        let g1 = st.group_id("g1");
        let (work, looks) = (st.search.work_left, st.search.looks_left);
        assert_eq!(group_day_most(&mut st, g1, Day::new(0)), None);
        assert_eq!(work - st.search.work_left, GROUP_DAY_WORK + 1);
        assert_eq!(looks - st.search.looks_left, GROUP_DAY_WORK + 1);
    }

    /// GEN-8.17: measuring the time blocks is work too: a step each, and a look at every free cell.
    #[test]
    fn gen_8_17_measuring_the_time_blocks_is_charged() {
        let acts = json!([{ "id": "swim", "name": "Swim" }, { "id": "art", "name": "Art" }]);
        let mut st = ready(&camp(&two_blocks(), &acts, ",", &json!([])));
        start_search(&mut st);
        let (work, looks) = (st.search.work_left, st.search.looks_left);
        assert_eq!(by_periods(&mut st, Day::new(0)), 2.0);
        assert_eq!(work - st.search.work_left, 2);
        assert_eq!(looks - st.search.looks_left, 4);
    }
}
