//! GEN-8.25 to 8.27, 8.30: whether a chain that ended is kept, and which of two is better.

use super::chain::Chain;
use crate::week_options::{Shortfall, early_sessions, shortfall};
use crate::week_rules::lex_less;
use crate::week_state::{Day, Group, GroupAct, Table, WeekState};

/// The week as it was before a chain.
pub(super) struct Before {
    short: Shortfall,
    /// Sessions short.
    total: f64,
    /// Cells with nothing in them.
    empty: i64,
    /// Each day's free cells with nothing in them.
    open: Table<Day, usize>,
}

impl Before {
    pub fn new(st: &WeekState) -> Self {
        let groups: Vec<Group> = st.board.grid_groups().collect();
        let short = shortfall(st, &groups);
        let days = st.board.week_days();
        Self {
            total: total(short.iter()),
            short,
            empty: st.empty_cells,
            open: Table::new(days.map(|d| open_on(st, d)).collect(), 0),
        }
    }
}

/// What two chains are compared by, entry by entry: the lower first.
pub(super) type Rank = [f64; 6];

impl Chain<'_> {
    /// Keeps the chain as it stands if it may be kept and none so far is better.
    #[allow(clippy::cast_precision_loss)]
    pub fn weigh(&mut self) {
        let opened = self.st.empty_cells - self.before.empty;
        // GEN-8.26: the week has no more Open cells, nor has any day.
        if !self.last_resort && opened > 0 {
            return;
        }
        let now = self.short_now();
        let left = self.sessions_short(&now);
        // GEN-8.25: fewer sessions are short, and no group is newly or further short. GEN-8.30:
        // each cell the last resort leaves Open saves at least one.
        if left >= self.before.total || opened as f64 > self.before.total - left {
            return;
        }
        if now
            .iter()
            .any(|&(k, missing)| missing > self.before.short.of(k))
        {
            return;
        }
        if !self.last_resort && self.a_day_has_more_open() {
            return;
        }
        let rank = self.rank(left);
        if self
            .best
            .as_ref()
            .is_none_or(|(best, _)| lex_less(&rank, best))
        {
            self.best = Some((rank, self.steps.clone()));
        }
    }

    /// GEN-8.27: fewest sessions short, then fewest Open cells (the last resort the other way
    /// round, GEN-8.30); then fewest sessions over a weekly max, most early-week goals met, fewest
    /// back-to-back days, fewest moves.
    #[allow(clippy::cast_precision_loss)]
    fn rank(&self, short: f64) -> Rank {
        let open = self.st.empty_cells as f64;
        let (first, second) = if self.last_resort {
            (open, short)
        } else {
            (short, open)
        };
        let (st, groups) = (&*self.st, &self.groups);
        [
            first,
            second,
            over_max(st, groups),
            -early_met(st, groups),
            back_to_back(st, groups),
            self.steps.len() as f64,
        ]
    }

    /// The pairs of the chain's groups and an activity short now, with the sessions each is short,
    /// in the order [`shortfall`] gives them: two activities of one id are one pair, the last's.
    fn short_now(&self) -> Vec<(GroupAct, f64)> {
        let (st, board) = (&*self.st, self.board);
        let mut short: Vec<(GroupAct, f64)> = Vec::new();
        for &g in &self.groups {
            for &a in board.eligible(g) {
                let missing = board.act(a).min - st.sessions(g, a);
                if missing > 0.0 {
                    let pair = board.group_act(g, a);
                    match short.iter_mut().find(|(k, _)| *k == pair) {
                        Some((_, n)) => *n = missing,
                        None => short.push((pair, missing)),
                    }
                }
            }
        }
        short
    }

    /// Sessions short in the week now: as before it, but for the chain's groups.
    fn sessions_short(&self, now: &[(GroupAct, f64)]) -> f64 {
        let mut left = self.before.total;
        for &g in &self.groups {
            for (k, missing) in self.before.short.iter() {
                if self.board.is_of_group(k, g) {
                    left -= missing;
                }
            }
        }
        left + total(now.iter().copied())
    }

    fn a_day_has_more_open(&self) -> bool {
        let changed = |d: Day| {
            let mut steps = self.steps.iter();
            steps.any(|s| self.board.day_of(s.placement().period) == d)
        };
        let mut days = self.board.week_days();
        days.any(|d| changed(d) && open_on(self.st, d) > *self.before.open.get(d))
    }
}

