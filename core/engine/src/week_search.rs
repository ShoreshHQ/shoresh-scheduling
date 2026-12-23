//! Step 8 of the protocol, part 2 (`docs/engine/protocol.md`, GEN-8.10 to 8.18; `weekSearch.js`):
//! search before giving up. It runs after never-blank (step 7) on every cell still Open, and ends
//! with each Open cell filled, proven unfillable (with the proof's reason), or said to be left when
//! the search's work ran out (never silent, never called a proof). Then the moves between days
//! ([`crate::week_across`], 8.24-8.32) and the search again on the days they changed (8.26).
//!
//! Why it exists ("Why each pass exists"): after never-blank bent only the weekly max (#146), 23%
//! of cells were left Open on the 400 camps; Greg's step 8 says rearrange until every cell fills,
//! and keep a gap only if it is proven impossible. Its order ("How the passes depend on each
//! other"): never-blank first, so the search only sees cells nothing allowed fits; the search a day
//! at a time, since every limit that can't bend is about one day; then the moves between days,
//! because it can't cross days, then the search again on the days a move changed; the last resort
//! after every way that keeps all cells filled.
//!
//! For each day, cheapest first: cells nothing can ever go in (kept time overlaps them, nothing
//! set up for the group, no length fits); the day already holding as much as a limit on the whole
//! day allows (GEN-8.15); a small region's exact search per Open cell; the whole day's exact
//! search, branch and bound. Work is counted in search steps and cells looked at, never time
//! (GEN-8.17), the same on every machine.

use std::collections::HashMap;
use std::rc::Rc;

use serde_json::{Value, json};

use crate::js::{compare_by, max, min, text};
use crate::progress::Now;
use crate::week_across::move_across_days;
use crate::week_options::{Shortfall, allowed, busy_at, head_of, runs_here, shortfall, tie_of};
use crate::week_repair::Trade;
use crate::week_rules::why::{
    BUDGET, FULL, LENGTH, MIN_COST, NONE_FOR, OFF_TIME, OVERLAP, SEARCHED,
};
use crate::week_rules::{lex_less, priority_rank, why::TRADE};
use crate::week_state::{
    Act, Board, Cell, Day, Group, Id, IdSet, Kept, Ledger, Period, Place, Slot, Table, WeekState,
};

// GEN-8.17, "Step 8 budget": work counted in search steps (each decides one cell): a region's
// search, a whole day's, the polish after a fuller day is found, the first try at a fuller day,
// the minimums pass per day, and the whole build's.
const REGION_WORK: i64 = 2000;
/// Steps between pauses inside one search, so the screen keeps the tab responsive.
const PAUSE_EVERY: i64 = 200;
const DAY_WORK: i64 = 60000;
const POLISH_WORK: i64 = 2000;
const FIND_WORK: i64 = 20000;
const MINIMUM_WORK: i64 = 5000;
const TOTAL_WORK: i64 = 2_000_000;
/// The ceiling on cells looked at over the whole build.
pub const LOOK_LIMIT: i64 = 15_000_000;
// Steps a group's day may take to be measured on its own before that proof is skipped.
const GROUP_DAY_WORK: i64 = 20000;

/// The group and activity a cell's reason names: who a fuller day would leave short (GEN-8.16),
/// or who a trade gave a minimum (GEN-8.31).
#[derive(Debug, Clone, PartialEq)]
pub struct Cost {
    /// The group.
    pub group_id: Value,
    /// The activity.
    pub activity_id: Value,
}

/// A cell the search or a move between days changed (GEN-8.14, 8.27: `moved`).
#[derive(Debug, Clone, PartialEq)]
pub struct SearchMove {
    /// The cell.
    pub cell: Cell,
    /// What it held (None: Open).
    pub from: Option<Act>,
    /// What it holds now.
    pub to: Option<Act>,
    /// Why: "fill" or "minimum".
    pub why: &'static str,
    /// The cells the change filled.
    pub to_fill: Vec<Cell>,
}

/// A cell still Open and why (GEN-9.6).
#[derive(Debug, Clone, PartialEq)]
pub struct OpenCell {
    /// The cell.
    pub cell: Cell,
    /// Its reason's code.
    pub why: &'static str,
    /// The group and activity the reason names, when it names one.
    pub cost: Option<Cost>,
}

/// The search's bookkeeping (`weekSearch.js` startSearch).
#[derive(Debug, Clone, Default)]
pub struct Search {
    /// Search steps left for the whole build.
    pub work_left: i64,
    /// Cells it may still look at.
    pub looks_left: i64,
    /// Every cell it changed, in order.
    pub moves: Vec<SearchMove>,
    /// What it found for each day it could not fill further.
    pub day_why: HashMap<Day, &'static str>,
    /// Each day's most, without search, once worked out.
    day_limit: HashMap<Day, f64>,
    /// For a [`MIN_COST`] day: who a fuller day would leave short.
    day_cost: HashMap<Day, Option<Cost>>,
    /// Cells the last resort left Open on purpose (GEN-8.29 to 8.31).
    pub trade_open: Ledger<Cell, Trade>,
    /// Each day's free cells.
    pub free_by_day: Table<Day, Vec<Slot>>,
    /// Every free cell, by its cell.
    pub free_at: Table<Cell, Option<Slot>>,
    /// The ids of the activities each group holds in a kept cell each day.
    kept_acts: HashMap<(Group, Day), Vec<Value>>,
    /// Why each cell still Open is Open (step 9 words it).
    pub open_cells: Vec<OpenCell>,
}

/// GEN-8.8: whether the run's work is spent: rule checks plus the cells the search looked at.
fn over_run(st: &WeekState) -> bool {
    let used =
        i128::from(st.rule_checks) + i128::from(LOOK_LIMIT) - i128::from(st.search.looks_left);
    st.run_work_left
        .is_some_and(|left| used >= i128::from(left))
}

/// Whether the search's work, its looks or the run's work is spent.
pub fn out_of_work(st: &WeekState) -> bool {
    st.search.work_left <= 0 || st.search.looks_left <= 0 || over_run(st)
}

/// Prepares the search: every free cell is one it may fill, and its work budget.
pub(crate) fn start_search(st: &mut WeekState) {
    st.search.work_left = TOTAL_WORK;
    st.search.looks_left = LOOK_LIMIT;
    st.search.moves = Vec::new();
    st.search.day_why = HashMap::new();
    st.search.day_limit = HashMap::new();
    st.search.day_cost = HashMap::new();
    st.search.trade_open = Ledger::default();
    // Every free cell, the ones left out for an overlapping cell included, is the search's.
    let board = Rc::clone(&st.board);
    let busy: Vec<Slot> = st.busy_then.iter().map(|(_, s)| *s).collect();
    for s in busy {
        if !st.to_fill.has(s.cell) {
            st.open_slots.push(s);
            st.to_fill.insert(s.cell);
            st.empty_cells += 1;
        }
    }
    st.busy_then = Ledger::default();
    let mut by_day = Table::filled(board.week_days().count(), Vec::new());
    for s in &st.free_slots {
        if let Some(list) = by_day.get_mut(s.day) {
            list.push(*s);
        }
    }
    st.search.free_by_day = by_day;
    st.search.free_at = board.by_cell(&st.free_slots);
    let mut kept: HashMap<(Group, Day), Vec<Value>> = HashMap::new();
    for (k, Kept { item, .. }) in st.kept_cells.iter() {
        if text(item.get("kind")) == "A" {
            let cut = board.cut(k);
            let id = item.get("id").cloned().unwrap_or(Value::Null);
            let there = (board.named_group(cut.group), board.day_of(cut.period));
            let list = kept.entry(there).or_default();
            if !list.contains(&id) {
                list.push(id);
            }
        }
    }
    st.search.kept_acts = kept;
}

fn overlaps_kept(st: &WeekState, g: Group, p: Period) -> bool {
    let board = &st.board;
    board
        .peers(p)
        .iter()
        .any(|&q| st.kept_keys.has(board.cell(g, q)))
}

/// The cells of the placement whose head this is.
fn cells_of_head(st: &WeekState, head: Cell) -> Vec<Cell> {
    let board = &st.board;
    let cut = board.cut(head);
    match st.assigned.get(head) {
        Some(&a) => board
            .covers(a, cut.period)
            .map(|p| board.cell(cut.group, p))
            .collect(),
        None => vec![head],
    }
}

fn free_on(st: &WeekState, d: Day) -> &[Slot] {
    st.search.free_by_day.get(d)
}

/// The groups with a free cell that day, in the order of their cells.
fn groups_on(st: &WeekState, d: Day) -> Vec<Group> {
    let mut groups: Vec<Group> = Vec::new();
    for s in free_on(st, d) {
        if !groups.contains(&s.group) {
            groups.push(s.group);
        }
    }
    groups
}

