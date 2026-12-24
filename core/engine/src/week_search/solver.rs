//! GEN-8.11 to 8.14: the exact search over a set of a day's cells, everything else held still.
//! Branch and bound: [`Solver::enter`] looks at the undecided cells, drops the branch when the
//! [`Bounds`] say it can't beat the best found, and picks the cell to branch on. Work is counted
//! in cells branched on and cells looked at, never time (GEN-8.17).

use std::rc::Rc;

use super::bounds::Bounds;
use super::open::Cost;
use super::over_run;
use crate::week_options::{
    ShortCounts, Shortfall, allowed, head_of, short_counts, shortfall, tie_of,
};
use crate::week_rules::{lex_less, priority_rank};
use crate::week_state::{
    Act, Board, Cell, Day, Group, Id, IdSet, Ledger, Period, Slot, Table, WeekState,
};

/// Steps between pauses inside one search, so the screen keeps the tab responsive.
const PAUSE_EVERY: i64 = 200;
/// "Step 8 budget": once a fuller arrangement is found, steps spent looking for one that changes
/// less.
const POLISH_WORK: i64 = 2000;

/// What a search looks for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Goal {
    /// More cells filled, leaving no more groups or sessions short of a minimum (GEN-8.12).
    Fill,
    /// Whether more cells could be filled, minimums aside: the week is left as it was (GEN-8.16).
    FillAnyway,
    /// As many cells filled, fewer groups or sessions short, no minimum given up (GEN-8.18).
    Minimums,
}

/// Which cell a search branches on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Order {
    /// The one with fewest options.
    FewestFirst,
    /// One a multi-block activity could start in, then fewest options.
    LongFirst,
    /// The same, that activity decided one start at a time (it starts here, or it doesn't): the
    /// order that proves days soonest.
    LongSplit,
}

/// What [`solve`] is asked.
#[derive(Debug, Clone, Copy)]
pub(super) struct Ask {
    pub goal: Goal,
    pub order: Order,
    /// The most steps it may take.
    pub budget: i64,
}

/// A cell a search changed: what it held and what it holds now.
pub(super) type Change = (Cell, Option<Act>, Option<Act>);

/// What a search found.
#[derive(Debug)]
pub(super) enum Found {
    /// A better arrangement: each cell it changed (put in, unless only asked whether there is
    /// one), and for [`Goal::FillAnyway`] who it would leave short.
    Better(Vec<Change>, Option<Cost>),
    /// None: searched to the end.
    NoBetter,
    /// None, as far as its work went.
    Unfinished,
}

/// A cell searched, and the period it starts at on the day searched: its own, but for a camp whose
/// ids hold a "|". There a cell's key can name another day's slot, and JavaScript takes its block
/// on this day.
#[derive(Debug, Clone, Copy)]
struct Var {
    slot: Slot,
    start: Period,
}

/// An activity that may start in a cell, and whether it bends a weekly max.
#[derive(Debug, Clone, Copy)]
struct Start {
    act: Act,
    bends: bool,
}

/// A way to decide a cell.
#[derive(Debug, Clone, Copy)]
enum Choice {
    Start(Start),
    /// This activity doesn't start here; the cell stays undecided.
    NotHere(Act),
    /// Nothing starts here. Whether it ends Open is decided once nothing can reach it.
    Nothing,
}

/// A choice made, with what undoing it takes away.
#[derive(Debug)]
struct Made {
    choice: Choice,
    cells: u32,
    changed: u32,
}

/// One level of the search. The levels are a list, not calls inside calls: a large day goes deeper
/// than a browser's WebAssembly stack.
#[derive(Debug)]
struct Level {
    /// The cells decided Open on the way in, since nothing could reach them.
    open: Vec<Var>,
    /// How many of them held something before.
    opened: u32,
    /// The cell branched on (none at a dead end), and the choices not yet tried.
    branch: Option<(Var, std::vec::IntoIter<Choice>)>,
    made: Option<Made>,
}