fn total(short: impl Iterator<Item = (GroupAct, f64)>) -> f64 {
    short.fold(0.0, |n, (_, missing)| n + missing)
}

/// The day's free cells nothing is in.
fn open_on(st: &WeekState, d: Day) -> usize {
    let free = st.search.free_by_day.get(d).iter();
    free.filter(|s| !st.assigned.has(s.cell)).count()
}

/// Sessions over a weekly max, for these groups.
fn over_max(st: &WeekState, groups: &[Group]) -> f64 {
    let mut over = 0.0;
    for &g in groups {
        for a in st.board.acts() {
            if let Some(most) = st.board.act(a).max {
                over += (st.sessions(g, a) - most).max(0.0);
            }
        }
    }
    over
}

/// How many of these groups' early-week goals are met as the week stands.
fn early_met(st: &WeekState, groups: &[Group]) -> f64 {
    let mut met = 0.0;
    for &g in groups {
        for a in st.board.acts() {
            if let Some((goal, _)) = st.board.act(a).early
                && early_sessions(st, a, g).is_some_and(|(had, _)| f64::from(had) >= goal)
            {
                met += 1.0;
            }
        }
    }
    met
}

/// Same-activity sessions on back-to-back days, for these groups.
fn back_to_back(st: &WeekState, groups: &[Group]) -> f64 {
    let mut n = 0.0;
    for &g in groups {
        for a in st.board.acts() {
            let next_days = st.board.week_days().skip(1);
            for (d, next) in st.board.week_days().zip(next_days) {
                if st.on_day(g, d, a) && st.on_day(g, next, a) {
                    n += 1.0;
                }
            }
        }
    }
    n
}

#[cfg(test)]
mod tests {
    use std::rc::Rc;

    use serde_json::json;

    use super::super::chain::{Placement, Step};
    use super::super::tests::{lake_week, put, week, week_of};
    use super::super::{PAIR_WORK, best_chain, put_in};
    use super::{Chain, open_on, shortfall};
    use crate::week_search::SearchMove;
    use crate::week_state::{Act, WeekState};

    /// The best chain giving g one more Swim: its work, and each cell it changed (key, from, to).
    fn swim_chain(st: &mut WeekState, trade: bool) -> (i64, Option<Vec<[String; 3]>>) {
        let (g, swim) = (st.group_id("g"), st.act_id("swim"));
        let board = Rc::clone(&st.board);
        let (work, steps) = best_chain(st, &board, (g, swim), PAIR_WORK, trade);
        let held = |a: Option<Act>| a.map_or("Open", |a| board.act_text(a)).to_owned();
        let change = |m: SearchMove| [board.cell_text(m.cell), held(m.from), held(m.to)];
        let moves = steps.map(|steps| put_in(st, &board, &steps));
        (work, moves.map(|ms| ms.into_iter().map(change).collect()))
    }

    /// GEN-8.26: outside the last resort a chain never leaves a day with more Open cells, even
    /// when the week as a whole has fewer. Moving two-block Arts from Monday to Tuesday for a
    /// second Swim on Monday would leave Monday's second cell Open; Swim goes in on Tuesday.
    #[test]
    fn gen_8_26_no_day_ends_with_more_open() {
        let acts = json!([
            { "id": "swim", "name": "Swim", "timesPerWeekMin": 2 },
            { "id": "arts", "name": "Arts", "length": 2, "timesPerWeekMin": 1 }
        ]);
        let mut st = week(3, &["g"], &acts, &json!([]));
        put(&mut st, "arts", "g", 0, "b0");
        put(&mut st, "swim", "g", 2, "b0");
        let (_, moves) = swim_chain(&mut st, false);
        assert_eq!(moves.unwrap(), [["g|1|b0", "Open", "swim"]]);
    }