// ── Proofs that need no search ─────────────────────────────────────────────

/// The search of one group's day on its own (`groupDayMost`'s go).
struct GroupDay<'a> {
    board: &'a Board,
    free: IdSet<Period>,
    cells: Vec<Period>,
    acts: Vec<Act>,
    taken: IdSet<Period>,
    /// The activities already in, each by what its id names.
    used: IdSet<Act>,
    best: f64,
    work: i64,
}

impl GroupDay<'_> {
    fn clashes(&self, p: Period) -> bool {
        self.taken.has(p) || self.board.peers(p).iter().any(|&q| self.taken.has(q))
    }

    /// The periods the activity would take from this one, when all of them are there and free.
    fn room_for(&self, a: Act, p: Period) -> Option<Vec<Period>> {
        let mut own: Vec<Period> = Vec::new();
        for x in self.board.covers(a, p) {
            let apart = !own.iter().any(|&o| self.board.peers(o).contains(&x));
            if !self.free.has(x) || self.clashes(x) || !apart {
                return None;
            }
            own.push(x);
        }
        self.board.fits_day(a, p).then_some(own)
    }

    /// False when it took too long to be sure.
    fn go(&mut self, i: usize, filled: f64, room: f64) -> bool {
        self.work += 1;
        if self.work > GROUP_DAY_WORK {
            return false;
        }
        if filled > self.best {
            self.best = filled;
        }
        #[allow(clippy::cast_precision_loss)]
        let left = (self.cells.len() - i) as f64;
        if i == self.cells.len() || filled + min(left, room) <= self.best {
            return true;
        }
        let Some(&p) = self.cells.get(i) else {
            return true;
        };
        if !self.clashes(p) {
            for n in 0..self.acts.len() {
                let Some(&a) = self.acts.get(n) else {
                    continue;
                };
                let id = self.board.named_act(a);
                if self.used.has(id) {
                    continue;
                }
                let Some(own) = self.room_for(a, p) else {
                    continue;
                };
                let span = self.board.act(a).span;
                self.used.insert(id);
                self.taken.extend(own.iter().copied());
                if !self.go(i + 1, filled + span, room - span) {
                    return false;
                }
                for &x in &own {
                    self.taken.remove(x);
                }
                self.used.remove(id);
            }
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
    let kept = st.search.kept_acts.get(&(board.named_group(g), d));
    let own = st.search.free_at.get(board.cell(g, first));
    let acts: Vec<Act> = own
        .map_or(&[][..], |s| board.eligible(s.group))
        .iter()
        .copied()
        .filter(|&a| !kept.is_some_and(|k| k.contains(&board.act(a).id)))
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
    let (best, work) = (day.best, day.work);
    st.search.work_left -= work;
    st.search.looks_left -= work;
    done.then_some(best)
}

/// Most units from node 0 to node 1 (unit-step augmenting paths; the graphs here are a few dozen
/// nodes). Capacities are whole numbers.
fn max_flow(n: usize, edges: &[(usize, usize, f64)]) -> f64 {
    let mut adj: Vec<Vec<usize>> = vec![Vec::new(); n];
    let mut to: Vec<usize> = Vec::new();
    let mut cap: Vec<f64> = Vec::new();
    for &(u, v, c) in edges {
        if let Some(a) = adj.get_mut(u) {
            a.push(to.len());
        }
        to.push(v);
        cap.push(c);
        if let Some(a) = adj.get_mut(v) {
            a.push(to.len());
        }
        to.push(u);
        cap.push(0.0);
    }
    fn push(
        u: usize,
        adj: &[Vec<usize>],
        to: &[usize],
        cap: &mut [f64],
        seen: &mut [bool],
    ) -> bool {
        if u == 1 {
            return true;
        }
        if let Some(x) = seen.get_mut(u) {
            *x = true;
        }
        for &e in adj.get(u).map_or(&[][..], Vec::as_slice) {
            let (Some(&c), Some(&v)) = (cap.get(e), to.get(e)) else {
                continue;
            };
            if c > 0.0 && !seen.get(v).copied().unwrap_or(true) && push(v, adj, to, cap, seen) {
                if let Some(x) = cap.get_mut(e) {
                    *x -= 1.0;
                }
                if let Some(x) = cap.get_mut(e ^ 1) {
                    *x += 1.0;
                }
                return true;
            }
        }
        false
    }
    let mut total = 0.0;
    loop {
        let mut seen = vec![false; n];
        if !push(0, &adj, &to, &mut cap, &mut seen) {
            return total;
        }
        total += 1.0;
    }
}

/// What a flow's node stands for: a group, an activity or a place, each as its id's text names it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum Node {
    Group(Group),
    Act(Act),
    Place(Place),
}

/// Node numbers for a flow: 0 the source, 1 the sink, then each as it is first asked for.
struct Nodes<'a> {
    board: &'a Board,
    seen: HashMap<Node, usize>,
}

impl<'a> Nodes<'a> {
    fn new(board: &'a Board) -> Self {
        Self {
            board,
            seen: HashMap::new(),
        }
    }
    fn node(&mut self, n: Node) -> usize {
        let next = self.count();
        *self.seen.entry(n).or_insert(next)
    }
    fn group(&mut self, g: Group) -> usize {
        self.node(Node::Group(self.board.named_group(g)))
    }
    fn act(&mut self, a: Act) -> usize {
        self.node(Node::Act(self.board.named_act(a)))
    }
    fn place(&mut self, l: Place) -> usize {
        self.node(Node::Place(self.board.named_place(l)))
    }
    fn count(&self) -> usize {
        self.seen.len() + 2
    }
}

/// The most groups a time block can hold, by a flow: each group with a free cell then to an
/// activity it is set up for and that runs then, each activity up to its groups at once, each
/// place up to its groups that fit, after kept cells and other programs. Once a day and same
/// division are left out, so this is never less than the truth (GEN-8.15, GEN-3.14).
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
    let mut nodes = Nodes::new(board);
    let mut edges = Vec::new();
    for a in board.acts() {
        let left = match board.act(a).at_once {
            None => many,
            Some(at_once) => {
                let then = board.act_time(a, p);
                let users = st.activity_users.list(then).iter();
                let users = float(users.filter(|u| kept(u.group)).count());
                at_once - board.others_doing(then) - users
            }
        };
        let out = board.shared_place(a).map_or(1, |(l, _)| nodes.place(l));
        let from = nodes.act(a);
        edges.push((from, out, max(0.0, min(left, many))));
    }
    let mut places: Vec<Place> = Vec::new();
    for (l, fit) in board.acts().filter_map(|a| board.shared_place(a)) {
        if places.contains(&l) {
            continue;
        }
        places.push(l);
        let there = board.place_time(l, p);
        let users = st.place_usage.list(there).iter();
        let users = float(users.filter(|o| kept(o.group)).count());
        let left = fit - board.others_there(there) - users;
        let from = nodes.place(l);
        edges.push((from, 1, max(0.0, left)));
    }
    for s in &here {
        let g = nodes.group(s.group);
        edges.push((0, g, 1.0));
        for &a in board.eligible(s.group) {
            // Its first block only (`setup.js` runsAt).
            if !board.off_at(a, p) {
                let to = nodes.act(a);
                edges.push((g, to, 1.0));
            }
        }
    }
    max_flow(nodes.count(), &edges)
}

fn short_of(st: &WeekState, groups: &[Group]) -> Shortfall {
    shortfall(st, groups.iter().copied())
}

/// GEN-8.16: the first group and activity (in the build's order) further short now than before.
fn cost_of(board: &Board, now: &Shortfall, before: &Shortfall) -> Option<Cost> {
    let (k, _) = now.iter().find(|&(k, missing)| missing > before.of(k))?;
    let key = board.group_act_text(k);
    let mut parts = key.split('|');
    Some(Cost {
        group_id: Value::from(parts.next().unwrap_or_default()),
        activity_id: parts.next().map_or(Value::Null, Value::from),
    })
}

// GEN-8.12: a move never takes a group below a minimum it meets, and never makes either count
// larger; a group already short may trade a short session for another group's.
fn worse_short(now: &Shortfall, before: &Shortfall) -> bool {
    let ([pairs, sessions], [had_pairs, had_sessions]) = (now.counts(), before.counts());
    pairs > had_pairs || sessions > had_sessions
}

fn lost_minimum(now: &Shortfall, before: &Shortfall) -> bool {
    now.iter().any(|(k, _)| before.of(k) == 0.0)
}