/// The best arrangement so far.
#[derive(Debug)]
struct Best {
    filled: u32,
    /// Of equally full days: fewer groups short, fewer sessions short, fewer weekly-max bends, then
    /// fewest cells changed (missed sessions matter most, Greg).
    rank: [f64; 4],
    bends: u32,
    changes: u32,
    cost: Option<Cost>,
    placed: Vec<(Act, Slot)>,
}

/// The search of one set of cells of a day.
struct Solver {
    ask: Ask,
    board: Rc<Board>,
    day: Day,
    vars: Vec<Var>,
    /// What each cell searched held before.
    was: Ledger<Cell, Option<Act>>,
    filled_before: u32,
    groups: Vec<Group>,
    short_before: Shortfall,

    // The arrangement as it stands.
    filled: u32,
    bends: u32,
    changes: u32,
    decided_open: IdSet<Cell>,
    no_start: IdSet<Cell>,
    /// The activities that may not start in a cell, each by what its id names.
    not_here: Ledger<Cell, IdSet<Act>>,

    /// How often each group's and each period's cells changed. What may start in a cell changes
    /// only with its group's or its periods', so it is worked out again only then.
    group_turn: Table<Group, u64>,
    period_turn: Table<Period, u64>,
    /// How many blocks the longest activity covers.
    longest: usize,
    /// What may start in each cell, and the turns it was worked out at.
    starts: Ledger<Cell, (u64, Vec<Start>)>,
    bounds: Bounds,

    work: i64,
    paused_at: i64,
    best: Option<Best>,
    /// The work done when the first better arrangement was found.
    found_at: Option<i64>,
}

fn now_in(st: &WeekState, k: Cell) -> Option<Act> {
    st.assigned.get(k).copied()
}

// GEN-8.12: a move never takes a group below a minimum it meets, and never makes either count
// larger; a group already short may trade a short session for another group's.
fn worse_short([pairs, sessions]: ShortCounts, before: &Shortfall) -> bool {
    let [had_pairs, had_sessions] = before.counts();
    pairs > had_pairs || sessions > had_sessions
}

fn lost_minimum(now: &Shortfall, before: &Shortfall) -> bool {
    now.iter().any(|(k, _)| before.of(k) == 0.0)
}

impl Solver {
    // ── What may go in a cell ──

    /// When what may start in the cell was last touched. Turns only go up, so their sum is the same
    /// exactly when each of them is.
    fn turn_of(&self, v: &Var) -> u64 {
        let day = self.board.periods_of(self.day);
        let from = self.board.index_of(v.start).unwrap_or(day.len());
        let ahead = day.iter().skip(from).take(self.longest);
        let own = *self.group_turn.get(v.slot.group);
        ahead.fold(own, |n, &p| n + self.period_turn.get(p))
    }

    fn turn_group(&mut self, g: Group) {
        if let Some(turn) = self.group_turn.get_mut(g) {
            *turn += 1;
        }
    }

    /// Placing or taking out the activity in the cell touches its group and every period it covers.
    fn turn_placement(&mut self, a: Act, v: &Var) {
        self.turn_group(v.slot.group);
        for p in self.board.covers(a, v.start) {
            if let Some(turn) = self.period_turn.get_mut(p) {
                *turn += 1;
            }
        }
    }

    fn starts_in(&self, v: &Var) -> &[Start] {
        let known = self.starts.get(v.slot.cell);
        known.map_or(&[], |(_, starts)| starts.as_slice())
    }

    /// Brings what may start in the cell up to date.
    fn refresh_starts(&mut self, st: &mut WeekState, v: &Var) {
        let turn = self.turn_of(v);
        let known = self.starts.get(v.slot.cell);
        if known.is_none_or(|(at, _)| *at != turn) {
            let starts = self.work_out_starts(st, v);
            self.starts.set(v.slot.cell, (turn, starts));
        }
    }