    /// GEN-8.30: the last resort leaves a cell Open only when each one saves a session short.
    /// Swim for g means taking out h's two-block Canoe, and nothing else fits h then: two cells
    /// Open to save one session, so no chain.
    #[test]
    fn gen_8_30_each_cell_left_open_saves_a_session() {
        let extra = json!([
            { "id": "crafts", "name": "Crafts" },
            { "id": "games", "name": "Games" }
        ]);
        let mut st = lake_week(1, &extra);
        put(&mut st, "crafts", "g", 0, "b0");
        put(&mut st, "games", "g", 0, "b1");
        let before = st.search.work_left;
        let (work, moves) = swim_chain(&mut st, true);
        assert!(moves.is_none());
        // GEN-8.28: every move tried is charged to the search's budget.
        assert!(work > 0);
        assert_eq!(before - st.search.work_left, work);
    }

    /// GEN-8.30: the last resort leaves as few cells Open as it can before it saves the most.
    /// Swim for g on Monday takes out h's Canoe: Arts gives h its minimum in one cell and the
    /// other is left Open (two sessions saved, no fewer Open). Swim on Tuesday saves one and
    /// fills a cell, so it is the one kept.
    #[test]
    fn gen_8_30_the_last_resort_leaves_fewest_open_first() {
        let extra = json!([{ "id": "arts", "name": "Arts", "timesPerWeekMin": 1 }]);
        let mut st = lake_week(2, &extra);
        let (_, moves) = swim_chain(&mut st, true);
        assert_eq!(moves.unwrap(), [["g|1|b0", "Open", "swim"]]);
    }

    /// GEN-8.26: only the days the chain moved something on are looked at. Group "g|0"'s cell on
    /// Tuesday at "b" and group "g"'s on Monday at "1|b" have one key, `g|0|1|b`: moving g's Arts
    /// along Monday leaves Monday as full, and that Tuesday cell is not looked at.
    #[test]
    fn gen_8_26_only_the_days_moved_on_are_looked_at() {
        let arts = json!([{ "id": "arts", "name": "Arts" }]);
        let mut st = week_of(2, &["b", "1|b"], &["g", "g|0"], &arts, &json!([]));
        put(&mut st, "arts", "g", 0, "1|b");
        let (act, group) = (st.act_id("arts"), st.group_id("g"));
        let [from, to] = ["1|b", "b"].map(|b| Placement {
            act,
            group,
            period: st.period_id(0, b),
        });
        let board = Rc::clone(&st.board);
        let mut chain = Chain::new(&mut st, &board, (group, act), 1, false);
        chain.take(Step::Lifted(from));
        assert!(chain.a_day_has_more_open());
        chain.take(Step::Placed(to));
        assert!(!chain.a_day_has_more_open());
        let tuesday = board.day_of(chain.st.period_id(1, "b"));
        assert!(open_on(chain.st, tuesday) > *chain.before.open.get(tuesday));
    }

    /// GEN-8.25: a chain that leaves the group newly short of an activity is not kept, though it
    /// leaves fewer sessions short in all: Swim and Arts for Crafts, which the group needs too.
    #[test]
    fn gen_8_25_never_newly_short_even_with_fewer_short() {
        for (crafts_min, kept) in [(0, true), (1, false)] {
            let acts = json!([{ "id": "swim", "name": "Swim", "timesPerWeekMin": 1 },
                              { "id": "arts", "name": "Arts", "timesPerWeekMin": 1 },
                              { "id": "crafts", "name": "Crafts", "timesPerWeekMin": crafts_min }]);
            let mut st = week(1, &["g"], &acts, &json!([]));
            put(&mut st, "crafts", "g", 0, "b0");
            let group = st.group_id("g");
            let [crafts, swim, arts] =
                [("crafts", "b0"), ("swim", "b0"), ("arts", "b1")].map(|(a, b)| Placement {
                    act: st.act_id(a),
                    group,
                    period: st.period_id(0, b),
                });
            let board = Rc::clone(&st.board);
            let mut chain = Chain::new(&mut st, &board, (group, swim.act), 1, false);
            for step in [Step::Lifted(crafts), Step::Placed(swim), Step::Placed(arts)] {
                chain.take(step);
            }
            chain.weigh();
            assert_eq!(chain.best.is_some(), kept);
        }
    }