/// The most sessions of one activity a day can hold: each `span` blocks long, starting only at
/// `starts` (block indexes), at most caps[t] at once in block t, and at most `most` in all. Exact,
/// so never more than the truth for the week as it stands.
fn sessions_most(span: f64, caps: &[f64], starts: &[usize], most: f64) -> f64 {
    if span == 1.0 {
        let mut total = 0.0;
        for t in starts {
            total += caps.get(*t).copied().unwrap_or(f64::NAN);
        }
        return min(most, total);
    }
    let mut running = Vec::new();
    #[allow(clippy::cast_precision_loss)]
    while (running.len() as f64) < span - 1.0 {
        running.push(0i64);
    }
    let mut memo = HashMap::new();
    sessions_go(span, caps, starts, most, 0, &running, 0, &mut memo)
}

#[allow(clippy::too_many_arguments, clippy::cast_precision_loss)]
fn sessions_go(
    span: f64,
    caps: &[f64],
    starts: &[usize],
    most: f64,
    t: usize,
    running: &[i64],
    used: i64,
    memo: &mut HashMap<(usize, Vec<i64>, i64), f64>,
) -> f64 {
    if t == caps.len() || used as f64 >= most {
        return 0.0;
    }
    let key = (t, running.to_vec(), used);
    if let Some(v) = memo.get(&key) {
        return *v;
    }
    let active: i64 = running.iter().sum();
    let mut best = 0.0;
    let room = if starts.contains(&t) && t as f64 + span <= caps.len() as f64 {
        caps.get(t).copied().unwrap_or(f64::NAN) - active as f64
    } else {
        0.0
    };
    let mut n: i64 = 0;
    while (n as f64) <= min(room, most - used as f64) {
        // Each block a new session covers must have room for it and the ones still running.
        let mut fits = true;
        let mut k = 1usize;
        while (k as f64) < span && fits {
            let still: i64 = running.get(k..).map_or(0, |r| r.iter().sum::<i64>()) + n;
            fits = caps.get(t + k).is_some_and(|c| still as f64 <= *c);
            k += 1;
        }
        if !fits {
            break;
        }
        let mut next: Vec<i64> = running.get(1..).map_or_else(Vec::new, <[i64]>::to_vec);
        next.push(n);
        best = max(
            best,
            n as f64 + sessions_go(span, caps, starts, most, t + 1, &next, used + n, memo),
        );
        n += 1;
    }
    memo.insert(key, best);
    best
}

// ── Exact search over a set of cells ───────────────────────────────────────

/// What `solve` is asked (`weekSearch.js` solve's options).
#[derive(Debug, Clone, Copy)]
struct Ask {
    guard: bool,
    budget: i64,
    apply: bool,
    minimums: bool,
    spans_first: bool,
    split: bool,
}

impl Ask {
    fn new(guard: bool, budget: i64) -> Self {
        Self {
            guard,
            budget,
            apply: true,
            minimums: false,
            spans_first: true,
            split: false,
        }
    }
}

/// An option for a cell: an activity starting there (with whether it bends a weekly max), or
/// nothing (`ban`: this multi-block activity doesn't start here).
#[derive(Debug, Clone, Copy)]
struct Opt {
    act: Option<Act>,
    bend: i64,
    ban: Option<Act>,
}

#[derive(Debug, Clone)]
struct Best {
    filled: i64,
    bends: i64,
    changes: i64,
    rank: Vec<f64>,
    short: Option<Shortfall>,
    cost: Option<Cost>,
    placed: Vec<(Act, Slot)>,
}

/// A frame of the search: the cell branched on, its options (nothing last), the one it holds, the
/// cells it forced Open.
#[derive(Debug, Default)]
struct Frame {
    forced: Vec<usize>,
    forced_changed: i64,
    at: i64,
    opts: Vec<Opt>,
    s: Option<usize>,
    holding: bool,
    cells: Vec<Cell>,
    changed: i64,
}

struct Look {
    forced: Vec<usize>,
    ub: f64,
    pick: Option<usize>,
    span: Option<Opt>,
    opts: Vec<Opt>,
}

/// One block's or group's cells and the activities that could cover them.
struct Tally<K> {
    key: K,
    cells: i64,
    acts: Vec<Act>,
}

fn tally<'a, K: PartialEq>(list: &'a mut [Tally<K>], key: &K) -> Option<&'a mut Tally<K>> {
    list.iter_mut().find(|t| t.key == *key)
}

/// The search of one set of cells of day d (`solve`).
struct Solver {
    d: Day,
    ask: Ask,
    board: Rc<Board>,
    vars: Vec<Slot>,
    is_var: IdSet<Cell>,
    /// What each cell searched held before.
    was: Ledger<Cell, Option<Act>>,
    filled_before: i64,
    groups_in: Vec<Group>,
    short_before: Shortfall,
    emptied: IdSet<Cell>,
    no_start: IdSet<Cell>,
    /// The activities that may not start in a cell, each by what its id names.
    banned: Ledger<Cell, Vec<Act>>,
    work: i64,
    best: Option<Best>,
    exhausted: bool,
    filled: i64,
    bends: i64,
    changes: i64,
    group_turn: Table<Group, i64>,
    period_turn: Table<Period, i64>,
    longest: usize,
    known: Ledger<Cell, (Vec<i64>, Vec<Opt>)>,
}

/// A cell a search changed: what it held and what it holds now.
type Change = (Cell, Option<Act>, Option<Act>);

/// What a search found: whether it improved the cells, whether it searched to the end, each cell
/// it changed, and who a fuller day would leave short.
struct Solved {
    improved: bool,
    exhausted: bool,
    moves: Vec<Change>,
    cost: Option<Cost>,
}

fn now_in(st: &WeekState, k: Cell) -> Option<Act> {
    st.assigned.get(k).copied()
}

impl Solver {
    fn slot(&self, i: usize) -> Option<&Slot> {
        self.vars.get(i)
    }

    /// The period s starts at on the day searched. Always its own, but for a camp whose ids hold a
    /// "|": there a cell's key can name another day's slot, and JavaScript takes its block here.
    fn start(&self, s: &Slot) -> Period {
        self.board.period_on(self.d, s.period).unwrap_or(s.period)
    }

    fn need(&self) -> i64 {
        if self.ask.minimums {
            return self.filled_before;
        }
        self.best
            .as_ref()
            .map_or(self.filled_before + 1, |b| b.filled)
    }

    /// Among equally full days a filling search also weighs minimums, which can still get better
    /// further down a branch, so only the bare question (no guard) prunes on bends and changes.
    #[allow(clippy::cast_precision_loss)]
    fn pruned(&self, ub: f64) -> bool {
        ub < self.need() as f64
            || (!self.ask.minimums
                && !self.ask.guard
                && self.best.as_ref().is_some_and(|b| {
                    ub == b.filled as f64
                        && !lex_less(
                            &[self.bends as f64, self.changes as f64],
                            &[b.bends as f64, b.changes as f64],
                        )
                }))
    }

    fn turn_group(&mut self, g: Group) {
        if let Some(turn) = self.group_turn.get_mut(g) {
            *turn += 1;
        }
    }

    fn stamp(&self, s: &Slot) -> Vec<i64> {
        let day = self.board.periods_of(self.d);
        let from = self.board.index_of(self.start(s)).unwrap_or(day.len());
        let ahead = day.iter().skip(from).take(self.longest);
        std::iter::once(*self.group_turn.get(s.group))
            .chain(ahead.map(|&p| *self.period_turn.get(p)))
            .collect()
    }

    fn moved(&mut self, a: Act, s: &Slot) {
        self.turn_group(s.group);
        for p in self.board.covers(a, self.start(s)) {
            if let Some(turn) = self.period_turn.get_mut(p) {
                *turn += 1;
            }
        }
    }

    fn options_at(&mut self, st: &mut WeekState, i: usize) -> Vec<Opt> {
        let Some(s) = self.slot(i).copied() else {
            return Vec::new();
        };
        let now = self.stamp(&s);
        if let Some((seen, opts)) = self.known.get(s.cell)
            && *seen == now
        {
            return opts.clone();
        }
        let opts = self.work_out_options(st, &s);
        self.known.set(s.cell, (now, opts.clone()));
        opts
    }

    /// The activities that may start in cell s now, every cell they cover being one searched and
    /// still undecided.
    fn work_out_options(&self, st: &mut WeekState, s: &Slot) -> Vec<Opt> {
        let mut opts = Vec::new();
        if self.no_start.has(s.cell) {
            return opts;
        }
        let out = self.banned.list(s.cell);
        for &a in self.board.eligible(s.group) {
            if out.contains(&self.board.named_act(a)) {
                continue;
            }
            let Some(bends) = allowed(st, a, s.group, self.start(s)) else {
                continue;
            };
            let mut own = self.board.covers(a, self.start(s));
            if own.any(|p| {
                let c = self.board.cell(s.group, p);
                !self.is_var.has(c) || self.emptied.has(c)
            }) {
                continue;
            }
            opts.push(Opt {
                act: Some(a),
                bend: i64::from(bends),
                ban: None,
            });
        }
        opts
    }