    /// The activities that may start in the cell now, every cell they cover being one searched and
    /// still undecided.
    fn work_out_starts(&self, st: &mut WeekState, v: &Var) -> Vec<Start> {
        let mut starts = Vec::new();
        if self.no_start.has(v.slot.cell) {
            return starts;
        }
        let g = v.slot.group;
        let not_here = self.not_here.get(v.slot.cell);
        for &a in self.board.eligible(g) {
            if not_here.is_some_and(|out| out.has(self.board.named_act(a))) {
                continue;
            }
            let Some(bends) = allowed(st, a, g, v.start) else {
                continue;
            };
            let mut own = self.board.covers(a, v.start);
            if own.all(|p| self.may_cover(self.board.cell(g, p))) {
                starts.push(Start { act: a, bends });
            }
        }
        starts
    }

    fn may_cover(&self, k: Cell) -> bool {
        self.was.has(k) && !self.decided_open.has(k)
    }

    // ── One step ──

    /// Looks at every undecided cell. The ones nothing can reach are decided Open; then, unless the
    /// branch can't beat the best, a cell to branch on is picked, or, with none left, the
    /// arrangement is weighed.
    fn enter(&mut self, st: &mut WeekState) -> Level {
        self.work += 1;
        let undecided = |v: &&Var| {
            let k = v.slot.cell;
            !st.assigned.has(k) && !self.decided_open.has(k)
        };
        let undecided: Vec<Var> = self.vars.iter().filter(undecided).copied().collect();
        st.search.look_at(undecided.len());
        let board = Rc::clone(&self.board);
        let mut reached: IdSet<Cell> = IdSet::default();
        for v in &undecided {
            self.refresh_starts(st, v);
            for s in self.starts_in(v) {
                let covered = board.covers(s.act, v.start);
                reached.extend(covered.map(|p| board.cell(v.slot.group, p)));
            }
        }
        let (live, open): (Vec<Var>, Vec<Var>) = undecided
            .iter()
            .copied()
            .partition(|v| reached.has(v.slot.cell));
        let opened = self.decide_open(&open);
        let branch = if self.cannot_improve(st, &live) {
            None
        } else if let Some(v) = self.pick(&live) {
            Some((v, self.choices(st, &v).into_iter()))
        } else {
            self.weigh(st);
            None
        };
        Level {
            open,
            opened,
            branch,
            made: None,
        }
    }

    /// Whether filling as many of these cells as they could ever hold still gives nothing better.
    fn cannot_improve(&mut self, st: &WeekState, live: &[Var]) -> bool {
        self.bounds.clear();
        for v in live {
            let known = self.starts.get(v.slot.cell);
            let starts = known.map_or(&[][..], |(_, starts)| starts.as_slice());
            let acts = starts.iter().map(|s| s.act);
            self.bounds.add(v.slot.group, v.start, acts);
        }
        // The flow costs more: worked out only when the sums leave it open.
        let most = self.bounds.by_sums(st);
        self.too_few(most) || self.too_few(self.bounds.by_flow(st, most).min(most))
    }

    /// Whether filling this many more cells is no better than the best. Among equally full days a
    /// search that weighs minimums can still do better further down, so only the bare question
    /// gives up on bends and changes too.
    fn too_few(&self, more: f64) -> bool {
        let filled = f64::from(self.filled) + more;
        let Some(best) = self
            .best
            .as_ref()
            .filter(|_| self.ask.goal != Goal::Minimums)
        else {
            let more_wanted = u32::from(self.ask.goal != Goal::Minimums);
            return filled < f64::from(self.filled_before + more_wanted);
        };
        filled < f64::from(best.filled)
            || (self.ask.goal == Goal::FillAnyway
                && filled == f64::from(best.filled)
                && (self.bends, self.changes) >= (best.bends, best.changes))
    }

    fn is_long(&self, s: &Start) -> bool {
        self.board.length(s.act) > 1
    }

    /// The first cell in the search's order that something may start in.
    fn pick(&self, live: &[Var]) -> Option<Var> {
        let long_first = self.ask.order != Order::FewestFirst;
        live.iter()
            .map(|v| (v, self.starts_in(v)))
            .filter(|(_, starts)| !starts.is_empty())
            .min_by_key(|(_, starts)| {
                let long = long_first && starts.iter().any(|s| self.is_long(s));
                (!long, starts.len())
            })
            .map(|(v, _)| *v)
    }