    /// GEN-8.25: a chain that fills a cell but leaves as many sessions short is not kept.
    #[test]
    fn gen_8_25_as_many_short_is_not_enough() {
        let acts = json!([{ "id": "swim", "name": "Swim", "timesPerWeekMin": 1 },
                          { "id": "games", "name": "Games" }]);
        for (name, kept) in [("swim", true), ("games", false)] {
            let mut st = week(1, &["g"], &acts, &json!([]));
            let (board, group) = (Rc::clone(&st.board), st.group_id("g"));
            let (swim, act) = (st.act_id("swim"), st.act_id(name));
            let period = st.period_id(0, "b0");
            let mut chain = Chain::new(&mut st, &board, (group, swim), 1, false);
            chain.take(Step::Placed(Placement { act, group, period }));
            chain.weigh();
            assert_eq!(chain.best.is_some(), kept);
        }
    }

    /// Which of two chains (what each places for g, at these days and blocks) is kept, tried in
    /// this order. Three days, Swim twice a week, Crafts at most once.
    fn better(last_resort: bool, chains: [&[(&str, usize, &str)]; 2]) -> usize {
        let acts = json!([{ "id": "swim", "name": "Swim", "timesPerWeekMin": 2 },
                          { "id": "crafts", "name": "Crafts", "timesPerWeekMax": 1 },
                          { "id": "games", "name": "Games" }]);
        let mut st = week(3, &["g"], &acts, &json!([]));
        let (board, group) = (Rc::clone(&st.board), st.group_id("g"));
        let mut chain = Chain::new(&mut st, &board, (group, Act::default()), 1, last_resort);
        let mut kept = 0;
        for (i, placed) in chains.into_iter().enumerate() {
            let start = chain.mark();
            for &(a, d, b) in placed {
                let (act, period) = (chain.st.act_id(a), chain.st.period_id(d, b));
                chain.take(Step::Placed(Placement { act, group, period }));
            }
            let before = chain.best.as_ref().map(|(rank, _)| *rank);
            chain.weigh();
            if chain.best.as_ref().map(|(rank, _)| *rank) != before {
                kept = i;
            }
            chain.undo_to(start);
        }
        kept
    }

    /// GEN-8.27, 8.30: fewest sessions short before fewest cells Open; in the last resort, the
    /// other way round.
    #[test]
    fn gen_8_27_fewest_short_first_but_in_the_last_resort() {
        let fuller = [("swim", 0, "b0"), ("games", 1, "b0"), ("crafts", 2, "b0")];
        let fewer_short = [("swim", 0, "b0"), ("swim", 2, "b0")];
        assert_eq!(better(false, [&fuller, &fewer_short]), 1);
        assert_eq!(better(true, [&fuller, &fewer_short]), 0);
    }

    /// GEN-8.27: of two chains alike so far, the one with fewer sessions over a weekly max.
    #[test]
    fn gen_8_27_then_fewest_over_a_weekly_max() {
        let over = [("swim", 0, "b0"), ("crafts", 0, "b1"), ("crafts", 2, "b0")];
        let within = [("swim", 0, "b0"), ("crafts", 0, "b1"), ("games", 2, "b0")];
        assert_eq!(better(false, [&over, &within]), 1);
        assert_eq!(better(false, [&within, &over]), 0);
    }

    /// The sessions short now are the ones [`shortfall`] gives, two activities of one id too: they
    /// are one pair, short what the last one is.
    #[test]
    fn short_now_is_the_shortfall_of_its_groups() {
        let acts = json!([
            { "id": "swim", "name": "First", "timesPerWeekMin": 3 },
            { "id": "arts", "name": "Arts", "timesPerWeekMin": 1 },
            { "id": "swim", "name": "Last", "timesPerWeekMin": 2 }
        ]);
        for (swims, short) in [
            (0, vec![1.0, 2.0]),
            (1, vec![1.0, 1.0]),
            (2, vec![1.0, 1.0]),
        ] {
            let mut st = week(3, &["g", "h"], &acts, &json!([]));
            for d in 0..swims {
                put(&mut st, "swim", "g", d, "b0");
            }
            let (board, group) = (Rc::clone(&st.board), st.group_id("g"));
            let mut chain = Chain::new(&mut st, &board, (group, Act::default()), 1, false);
            let now = chain.short_now();
            assert_eq!(now.iter().map(|(_, n)| *n).collect::<Vec<_>>(), short);
            assert!(shortfall(chain.st, &[group]).iter().eq(now));
            chain.groups.push(board.group_called("h").unwrap());
            let both = shortfall(chain.st, &chain.groups);
            assert!(both.iter().eq(chain.short_now()));
        }
    }
}