    fn seat_left(&self, st: &WeekState, a: Act, p: Period) -> f64 {
        let Some(at_once) = self.board.act(a).at_once else {
            return f64::INFINITY;
        };
        let then = self.board.act_time(a, p);
        #[allow(clippy::cast_precision_loss)]
        let users = st.activity_users.list(then).len() as f64;
        at_once - users - self.board.others_doing(then)
    }

    fn fit_left(&self, st: &WeekState, l: Place, p: Period) -> f64 {
        let then = self.board.place_time(l, p);
        #[allow(clippy::cast_precision_loss)]
        let there = st.place_usage.list(then).len() as f64;
        self.board.fit(l).unwrap_or(f64::NAN) - there - self.board.others_there(then)
    }

    fn shared_place(&self, a: Act) -> Option<Place> {
        self.board.shared_place(a).map(|(l, _)| l)
    }

    /// Seats left in a period for these activities: groups at once, then the places they share.
    fn seats_at(&self, st: &WeekState, p: Period, acts: &[Act]) -> f64 {
        let mut seats = 0.0;
        let mut by_place: Vec<(Place, f64)> = Vec::new();
        for &a in acts {
            let left = self.seat_left(st, a, p);
            match self.shared_place(a) {
                Some(l) => match by_place.iter_mut().find(|(x, _)| *x == l) {
                    Some((_, want)) => *want += left,
                    None => by_place.push((l, left)),
                },
                None => seats += left,
            }
        }
        for (l, want) in by_place {
            seats += min(want, self.fit_left(st, l, p));
        }
        seats
    }

    /// The most more cells the day can fill, by a flow from groups to activities to places.
    /// Never less than the truth.
    fn by_flow(
        &self,
        st: &WeekState,
        by_period: &[Tally<Period>],
        by_group: &[Tally<Group>],
        starts_of: &[(Act, Vec<usize>)],
    ) -> f64 {
        let board = &self.board;
        let mut nodes = Nodes::new(board);
        let mut edges = Vec::new();
        let mut groups_with: Vec<(Act, f64)> = Vec::new();
        for x in by_group {
            let g = nodes.group(x.key);
            #[allow(clippy::cast_precision_loss)]
            edges.push((0, g, x.cells as f64));
            for &a in &x.acts {
                let to = nodes.act(a);
                edges.push((g, to, board.act(a).span));
                match groups_with.iter_mut().find(|(i, _)| *i == a) {
                    Some((_, n)) => *n += 1.0,
                    None => groups_with.push((a, 1.0)),
                }
            }
        }
        let mut places: Vec<Place> = Vec::new();
        for &(a, groups) in &groups_with {
            let caps: Vec<f64> = board
                .periods_of(self.d)
                .iter()
                .map(|&p| match by_period.iter().find(|t| t.key == p) {
                    #[allow(clippy::cast_precision_loss)]
                    Some(there) if there.acts.contains(&a) => {
                        max(0.0, min(self.seat_left(st, a, p), there.cells as f64))
                    }
                    _ => 0.0,
                })
                .collect();
            let starts = starts_of
                .iter()
                .find(|(i, _)| *i == a)
                .map_or(&[][..], |(_, s)| s.as_slice());
            let span = board.act(a).span;
            let cells = span * sessions_most(span, &caps, starts, groups);
            let from = nodes.act(a);
            let shared = self.shared_place(a);
            let out = shared.map_or(1, |l| nodes.place(l));
            edges.push((from, out, cells));
            if let Some(l) = shared
                && !places.contains(&l)
            {
                places.push(l);
            }
        }
        for &l in &places {
            let mut room = 0.0;
            for x in by_period {
                if x.acts.iter().any(|&a| self.shared_place(a) == Some(l)) {
                    #[allow(clippy::cast_precision_loss)]
                    let cells = x.cells as f64;
                    room += min(max(0.0, self.fit_left(st, l, x.key)), cells);
                }
            }
            let from = nodes.place(l);
            edges.push((from, 1, room));
        }
        max_flow(nodes.count(), &edges)
    }

    /// Whether the option starts a multi-block activity.
    fn spans(&self, o: &Opt) -> bool {
        o.act.is_some_and(|a| self.board.length(a) > 1)
    }

    /// Looks at every undecided cell: its options, which cells can still be reached, the most more
    /// cells could be filled, and the cell to branch on. Cells nothing can reach are decided Open.
    fn look(&mut self, st: &mut WeekState) -> Look {
        let board = Rc::clone(&self.board);
        let open: Vec<usize> = (0..self.vars.len())
            .filter(|&i| {
                self.slot(i)
                    .is_some_and(|s| !st.assigned.has(s.cell) && !self.emptied.has(s.cell))
            })
            .collect();
        self.work += 1;
        #[allow(clippy::cast_possible_wrap)]
        let looked = open.len() as i64;
        st.search.looks_left -= looked;
        let mut opts_of: HashMap<usize, Vec<Opt>> = HashMap::new();
        let mut reach: IdSet<Cell> = IdSet::default();
        for &i in &open {
            let opts = self.options_at(st, i);
            if let Some(s) = self.slot(i) {
                for a in opts.iter().filter_map(|o| o.act) {
                    let covered = board.covers(a, self.start(s));
                    reach.extend(covered.map(|p| board.cell(s.group, p)));
                }
            }
            opts_of.insert(i, opts);
        }
        let reached = |i: &usize| self.slot(*i).is_some_and(|s| reach.has(s.cell));
        let forced: Vec<usize> = open.iter().copied().filter(|i| !reached(i)).collect();
        let live: Vec<usize> = open.iter().copied().filter(|i| reached(i)).collect();
        let none: Vec<Opt> = Vec::new();
        let opts = |i: usize| opts_of.get(&i).unwrap_or(&none);
        // Bounds: by group (once a day: each activity at most once) and by time block (seats).
        let mut by_group: Vec<Tally<Group>> = Vec::new();
        let mut by_period: Vec<Tally<Period>> = Vec::new();
        for &i in &live {
            let Some(s) = self.slot(i) else {
                continue;
            };
            if tally(&mut by_group, &s.group).is_none() {
                by_group.push(Tally {
                    key: s.group,
                    cells: 0,
                    acts: Vec::new(),
                });
            }
            if let Some(g) = tally(&mut by_group, &s.group) {
                g.cells += 1;
                for o in opts(i) {
                    if let Some(a) = o.act
                        && !g.acts.contains(&a)
                    {
                        g.acts.push(a);
                    }
                }
            }
            if tally(&mut by_period, &self.start(s)).is_none() {
                by_period.push(Tally {
                    key: self.start(s),
                    cells: 0,
                    acts: Vec::new(),
                });
            }
            if let Some(p) = tally(&mut by_period, &self.start(s)) {
                p.cells += 1;
            }
        }
        for &i in &live {
            let Some(s) = self.slot(i) else {
                continue;
            };
            for o in opts(i) {
                let Some(a) = o.act else {
                    continue;
                };
                for q in board.covers(a, self.start(s)) {
                    if let Some(p) = tally(&mut by_period, &q)
                        && !p.acts.contains(&a)
                    {
                        p.acts.push(a);
                    }
                }
            }
        }
        let mut group_most = 0.0;
        for x in &by_group {
            let span = x.acts.iter().fold(0.0, |n, &a| n + board.act(a).span);
            #[allow(clippy::cast_precision_loss)]
            let cells = x.cells as f64;
            group_most += min(cells, span);
        }
        let mut period_most = 0.0;
        for x in &by_period {
            #[allow(clippy::cast_precision_loss)]
            let cells = x.cells as f64;
            period_most += min(cells, self.seats_at(st, x.key, &x.acts));
        }
        let mut ub = min(group_most, period_most);
        // The per-activity bound costs more: worked out only when the others leave it open.
        #[allow(clippy::cast_precision_loss)]
        if !self.pruned(self.filled as f64 + ub) {
            let mut starts_of: Vec<(Act, Vec<usize>)> = Vec::new();
            for &i in &live {
                let Some(s) = self.slot(i) else {
                    continue;
                };
                let Some(idx) = board.index_of(self.start(s)) else {
                    continue;
                };
                for o in opts(i) {
                    let Some(a) = o.act else {
                        continue;
                    };
                    match starts_of.iter_mut().find(|(x, _)| *x == a) {
                        Some((_, list)) => {
                            if !list.contains(&idx) {
                                list.push(idx);
                            }
                        }
                        None => starts_of.push((a, vec![idx])),
                    }
                }
            }
            ub = min(ub, self.by_flow(st, &by_period, &by_group, &starts_of));
        }
        // Multi-block activities first, one start at a time; then the cell with fewest options.
        let ask = self.ask;
        #[allow(clippy::cast_precision_loss)]
        let rank = |i: usize| -> [f64; 2] {
            let o = opts(i);
            [
                if ask.spans_first && o.iter().any(|x| self.spans(x)) {
                    0.0
                } else {
                    1.0
                },
                o.len() as f64,
            ]
        };
        let mut pick: Option<usize> = None;
        for &i in &live {
            if !opts(i).is_empty() && pick.is_none_or(|p| lex_less(&rank(i), &rank(p))) {
                pick = Some(i);
            }
        }
        let span = pick
            .filter(|_| ask.spans_first && ask.split)
            .and_then(|p| opts(p).iter().find(|o| self.spans(o)).copied());
        let pick_opts = pick.map(|p| opts(p).clone()).unwrap_or_default();
        Look {
            forced,
            ub,
            pick,
            span,
            opts: pick_opts,
        }
    }