    /// The ways to decide the cell, the likeliest first: what it held, no bend, high priority, the
    /// activity the group has least, then the tie-break draw.
    fn choices(&self, st: &WeekState, v: &Var) -> Vec<Choice> {
        let mut starts = self.starts_in(v).to_vec();
        if self.ask.order == Order::LongSplit
            && let Some(&long) = starts.iter().find(|s| self.is_long(s))
        {
            return vec![Choice::Start(long), Choice::NotHere(long.act)];
        }
        let before = self.was.get(v.slot.cell).copied().flatten();
        let rank = |s: &Start| {
            (
                before != Some(self.board.named_act(s.act)),
                s.bends,
                priority_rank(self.board.act(s.act).priority),
                st.count(v.slot.group, s.act),
            )
        };
        let tie = |s: &Start| tie_of(st, &v.slot, s.act).unwrap_or(f64::NAN);
        starts.sort_by(|x, y| rank(x).cmp(&rank(y)).then(tie(x).total_cmp(&tie(y))));
        let starts = starts.into_iter().map(Choice::Start);
        starts.chain([Choice::Nothing]).collect()
    }

    /// Every cell is decided: keeps the arrangement if it is the best so far. (It fills enough:
    /// [`Solver::too_few`] has just said so.)
    fn weigh(&mut self, st: &WeekState) {
        let short = match self.ask.goal {
            Goal::FillAnyway => [0.0, 0.0],
            Goal::Fill | Goal::Minimums => short_counts(st, &self.groups),
        };
        let [pairs, sessions] = short;
        let rank = [
            pairs,
            sessions,
            f64::from(self.bends),
            f64::from(self.changes),
        ];
        let ranks_first = self.best.as_ref().is_none_or(|b| lex_less(&rank, &b.rank));
        let fuller = self.best.as_ref().is_some_and(|b| self.filled > b.filled);
        let better = match self.ask.goal {
            Goal::Fill => !worse_short(short, &self.short_before) && (fuller || ranks_first),
            Goal::FillAnyway => fuller || ranks_first,
            Goal::Minimums => {
                ranks_first
                    && !worse_short(short, &self.short_before)
                    && lex_less(&short, &self.short_before.counts())
                    && !lost_minimum(&shortfall(st, &self.groups), &self.short_before)
            }
        };
        if !better {
            return;
        }
        let heads = self.vars.iter().map(|v| v.slot);
        let heads = heads.filter(|s| !st.span_tails.has(s.cell));
        self.best = Some(Best {
            filled: self.filled,
            rank,
            bends: self.bends,
            changes: self.changes,
            cost: (self.ask.goal == Goal::FillAnyway)
                .then(|| {
                    let short = shortfall(st, &self.groups);
                    Cost::of(&self.board, &short, &self.short_before)
                })
                .flatten(),
            placed: heads
                .filter_map(|s| Some((now_in(st, s.cell)?, s)))
                .collect(),
        });
        self.found_at.get_or_insert(self.work);
    }

    // ── Deciding and undoing ──

    /// How many of these cells would change by holding this.
    fn changed(&self, cells: impl Iterator<Item = Cell>, to: Option<Act>) -> u32 {
        cells.map(|k| u32::from(self.was.get(k) != Some(&to))).sum()
    }

    /// Decides the cells Open; how many held something before.
    fn decide_open(&mut self, open: &[Var]) -> u32 {
        for v in open {
            self.turn_group(v.slot.group);
            self.decided_open.insert(v.slot.cell);
        }
        let opened = self.changed(open.iter().map(|v| v.slot.cell), None);
        self.changes += opened;
        opened
    }

    fn undo_open(&mut self, level: &Level) {
        for v in &level.open {
            self.turn_group(v.slot.group);
            self.decided_open.remove(v.slot.cell);
        }
        self.changes -= level.opened;
    }