    /// Of equally full days: fewer groups short, fewer sessions short, fewer weekly-max bends, then
    /// fewest cells changed (missed sessions matter most, Greg).
    #[allow(clippy::cast_precision_loss)]
    fn rank_now(&self, st: &WeekState) -> Vec<f64> {
        if self.ask.guard {
            let [pairs, sessions] = short_of(st, &self.groups_in).counts();
            vec![pairs, sessions, self.bends as f64, self.changes as f64]
        } else {
            vec![self.bends as f64, self.changes as f64]
        }
    }

    fn placed(&self, st: &WeekState) -> Vec<(Act, Slot)> {
        self.vars
            .iter()
            .filter_map(|s| {
                if st.span_tails.has(s.cell) {
                    return None;
                }
                now_in(st, s.cell).map(|a| (a, *s))
            })
            .collect()
    }

    #[allow(clippy::cast_precision_loss)]
    fn leaf(&mut self, st: &WeekState) {
        if self.ask.minimums {
            let short = (self.filled >= self.need()).then(|| short_of(st, &self.groups_in));
            if let Some(short) = short
                && !worse_short(&short, &self.short_before)
                && !lost_minimum(&short, &self.short_before)
                && lex_less(&short.counts(), &self.short_before.counts())
                && self.best.as_ref().is_none_or(|b| {
                    let bc = b.short.as_ref().map_or([f64::NAN; 2], Shortfall::counts);
                    let [pairs, sessions] = short.counts();
                    lex_less(
                        &[pairs, sessions, self.bends as f64, self.changes as f64],
                        &[bc[0], bc[1], b.bends as f64, b.changes as f64],
                    )
                })
            {
                self.best = Some(Best {
                    filled: self.filled,
                    bends: self.bends,
                    changes: self.changes,
                    rank: Vec::new(),
                    short: Some(short),
                    cost: None,
                    placed: self.placed(st),
                });
            }
            return;
        }
        if self.filled >= self.need()
            && (!self.ask.guard || !worse_short(&short_of(st, &self.groups_in), &self.short_before))
            && self.best.as_ref().is_none_or(|b| {
                self.filled > b.filled
                    || (self.filled == b.filled && lex_less(&self.rank_now(st), &b.rank))
            })
        {
            let cost = if self.ask.guard {
                None
            } else {
                cost_of(
                    &self.board,
                    &short_of(st, &self.groups_in),
                    &self.short_before,
                )
            };
            self.best = Some(Best {
                filled: self.filled,
                bends: self.bends,
                changes: self.changes,
                rank: self.rank_now(st),
                short: None,
                cost,
                placed: self.placed(st),
            });
        }
    }

    /// Whether a cell searched held this before (None: nothing).
    fn was(&self, k: Cell, what: Option<Act>) -> bool {
        self.was.get(k) == Some(&what)
    }

    /// Decides cells forced Open; returns how many held something before.
    fn decide_open(&mut self, cells: &[usize]) -> i64 {
        let mut changed = 0;
        for &i in cells {
            let Some(s) = self.slot(i).copied() else {
                continue;
            };
            self.turn_group(s.group);
            changed += i64::from(!self.was(s.cell, None));
            self.emptied.insert(s.cell);
        }
        self.changes += changed;
        changed
    }

    fn undo_open(&mut self, cells: &[usize], changed: i64) {
        for &i in cells {
            let Some(s) = self.slot(i).copied() else {
                continue;
            };
            self.emptied.remove(s.cell);
            self.turn_group(s.group);
        }
        self.changes -= changed;
    }

    #[allow(clippy::cast_precision_loss)]
    fn enter(&mut self, st: &mut WeekState) -> Frame {
        let v = self.look(st);
        let changed = self.decide_open(&v.forced);
        let mut f = Frame {
            forced: v.forced,
            forced_changed: changed,
            at: -1,
            ..Frame::default()
        };
        if self.pruned(self.filled as f64 + v.ub) {
            return f;
        }
        let Some(pick) = v.pick else {
            self.leaf(st);
            return f;
        };
        let Some(s) = self.slot(pick).copied() else {
            return f;
        };
        let before = self.was.get(s.cell).copied().flatten();
        f.s = Some(pick);
        if let Some(span) = v.span {
            // It starts here, or it doesn't (and the cell stays open to everything else).
            let ban = span.act;
            f.opts = vec![
                span,
                Opt {
                    act: None,
                    bend: 0,
                    ban,
                },
            ];
            return f;
        }
        let mut opts = v.opts;
        let board = Rc::clone(&self.board);
        opts.sort_by(|x, y| {
            let (Some(xa), Some(ya)) = (x.act, y.act) else {
                return std::cmp::Ordering::Equal;
            };
            let first = |a: Act| {
                if before == Some(board.named_act(a)) {
                    0.0
                } else {
                    1.0
                }
            };
            let rank = |a: Act| f64::from(priority_rank(board.act(a).priority));
            let had = |a: Act| f64::from(st.count(s.group, a));
            let tie = |a: Act| tie_of(st, &s, a).unwrap_or(f64::NAN);
            #[allow(clippy::cast_precision_loss)]
            compare_by(&[
                first(xa) - first(ya),
                (x.bend - y.bend) as f64,
                rank(xa) - rank(ya),
                had(xa) - had(ya),
                tie(xa) - tie(ya),
            ])
        });
        opts.push(Opt {
            act: None,
            bend: 0,
            ban: None,
        });
        f.opts = opts;
        f
    }

    fn opt_of(f: &Frame) -> Option<Opt> {
        usize::try_from(f.at)
            .ok()
            .and_then(|i| f.opts.get(i))
            .copied()
    }

    fn put(&mut self, st: &mut WeekState, f: &mut Frame) {
        let (Some(s), Some(o)) = (f.s.and_then(|i| self.slot(i)).copied(), Self::opt_of(f)) else {
            return;
        };
        f.cells = Vec::new();
        f.changed = 0;
        if let Some(a) = o.act {
            st.place(a, s.group, self.start(&s));
            self.moved(a, &s);
            let covered = self.board.covers(a, self.start(&s));
            f.cells = covered.map(|p| self.board.cell(s.group, p)).collect();
            let now = Some(self.board.named_act(a));
            for &c in &f.cells {
                f.changed += i64::from(!self.was(c, now));
            }
        } else if let Some(ban) = o.ban {
            let ban = self.board.named_act(ban);
            if !self.banned.list(s.cell).contains(&ban) {
                self.banned.push(s.cell, ban);
            }
            self.turn_group(s.group);
        } else {
            // Nothing starts here; whether it ends Open is decided once nothing can reach it.
            self.no_start.insert(s.cell);
            self.turn_group(s.group);
        }
        #[allow(clippy::cast_possible_wrap)]
        let n = f.cells.len() as i64;
        self.filled += n;
        self.bends += o.bend;
        self.changes += f.changed;
    }

    fn take(&mut self, st: &mut WeekState, f: &Frame) {
        let (Some(s), Some(o)) = (f.s.and_then(|i| self.slot(i)).copied(), Self::opt_of(f)) else {
            return;
        };
        if let Some(a) = o.act {
            st.unplace(a, s.group, self.start(&s));
            self.moved(a, &s);
        } else if let Some(ban) = o.ban {
            let ban = self.board.named_act(ban);
            if let Some(list) = self.banned.get_mut(s.cell) {
                list.retain(|x| *x != ban);
            }
            self.turn_group(s.group);
        } else {
            self.no_start.remove(s.cell);
            self.turn_group(s.group);
        }
        #[allow(clippy::cast_possible_wrap)]
        let n = f.cells.len() as i64;
        self.filled -= n;
        self.bends -= o.bend;
        self.changes -= f.changed;
    }
}