    fn make(&mut self, st: &mut WeekState, v: &Var, choice: Choice) -> Made {
        let (g, k) = (v.slot.group, v.slot.cell);
        let (mut cells, mut changed) = (0, 0);
        match choice {
            Choice::Start(Start { act, bends }) => {
                st.place(act, g, v.start);
                self.turn_placement(act, v);
                let covered = self.board.covers(act, v.start);
                let covered = covered.map(|p| self.board.cell(g, p));
                cells = covered.clone().map(|_| 1).sum();
                changed = self.changed(covered, Some(self.board.named_act(act)));
                self.bends += u32::from(bends);
            }
            Choice::NotHere(a) => {
                let named = self.board.named_act(a);
                match self.not_here.get_mut(k) {
                    Some(out) => out.insert(named),
                    None => self.not_here.set(k, [named].into_iter().collect()),
                }
                self.turn_group(g);
            }
            Choice::Nothing => {
                self.no_start.insert(k);
                self.turn_group(g);
            }
        }
        self.filled += cells;
        self.changes += changed;
        Made {
            choice,
            cells,
            changed,
        }
    }

    fn unmake(&mut self, st: &mut WeekState, v: &Var, made: &Made) {
        let (g, k) = (v.slot.group, v.slot.cell);
        match made.choice {
            Choice::Start(Start { act, bends }) => {
                st.unplace(act, g, v.start);
                self.turn_placement(act, v);
                self.bends -= u32::from(bends);
            }
            Choice::NotHere(a) => {
                if let Some(out) = self.not_here.get_mut(k) {
                    out.remove(self.board.named_act(a));
                }
                self.turn_group(g);
            }
            Choice::Nothing => {
                self.no_start.remove(k);
                self.turn_group(g);
            }
        }
        self.filled -= made.cells;
        self.changes -= made.changed;
    }

    // ── The whole search ──

    /// Whether the search's work is spent, pausing now and then so the screen gets the tab back
    /// even inside one day's search.
    fn spent(&mut self, st: &mut WeekState) -> bool {
        if self.work - self.paused_at >= PAUSE_EVERY {
            self.paused_at = self.work;
            st.pause();
        }
        self.work > self.ask.budget
            || st.search.looks_left <= 0
            || over_run(st)
            || self.found_at.is_some_and(|at| self.work > at + POLISH_WORK)
    }

    /// Searches, leaving the cells as they were (nothing in them); whether it got to the end.
    fn run(&mut self, st: &mut WeekState) -> bool {
        let mut levels = vec![self.enter(st)];
        let mut finished = true;
        while let Some(mut top) = levels.pop() {
            if finished && self.spent(st) {
                finished = false;
            }
            if let Some((v, rest)) = top.branch.as_mut() {
                if let Some(made) = top.made.take() {
                    self.unmake(st, v, &made);
                }
                if finished && let Some(choice) = rest.next() {
                    top.made = Some(self.make(st, v, choice));
                    levels.push(top);
                    levels.push(self.enter(st));
                    continue;
                }
            }
            self.undo_open(&top);
        }
        finished
    }
}