/// GEN-8.13, 8.14: re-solves `keys` (free cells of day d) exactly, everything else held still:
/// more cells filled than now, then fewer weekly-maximum bends, then fewest cells changed (each
/// cell's current activity tried first). guard: a move may not leave more groups, or sessions,
/// short of a weekly minimum (GEN-8.12). Puts the best found in (or the original back).
fn solve(st: &mut WeekState, d: Day, cells: &[Cell], ask: Ask) -> Solved {
    let board = Rc::clone(&st.board);
    // Placements that reach outside the cells searched (or a kept cell) stay where they are.
    let inside: IdSet<Cell> = cells.iter().copied().collect();
    let mut heads: Ledger<Cell, ()> = Ledger::default();
    let mut fixed: IdSet<Cell> = IdSet::default();
    for &k in cells {
        if !st.assigned.has(k) {
            continue;
        }
        let head = head_of(st, k);
        let own = cells_of_head(st, head);
        if own.iter().all(|&x| inside.has(x) && !st.kept_keys.has(x)) {
            heads.set(head, ());
        } else {
            fixed.extend(own);
        }
    }
    // By time block, then in the build's order.
    #[allow(clippy::cast_precision_loss)]
    let block_rank = |p: Period| {
        let here = board.period_on(d, p).and_then(|p| board.index_of(p));
        here.map_or(f64::NAN, |i| i as f64)
    };
    #[allow(clippy::cast_precision_loss)]
    let group_rank = |g: Group| g.at() as f64;
    let mut vars: Vec<Slot> = cells
        .iter()
        .filter(|&&k| !fixed.has(k))
        .filter_map(|&k| *st.search.free_at.get(k))
        .collect();
    vars.sort_by(|x, y| {
        compare_by(&[
            block_rank(x.period) - block_rank(y.period),
            group_rank(x.group) - group_rank(y.group),
        ])
    });
    let mut was = Ledger::default();
    let mut groups_in: Vec<Group> = Vec::new();
    for s in &vars {
        was.set(s.cell, now_in(st, s.cell));
        if !groups_in.contains(&s.group) {
            groups_in.push(s.group);
        }
    }
    let was_heads: Vec<(Act, Slot)> = heads
        .keys()
        .filter_map(|head| Some((now_in(st, head)?, (*st.search.free_at.get(head))?)))
        .collect();
    #[allow(clippy::cast_possible_wrap)]
    let filled_before = vars.iter().filter(|s| st.assigned.has(s.cell)).count() as i64;
    let short_before = short_of(st, &groups_in);
    for (a, s) in &was_heads {
        st.unplace(*a, s.group, s.period);
    }
    let mut sv = Solver {
        d,
        ask,
        is_var: vars.iter().map(|s| s.cell).collect(),
        vars,
        was,
        filled_before,
        groups_in,
        short_before,
        emptied: IdSet::default(),
        no_start: IdSet::default(),
        banned: Ledger::default(),
        work: 0,
        best: None,
        exhausted: true,
        filled: 0,
        bends: 0,
        changes: 0,
        group_turn: Table::filled(board.group_count(), 0),
        period_turn: Table::filled(board.period_count(), 0),
        longest: board.acts().map(|a| board.length(a)).max().unwrap_or(0),
        known: Ledger::default(),
        board,
    };

    let first = sv.enter(st);
    let mut stack = vec![first];
    // Once a fuller arrangement is found, a few more steps look for one that changes less.
    let mut found_at: Option<i64> = None;
    let mut paused_at = 0;
    while !stack.is_empty() {
        // The screen gets the tab back now and then, even inside one day's search.
        if sv.work - paused_at >= PAUSE_EVERY {
            paused_at = sv.work;
            st.pause();
        }
        if sv.best.is_some() && found_at.is_none() {
            found_at = Some(sv.work);
        }
        if sv.work > ask.budget
            || st.search.looks_left <= 0
            || over_run(st)
            || found_at.is_some_and(|f| sv.work > f + POLISH_WORK)
        {
            sv.exhausted = false;
            break;
        }
        let Some(mut top) = stack.pop() else {
            break;
        };
        if top.holding {
            sv.take(st, &top);
            top.holding = false;
        }
        top.at += 1;
        if usize::try_from(top.at).map_or(true, |at| at >= top.opts.len()) {
            sv.undo_open(&top.forced, top.forced_changed);
            continue;
        }
        sv.put(st, &mut top);
        top.holding = true;
        stack.push(top);
        let next = sv.enter(st);
        stack.push(next);
    }
    // Unwind whatever the search still holds.
    while let Some(top) = stack.pop() {
        if top.holding {
            sv.take(st, &top);
        }
        sv.undo_open(&top.forced, top.forced_changed);
    }
    st.search.work_left -= sv.work;

    let apply = sv.ask.apply;
    let result = match (&sv.best, apply) {
        (Some(b), true) => b.placed.clone(),
        _ => was_heads,
    };
    for (a, s) in &result {
        st.place(*a, s.group, s.period);
    }
    let mut moves = Vec::new();
    if sv.best.is_some() && apply {
        for k in sv.vars.iter().map(|s| s.cell) {
            let now = now_in(st, k);
            let was = sv.was.get(k).copied().flatten();
            if now != was {
                moves.push((k, was, now));
            }
        }
    }
    Solved {
        improved: sv.best.is_some(),
        exhausted: sv.exhausted,
        moves,
        cost: sv.best.and_then(|b| b.cost),
    }
}

// ── The search, day by day ─────────────────────────────────────────────────

/// GEN-8.15: whether day d already holds the most it can, proven without search: as many cells
/// filled as the smaller of two limits on the whole day, each group's day on its own added up, or
/// each time block on its own added up. Both read only what never moves, so each day's is worked
/// out once, its work charged to the build's.
fn day_holds_most(st: &mut WeekState, d: Day) -> bool {
    let free: Vec<Slot> = free_on(st, d).to_vec();
    #[allow(clippy::cast_precision_loss)]
    let filled = free.iter().filter(|s| st.assigned.has(s.cell)).count() as f64;
    if !st.search.day_limit.contains_key(&d) {
        let mut by_group = 0.0;
        for g in groups_on(st, d) {
            if out_of_work(st) {
                by_group = f64::INFINITY;
                break;
            }
            st.pause();
            match group_day_most(st, g, d) {
                Some(most) => by_group += most,
                None => {
                    by_group = f64::INFINITY;
                    break;
                }
            }
        }
        let mut periods: Vec<Period> = Vec::new();
        for s in &free {
            if !periods.contains(&s.period) {
                periods.push(s.period);
            }
        }
        let mut by_period = 0.0;
        for &p in &periods {
            by_period += period_most(st, p);
            st.search.work_left -= 1;
            #[allow(clippy::cast_possible_wrap)]
            let n = free.len() as i64;
            st.search.looks_left -= n;
        }
        st.search.day_limit.insert(d, min(by_group, by_period));
    }
    st.search
        .day_limit
        .get(&d)
        .is_some_and(|most| filled >= *most)
}

/// A cell nothing can go in on its own: kept time overlaps it, nothing is for the group, no length
/// fits.
fn plainly_open(st: &WeekState, s: &Slot) -> bool {
    overlaps_kept(st, s.group, s.period)
        || st.board.eligible(s.group).is_empty()
        || !fits_alone(st, s)
}

/// Whether any activity set up for the group fits this cell's gap at its full length, alone.
fn fits_alone(st: &WeekState, s: &Slot) -> bool {
    let board = &st.board;
    board.eligible(s.group).iter().any(|&a| {
        board.fits_day(a, s.period)
            && board.covers(a, s.period).enumerate().all(|(i, p)| {
                let mut before = board.covers(a, s.period).take(i);
                st.search.free_at.get(board.cell(s.group, p)).is_some()
                    && !before.any(|q| board.peers(q).contains(&p))
            })
    })
}

/// GEN-8.14: each cell a rearrangement changed, why ("fill", or "minimum" for GEN-8.18), and the
/// cells it filled (Open before, filled now).
fn record(st: &mut WeekState, moves: &[Change], why: &'static str) {
    let filled = moves.iter().filter(|(_, from, _)| from.is_none());
    let to_fill: Vec<Cell> = filled.map(|(k, _, _)| *k).collect();
    for &(cell, from, to) in moves {
        st.search.moves.push(SearchMove {
            cell,
            from,
            to,
            why,
            to_fill: to_fill.clone(),
        });
    }
}

/// GEN-8.10 to 8.18, 8.24 to 8.32: step 8 over every day, then the minimums pass, the moves between
/// days, the search again on the days they changed, and the last resort.
pub fn search_week(st: &mut WeekState) {
    start_search(st);
    let board = Rc::clone(&st.board);
    let days = board.week_days().count();
    for d in board.week_days() {
        // Each day is its part of the search's bar; what follows is at its end.
        st.part(board.day_number(d), days);
        fill_day(st, d);
    }
    st.part(1, 1);
    raise_minimums(st);
    // Then moves between days, for minimums a day on its own can't meet (week_across).
    let changed = move_across_days(st, false);
    // A move since may have lifted the minimum that kept a day from filling, and a day the moves
    // changed may now fit more in its Open cells (GEN-8.26): such days again.
    for d in board.week_days() {
        if st.search.day_why.get(&d) == Some(&MIN_COST) || changed.has(d) {
            st.search.day_why.remove(&d);
            fill_day(st, d);
        }
    }
    // The last resort, minimums first (Greg, 2026-10-26; GEN-8.29 to 8.32): only now, with every
    // way that keeps each cell filled tried. Each day it changed is searched again.
    let traded = move_across_days(st, true);
    for d in board.week_days() {
        if traded.has(d) {
            st.search.day_why.remove(&d);
            fill_day(st, d);
        }
    }
    st.looks_used = u64::try_from(LOOK_LIMIT - st.search.looks_left).unwrap_or(0);
}

/// [`record`], then the screen is told one of the changes (`recordAndTell`): a group moved from
/// one activity to another if there is one, else a cell filled.
fn record_and_tell(st: &mut WeekState, d: Day, moves: &[Change], why: &'static str) {
    record(st, moves, why);
    if !st.watched() {
        return;
    }
    let m = moves
        .iter()
        .find(|(_, from, to)| from.is_some() && to.is_some())
        .or_else(|| moves.iter().find(|(_, _, to)| to.is_some()));
    if let Some(&(k, from, to)) = m {
        st.tell(|b| {
            let cut = b.cut(k);
            let (code, activity, to_activity) = match from {
                None => ("place", b.text_of(to), Value::Null),
                Some(_) => ("move", b.text_of(from), b.text_of(to)),
            };
            let group = Value::from(b.group_text(cut.group));
            let block = Value::from(b.block(cut.period));
            Now {
                activity,
                to_activity,
                ..Now::in_day(code, b.day_number(d), group, block)
            }
        });
        st.pause();
    }
}

/// Step 8 for one day: fills what it can, then says what it found.
fn fill_day(st: &mut WeekState, d: Day) {
    // Each pass fills at least one more cell or ends the day, so the free cells bound the passes.
    let passes = free_on(st, d).len();
    for _ in 0..=passes {
        st.tell(|b| Now::in_day("searchDay", b.day_number(d), Value::Null, Value::Null));
        // A cell busy only because of a placement the search may move is still one to fill.
        let unproven: Vec<Slot> = free_on(st, d)
            .iter()
            .filter(|s| !st.assigned.has(s.cell) && !plainly_open(st, s))
            .copied()
            .collect();
        if unproven.is_empty() {
            // Every other cell is filled, and these can never be: the day holds its most.
            st.search.day_why.insert(d, SEARCHED);
            return;
        }
        if day_holds_most(st, d) {
            st.search.day_why.insert(d, SEARCHED);
            return;
        }
        let mut grew = false;
        for u in &unproven {
            if out_of_work(st) {
                break;
            }
            st.tell(|b| Now::at_cell(b, "search", 8, u, Value::Null, Value::Null));
            st.pause();
            let region = region_around(st, u);
            let mut ask = Ask::new(true, REGION_WORK.min(st.search.work_left));
            ask.spans_first = false;
            let r = solve(st, d, &region, ask);
            if r.improved {
                record_and_tell(st, d, &r.moves, "fill");
                grew = true;
                break;
            }
        }
        if grew {
            continue;
        }
        if out_of_work(st) {
            st.search.day_why.insert(d, BUDGET);
            return;
        }
        st.tell(|b| Now::in_day("searchDay", b.day_number(d), Value::Null, Value::Null));
        st.pause();
        let all: Vec<Cell> = free_on(st, d).iter().map(|s| s.cell).collect();
        // The order that finds the fills leaving fewest short first; when it can't settle the
        // day, the order that proves days soonest; then fewest options first throughout.
        let mut r = solve(
            st,
            d,
            &all,
            Ask::new(true, FIND_WORK.min(st.search.work_left)),
        );
        if !r.improved && !r.exhausted && !out_of_work(st) {
            let mut ask = Ask::new(true, DAY_WORK.min(st.search.work_left));
            ask.split = true;
            r = solve(st, d, &all, ask);
        }
        if !r.improved && !r.exhausted && !out_of_work(st) {
            let mut ask = Ask::new(true, DAY_WORK.min(st.search.work_left));
            ask.spans_first = false;
            r = solve(st, d, &all, ask);
        }
        if r.improved {
            record_and_tell(st, d, &r.moves, "fill");
            continue;
        }
        // Searched to the end keeping every minimum: a proof only once the same search, minimums
        // aside, ends too. A fuller day that leaves a minimum short: MIN_COST. Not known: BUDGET.
        let mut why = BUDGET;
        if r.exhausted && !out_of_work(st) {
            let mut ask = Ask::new(false, DAY_WORK.min(st.search.work_left));
            ask.apply = false;
            ask.split = true;
            let relaxed = solve(st, d, &all, ask);
            if relaxed.improved {
                why = MIN_COST;
                st.search.day_cost.insert(d, relaxed.cost);
            } else if relaxed.exhausted {
                why = SEARCHED;
            }
        }
        st.search.day_why.insert(d, why);
        return;
    }
}

/// GEN-8.18: a day the search can rearrange to fill as many cells while leaving fewer groups
/// short of a weekly minimum (or fewer sessions short) is rearranged so; each day at most once per
/// short session, on its own small budget.
fn raise_minimums(st: &mut WeekState) {
    let board = Rc::clone(&st.board);
    for d in board.week_days() {
        let groups = groups_on(st, d);
        let all: Vec<Cell> = free_on(st, d).iter().map(|s| s.cell).collect();
        let mut pass = 0.0;
        while pass <= short_of(st, &groups).sessions {
            let left = short_of(st, &groups).sessions;
            if out_of_work(st) || left == 0.0 || left.is_nan() {
                break;
            }
            st.tell(|b| Now::in_day("needed", b.day_number(d), Value::Null, Value::Null));
            st.pause();
            let mut ask = Ask::new(true, MINIMUM_WORK.min(st.search.work_left));
            ask.minimums = true;
            let r = solve(st, d, &all, ask);
            if !r.improved {
                break;
            }
            record_and_tell(st, d, &r.moves, "minimum");
            pass += 1.0;
        }
    }
}

/// The cells searched first for an Open cell: its group's day, and its time block for every group.
fn region_around(st: &WeekState, u: &Slot) -> Vec<Cell> {
    let peers = st.board.peers(u.period);
    free_on(st, u.day)
        .iter()
        .filter(|s| s.group == u.group || s.period == u.period || peers.contains(&s.period))
        .map(|s| s.cell)
        .collect()
}

/// GEN-8.31: whether a trade still holds as the week ends: the group that gained has at least as
/// many of the activity as once it gained it, and no more than its minimum.
fn trade_holds(st: &WeekState, t: &Trade) -> bool {
    let n = f64::from(st.count(t.group, t.act));
    // By the activity's own id, as `actById` (a Map: the last activity with that id) holds it.
    let most = st.board.act(st.board.same_id(t.act)).min;
    n >= t.count && n <= most
}

/// GEN-9.6, 3.15, 7.5, 8.15 to 8.17, 8.31: why each cell still Open is Open, in the order a
/// director would look: a trade that still holds, busy at an overlapping time, nothing set up for
/// the group, nothing runs then, no length fits, then what the search proved or that it ran out.
pub fn explain_open(st: &mut WeekState) {
    let board = Rc::clone(&st.board);
    let mut cells = Vec::new();
    let free = st.free_slots.clone();
    for s in &free {
        let cell = s.cell;
        if st.assigned.has(cell) {
            continue;
        }
        let trade = [st.search.trade_open.get(cell), st.repairs.trade.get(cell)]
            .into_iter()
            .flatten()
            .find(|t| trade_holds(st, t));
        if let Some(t) = trade {
            cells.push(OpenCell {
                cell,
                why: TRADE,
                cost: Some(Cost {
                    group_id: board.group_id(t.group).clone(),
                    activity_id: board.act(t.act).id.clone(),
                }),
            });
            continue;
        }
        let proven = st.search.day_why.get(&s.day).copied().unwrap_or(BUDGET);
        let busy = busy_at(st, s.group, s.period);
        let own = board.eligible(s.group);
        let why = if overlaps_kept(st, s.group, s.period) || (busy && proven == SEARCHED) {
            OVERLAP
        } else if own.is_empty() {
            NONE_FOR
        } else if !own.iter().any(|&a| runs_here(st, a, s.period)) {
            OFF_TIME
        } else if !fits_alone(st, s) {
            LENGTH
        } else if busy || proven != SEARCHED {
            proven
        } else {
            // Proven by searching the day, and nothing allowed fits it as the week stands.
            let mut own = own.iter();
            let fits = own.any(|&a| allowed(st, a, s.group, s.period).is_some());
            if fits { SEARCHED } else { FULL }
        };
        let cost = if why == MIN_COST {
            st.search.day_cost.get(&s.day).cloned().flatten()
        } else {
            None
        };
        cells.push(OpenCell { cell, why, cost });
    }
    st.search.open_cells = cells;
}