/// GEN-8.13, 8.14: re-solves these free cells of day d exactly, everything else held still: more
/// cells filled than now, then fewer weekly-maximum bends, then fewest cells changed (each cell's
/// current activity tried first). Puts the best found in, or the original back.
pub(super) fn solve(st: &mut WeekState, d: Day, cells: &[Cell], ask: Ask) -> Found {
    let board = Rc::clone(&st.board);
    // Placements that reach outside the cells searched (or a kept cell) stay where they are.
    let inside: IdSet<Cell> = cells.iter().copied().collect();
    let mut taken_out: Ledger<Cell, (Act, Slot)> = Ledger::default();
    let mut fixed: IdSet<Cell> = IdSet::default();
    for &k in cells {
        if !st.assigned.has(k) {
            continue;
        }
        let head = head_of(st, k);
        let act = now_in(st, head);
        let own = act.map_or_else(|| vec![head], |a| board.placement(a, head));
        if !own.iter().all(|&x| inside.has(x) && !st.kept_keys.has(x)) {
            fixed.extend(own);
        } else if let (Some(act), Some(slot)) = (act, *st.search.free_at.get(head)) {
            taken_out.set(head, (act, slot));
        }
    }
    let mut vars: Vec<Var> = cells
        .iter()
        .filter(|&&k| !fixed.has(k))
        .filter_map(|&k| *st.search.free_at.get(k))
        .map(|slot| Var {
            slot,
            start: board.period_on(d, slot.period).unwrap_or(slot.period),
        })
        .collect();
    // By time block, then in the build's order.
    vars.sort_by_key(|v| (board.index_of(v.start), v.slot.group.at()));
    let mut was = Ledger::default();
    let mut groups: Vec<Group> = Vec::new();
    for Var { slot, .. } in &vars {
        was.set(slot.cell, now_in(st, slot.cell));
        if !groups.contains(&slot.group) {
            groups.push(slot.group);
        }
    }
    let filled = vars.iter().filter(|v| st.assigned.has(v.slot.cell));
    let mut solver = Solver {
        ask,
        day: d,
        was,
        filled_before: filled.map(|_| 1).sum(),
        short_before: shortfall(st, &groups),
        groups,
        vars,
        filled: 0,
        bends: 0,
        changes: 0,
        decided_open: IdSet::default(),
        no_start: IdSet::default(),
        not_here: Ledger::default(),
        group_turn: Table::filled(board.group_count(), 0),
        period_turn: Table::filled(board.period_count(), 0),
        longest: board.acts().map(|a| board.length(a)).max().unwrap_or(0),
        starts: Ledger::default(),
        bounds: Bounds::new(&board, d),
        work: 0,
        paused_at: 0,
        best: None,
        found_at: None,
        board,
    };
    let taken_out: Vec<(Act, Slot)> = taken_out.iter().map(|(_, was)| *was).collect();
    for (a, s) in &taken_out {
        st.unplace(*a, s.group, s.period);
    }
    let finished = solver.run(st);
    st.search.work_left -= solver.work;

    let mut put_in = |placed: &[(Act, Slot)]| {
        for (a, s) in placed {
            st.place(*a, s.group, s.period);
        }
    };
    let Some(best) = solver.best else {
        put_in(&taken_out);
        return if finished {
            Found::NoBetter
        } else {
            Found::Unfinished
        };
    };
    if ask.goal == Goal::FillAnyway {
        put_in(&taken_out);
        return Found::Better(Vec::new(), best.cost);
    }
    put_in(&best.placed);
    let changes = solver.vars.iter().filter_map(|v| {
        let k = v.slot.cell;
        let (from, to) = (solver.was.get(k).copied().flatten(), now_in(st, k));
        (from != to).then_some((k, from, to))
    });
    Found::Better(changes.collect(), None)
}

#[cfg(test)]
mod tests {
    use super::super::tests::{camp, ready, swim, two_blocks};
    use super::super::{free_on, start_search};
    use super::*;
    use serde_json::json;

    /// GEN-8.8, 8.17: one search stops when the cells it may look at run out, and when the run's
    /// work does, saying it didn't finish; with room it fills the cell.
    #[test]
    fn gen_8_17_a_search_stops_at_the_look_limit_and_the_run_ceiling() {
        let monday = Day::new(0);
        let search = |spend: &dyn Fn(&mut WeekState)| {
            let mut st = ready(&camp(&two_blocks(), &swim(), ",", &json!([])));
            start_search(&mut st);
            spend(&mut st);
            let cells: Vec<Cell> = free_on(&st, monday).iter().map(|s| s.cell).collect();
            let ask = Ask {
                goal: Goal::Fill,
                order: Order::LongFirst,
                budget: 1000,
            };
            let found = solve(&mut st, monday, &cells, ask);
            (found, st.assigned.len())
        };
        let (found, held) = search(&|_| ());
        assert!(matches!(found, Found::Better(moves, None) if moves.len() == 1));
        assert_eq!(held, 1);
        // The first step looks at both cells: with one or two looks left, that was the last.
        for looks in [1, 2] {
            let (found, held) = search(&|st| st.search.looks_left = looks);
            assert!(matches!(found, Found::Unfinished));
            assert_eq!(held, 0);
        }
        let (found, held) = search(&|st| st.run_work_left = Some(st.rule_checks + 1));
        assert!(matches!(found, Found::Unfinished));
        assert_eq!(held, 0);
    }
}