/// The search's part of the step case (`steps.js` ledgerState, step "8.10-8.18").
pub fn state(st: &WeekState) -> (Value, Value) {
    let board = &st.board;
    let cost = |c: &Option<Cost>| match c {
        // A missing activity is left out, as JS leaves out `undefined`.
        Some(c) if c.activity_id.is_null() => json!({ "groupId": c.group_id }),
        Some(c) => json!({ "groupId": c.group_id, "activityId": c.activity_id }),
        None => Value::Null,
    };
    let open: Vec<Value> = st
        .search
        .open_cells
        .iter()
        .map(|c| json!({ "key": board.cell_text(c.cell), "why": c.why, "cost": cost(&c.cost) }))
        .collect();
    let moves: Vec<Value> = st
        .search
        .moves
        .iter()
        .map(|m| {
            let cut = board.cut(m.cell);
            let to_fill: Vec<String> = m.to_fill.iter().map(|&k| board.cell_text(k)).collect();
            json!({ "groupId": board.group_text(cut.group),
                    "dayIndex": board.day_number(board.day_of(cut.period)),
                    "blockId": board.block(cut.period), "from": board.text_of(m.from),
                    "to": board.text_of(m.to), "why": m.why, "toFill": to_fill })
        })
        .collect();
    (Value::Array(open), Value::Array(moves))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use crate::week_fixed::read_grid;
    use crate::week_options::draw_tie_keys;
    use serde_json::json;

    /// A one-day camp: these blocks (`[id, start, end]`), one group, these activities, its row.
    fn camp(blocks: &[(&str, &str, &str)], activities: &Value, row: &str, locks: &Value) -> Value {
        let blocks: Vec<Value> = blocks
            .iter()
            .map(|(id, s, e)| json!({ "id": id, "startTime": s, "endTime": e }))
            .collect();
        json!({
            "programId": "p", "weekId": "w",
            "groups": [{ "id": "g1", "name": "Bunk 1" }],
            "activities": activities,
            "locks": locks,
            "days": [{ "dateValue": "2026-07-06", "blocks": blocks, "groups": [{ "id": "g1" }],
                       "items": [{ "kind": "A", "id": "swim", "name": "Swim" }], "rows": [row] }]
        })
    }

    /// The build up to the search, nothing placed: what's fixed, and the tie keys.
    fn ready(camp: &Value) -> WeekState {
        let mut st = WeekState::new(&read_setup(camp).unwrap());
        read_grid(&mut st);
        draw_tie_keys(&mut st);
        st
    }

    fn two_blocks() -> Vec<(&'static str, &'static str, &'static str)> {
        vec![("b0", "09:00", "10:00"), ("b1", "10:00", "11:00")]
    }

    fn swim() -> Value {
        json!([{ "id": "swim", "name": "Swim" }])
    }

    /// GEN-8.17, GEN-8.8: with the run's work spent, the search checks nothing more: the day says
    /// "couldn't finish" (never a proof), no rule is checked, and the only cells looked at are the
    /// time-block limit's (the group-day limit, which costs search steps, is skipped).
    #[test]
    fn gen_8_17_out_of_work_says_so_and_checks_nothing() {
        let mut st = ready(&camp(&two_blocks(), &swim(), ",", &json!([])));
        st.run_work_left = Some(st.rule_checks);
        let checks = st.rule_checks;
        search_week(&mut st);
        assert_eq!(st.search.day_why.get(&Day::new(0)), Some(&BUDGET));
        assert_eq!(st.rule_checks, checks);
        // Two time blocks, each looking at the day's two free cells.
        assert_eq!(st.looks_used, 4);
        explain_open(&mut st);
        let why: Vec<&str> = st.search.open_cells.iter().map(|c| c.why).collect();
        assert_eq!(why, [BUDGET, BUDGET]);
    }

    /// GEN-9.6, 7.5: a cell kept time overlaps says so first, even on a day the search couldn't
    /// finish (busy at a time something could move is said only on a proven day).
    #[test]
    fn gen_9_6_kept_overlap_is_said_on_an_unproven_day() {
        let blocks = [
            ("b0", "09:00", "10:00"),
            ("b1", "09:30", "10:30"),
            ("b2", "11:00", "12:00"),
        ];
        let locks = json!([{ "date": "2026-07-06", "groupId": "g1", "blockId": "b0" }]);
        let mut st = ready(&camp(&blocks, &swim(), "1,,", &locks));
        st.run_work_left = Some(st.rule_checks);
        search_week(&mut st);
        explain_open(&mut st);
        let open = st.search.open_cells.iter();
        let got: Vec<(Cell, &str)> = open.map(|c| (c.cell, c.why)).collect();
        let [b1, b2] = ["b1", "b2"].map(|b| st.cell_id("g1", 0, b));
        assert_eq!(got, [(b1, OVERLAP), (b2, BUDGET)]);
    }

    /// GEN-8.8, 8.17: one search stops when the cells it may look at run out, and when the run's
    /// work does, saying it didn't finish; with room it fills the cell.
    #[test]
    fn gen_8_17_a_search_stops_at_the_look_limit_and_the_run_ceiling() {
        let fresh = || {
            let mut st = ready(&camp(&two_blocks(), &swim(), ",", &json!([])));
            start_search(&mut st);
            st
        };
        let monday = Day::new(0);
        let all =
            |st: &WeekState| -> Vec<Cell> { free_on(st, monday).iter().map(|s| s.cell).collect() };
        let mut st = fresh();
        let keys = all(&st);
        let r = solve(&mut st, monday, &keys, Ask::new(true, 1000));
        assert!(r.improved && r.exhausted);
        let mut st = fresh();
        st.search.looks_left = 1;
        let r = solve(&mut st, monday, &keys, Ask::new(true, 1000));
        assert!(!r.improved && !r.exhausted);
        assert!(st.assigned.is_empty());
        let mut st = fresh();
        st.run_work_left = Some(st.rule_checks + 1);
        let r = solve(&mut st, monday, &keys, Ask::new(true, 1000));
        assert!(!r.improved && !r.exhausted);
        assert!(st.assigned.is_empty());
    }

    /// GEN-8.15, "Step 8 budget": a group's day too large to measure on its own within 20,000
    /// steps gives no limit (never a wrong one), and its steps are charged to the build's work.
    #[test]
    fn gen_8_15_a_group_day_too_large_to_measure_gives_no_limit() {
        // A chain of blocks each overlapping the next, and as many one-block activities: at most
        // every other block holds one, but the bound counts every block, so the search can't
        // stop early.
        let n = GROUP_DAY_N;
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

    /// GEN-8.31: a trade's activity is found by its own id, as JS's Map finds it: the number 1 is
    /// not the activity whose id is the text "1".
    #[test]
    fn gen_8_31_a_trade_finds_its_activity_by_its_own_id() {
        let acts = json!([
            { "id": "1", "name": "Text one", "length": 2 },
            { "id": 1, "name": "Number one", "timesPerWeekMin": 2 }
        ]);
        let mut st = ready(&camp(&two_blocks(), &acts, ",", &json!([])));
        let number_one = st.board.act_with_id(&json!(1)).unwrap();
        let (g1, b0) = (st.group_id("g1"), st.period_id(0, "b0"));
        st.place(number_one, g1, b0);
        let t = Trade {
            group: g1,
            act: number_one,
            count: 1.0,
        };
        assert!(trade_holds(&st, &t));
    }

    /// GEN-8.16: a cost names its group and activity; with no activity, the field is left out.
    #[test]
    fn gen_8_16_a_cost_with_no_activity_leaves_the_field_out() {
        let mut st = ready(&camp(&two_blocks(), &swim(), ",", &json!([])));
        st.search.open_cells = vec![OpenCell {
            cell: st.cell_id("g1", 0, "b0"),
            why: MIN_COST,
            cost: Some(Cost {
                group_id: json!("g1"),
                activity_id: Value::Null,
            }),
        }];
        let (open, _) = state(&st);
        assert_eq!(open[0]["cost"], json!({ "groupId": "g1" }));
    }

    const GROUP_DAY_N: usize = 10;
}
