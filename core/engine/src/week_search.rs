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

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use serde_json::{Value, json};

use crate::js::{JsMap, Ledger, compare_by, max, min, or_zero, text};
use crate::progress::Now;
use crate::setup::{Activity, off_key};
use crate::week_across::move_across_days;
use crate::week_options::{allowed, busy_at, head_of, runs_here, shortfall, tie_of};
use crate::week_repair::Trade;
use crate::week_rules::why::{
    BUDGET, FULL, LENGTH, MIN_COST, NONE_FOR, OFF_TIME, OVERLAP, SEARCHED,
};
use crate::week_rules::{lex_less, priority_rank, why::TRADE};
use crate::week_state::{Slot, WeekState, block_text, cell_key};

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
    /// The cell's group, as its key reads.
    pub group_id: String,
    /// The cell's day.
    pub day_index: usize,
    /// The cell's block, as its key reads.
    pub block_id: String,
    /// What it held (None: Open).
    pub from: Option<String>,
    /// What it holds now.
    pub to: Option<String>,
    /// Why: "fill" or "minimum".
    pub why: &'static str,
    /// The cells the change filled.
    pub to_fill: Vec<String>,
}

/// A cell still Open and why (GEN-9.6).
#[derive(Debug, Clone, PartialEq)]
pub struct OpenCell {
    /// The cell.
    pub key: String,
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
    pub day_why: HashMap<usize, &'static str>,
    /// Each day's most, without search, once worked out.
    day_limit: HashMap<usize, f64>,
    /// For a [`MIN_COST`] day: who a fuller day would leave short.
    day_cost: HashMap<usize, Option<Cost>>,
    /// Cells the last resort left Open on purpose (GEN-8.29 to 8.31).
    pub trade_open: Ledger<Trade>,
    /// Each day's free cells.
    pub free_by_day: Vec<Vec<Slot>>,
    /// Every free cell, by key.
    pub free_slot_by_key: HashMap<String, Slot>,
    /// Each group's place in the build's order.
    group_rank: JsMap<usize>,
    /// Activities each group holds in a kept cell, by `group|day`.
    kept_acts: HashMap<String, Vec<Value>>,
    /// The activities, shared so a step can read them while it changes the week.
    pub acts: Rc<Vec<Activity>>,
    /// Why each cell still Open is Open (step 9 words it).
    pub open_cells: Vec<OpenCell>,
}

/// A cell's key split as `weekState.js` splitKey: group, day index, block.
pub fn split_key(k: &str) -> (String, usize, String) {
    let mut parts = k.split('|');
    let g = parts.next().unwrap_or_default().to_owned();
    let d = parts.next().and_then(|d| d.parse().ok()).unwrap_or(0);
    let b = parts.next().unwrap_or_default().to_owned();
    (g, d, b)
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
    st.search.trade_open = Ledger::new();
    st.search.acts = Rc::new(st.acts.clone());
    // Every free cell, the ones left out for an overlapping cell included, is the search's.
    let busy: Vec<Slot> = st.busy_then.values().cloned().collect();
    for s in busy {
        let k = WeekState::key_of(&s);
        let has = st.open_slot_by_key.as_ref().is_some_and(|m| m.has(&k));
        if !has {
            st.open_slots.push(s);
            if let Some(m) = st.open_slot_by_key.as_mut() {
                m.set(k, ());
            }
            st.empty_cells += 1;
        }
    }
    st.busy_then = Ledger::new();
    let mut by_day: Vec<Vec<Slot>> = st.days().iter().map(|_| Vec::new()).collect();
    let mut by_key = HashMap::new();
    for s in &st.free_slots {
        if let Some(list) = by_day.get_mut(s.day) {
            list.push(s.clone());
        }
        by_key.insert(WeekState::key_of(s), s.clone());
    }
    st.search.free_by_day = by_day;
    st.search.free_slot_by_key = by_key;
    let mut rank = JsMap::new();
    for (i, g) in st.model.group_ids.iter().enumerate() {
        rank.set(g.clone(), i);
    }
    st.search.group_rank = rank;
    let mut kept: HashMap<String, Vec<Value>> = HashMap::new();
    for (k, (item, _)) in st.kept_cells.iter() {
        if text(item.get("kind")) == "A" {
            let (g, d, _) = split_key(k);
            let id = item.get("id").cloned().unwrap_or(Value::Null);
            let list = kept.entry(format!("{g}|{d}")).or_default();
            if !list.contains(&id) {
                list.push(id);
            }
        }
    }
    st.search.kept_acts = kept;
}

fn overlaps_kept(st: &WeekState, g: &str, d: usize, b: &str) -> bool {
    st.peers(d, b)
        .iter()
        .any(|p| st.kept_keys.has(&cell_key(g, d, p)))
}

fn act_at(st: &WeekState, k: &str) -> Option<usize> {
    st.assigned.get(k).and_then(|id| st.act_by_id(id))
}

/// The cells of the placement whose head is hk.
fn cells_of_head(st: &WeekState, hk: &str) -> Vec<String> {
    let (g, d, b) = split_key(hk);
    match act_at(st, hk).and_then(|i| st.acts.get(i)) {
        Some(act) => st
            .own_blocks(act, d, &b)
            .iter()
            .map(|id| cell_key(&g, d, id))
            .collect(),
        None => vec![hk.to_owned()],
    }
}

fn free_on(st: &WeekState, d: usize) -> &[Slot] {
    st.search.free_by_day.get(d).map_or(&[], Vec::as_slice)
}

// ── Proofs that need no search ─────────────────────────────────────────────

/// The search of one group's day on its own (`groupDayMost`'s go).
struct GroupDay<'a> {
    blocks: Vec<String>,
    free: HashSet<String>,
    cells: Vec<String>,
    acts: Vec<&'a Activity>,
    peers: &'a Ledger<Vec<String>>,
    taken: HashSet<String>,
    used: HashSet<String>,
    best: f64,
    work: i64,
}

impl GroupDay<'_> {
    fn peers_of(&self, id: &str) -> &[String] {
        self.peers.get(id).map_or(&[], Vec::as_slice)
    }

    fn clashes(&self, id: &str) -> bool {
        self.taken.contains(id) || self.peers_of(id).iter().any(|p| self.taken.contains(p))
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
        let Some(b) = self.cells.get(i).cloned() else {
            return true;
        };
        if !self.clashes(&b) {
            let idx = self.blocks.iter().rposition(|x| *x == b);
            for a in 0..self.acts.len() {
                let Some(act) = self.acts.get(a).copied() else {
                    continue;
                };
                let id = text(Some(&act.id));
                if self.used.contains(&id) {
                    continue;
                }
                let mut own: Vec<String> = Vec::new();
                let mut k = 0usize;
                #[allow(clippy::cast_precision_loss)]
                while (k as f64) < act.span {
                    let x = idx.and_then(|idx| self.blocks.get(idx + k)).cloned();
                    let Some(x) = x.filter(|x| self.free.contains(x) && !self.clashes(x)) else {
                        break;
                    };
                    if own.iter().any(|o| self.peers_of(o).contains(&x)) {
                        break;
                    }
                    own.push(x);
                    k += 1;
                }
                #[allow(clippy::cast_precision_loss)]
                if own.len() as f64 != act.span {
                    continue;
                }
                self.used.insert(id.clone());
                for x in &own {
                    self.taken.insert(x.clone());
                }
                if !self.go(i + 1, filled + act.span, room - act.span) {
                    return false;
                }
                for x in &own {
                    self.taken.remove(x);
                }
                self.used.remove(&id);
            }
        }
        self.go(i + 1, filled, room)
    }
}

/// The most cells a group's day can hold on its own, other groups aside: each activity it is set
/// up for and doesn't already have that day in a kept cell, at most once, at its full length, in
/// free cells whose times don't overlap. None when that takes too long to be sure. Its steps are
/// charged to the build's work.
fn group_day_most(st: &mut WeekState, g: &Value, d: usize) -> Option<f64> {
    let gs = text(Some(g));
    let blocks: Vec<String> = st.blocks_of(d).iter().map(block_text).collect();
    let free: HashSet<String> = free_on(st, d)
        .iter()
        .filter(|s| s.group == *g && !overlaps_kept(st, &gs, d, &s.block))
        .map(|s| s.block.clone())
        .collect();
    let cells: Vec<String> = blocks
        .iter()
        .filter(|x| free.contains(*x))
        .cloned()
        .collect();
    let Some(first) = cells.first() else {
        return Some(0.0);
    };
    let acts_all = Rc::clone(&st.search.acts);
    let kept = st.search.kept_acts.get(&format!("{gs}|{d}"));
    let acts: Vec<&Activity> = st
        .search
        .free_slot_by_key
        .get(&cell_key(&gs, d, first))
        .map(|s| s.eligible.clone())
        .unwrap_or_default()
        .iter()
        .filter_map(|&i| acts_all.get(i))
        .filter(|a| !kept.is_some_and(|k| k.contains(&a.id)))
        .collect();
    let room = acts.iter().fold(0.0, |n, a| n + a.span);
    let empty = Ledger::new();
    let peers = st.peers_by_day.get(d).unwrap_or(&empty);
    let mut day = GroupDay {
        blocks,
        free,
        cells,
        acts,
        peers,
        taken: HashSet::new(),
        used: HashSet::new(),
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

/// Node numbers for a flow: 0 the source, 1 the sink, then each name as it is first asked for.
#[derive(Default)]
struct Nodes(HashMap<String, usize>);

impl Nodes {
    fn node(&mut self, k: String) -> usize {
        let next = self.0.len() + 2;
        *self.0.entry(k).or_insert(next)
    }
    fn count(&self) -> usize {
        self.0.len() + 2
    }
}

/// Whether the activity runs in this one block (`setup.js` runsAt: its first block only).
pub(crate) fn runs_at(act: &Activity, b: &str, weekday: Option<u32>) -> bool {
    let key = weekday.map_or_else(|| format!("{b}|null"), |w| off_key(b, w));
    !act.off.contains(&key)
}

fn other(map: &JsMap<f64>, k: String) -> f64 {
    or_zero(map.get(&Value::from(k)).copied())
}

/// The most groups a time block can hold, by a flow: each group with a free cell then to an
/// activity it is set up for and that runs then, each activity up to its groups at once, each
/// place up to its groups that fit, after kept cells and other programs. Once a day and same
/// division are left out, so this is never less than the truth (GEN-8.15, GEN-3.14).
fn period_most(st: &WeekState, d: usize, b: &str) -> f64 {
    let here: Vec<&Slot> = free_on(st, d)
        .iter()
        .filter(|s| s.block == b && !overlaps_kept(st, &s.g, d, b))
        .collect();
    let kept_in = |groups: Vec<String>| -> f64 {
        let n = groups
            .iter()
            .filter(|g| st.kept_keys.has(&cell_key(g, d, b)))
            .count();
        #[allow(clippy::cast_precision_loss)]
        let n = n as f64;
        n
    };
    #[allow(clippy::cast_precision_loss)]
    let many = here.len() as f64;
    let mut nodes = Nodes::default();
    let mut edges = Vec::new();
    for act in &st.acts {
        let id = text(Some(&act.id));
        let left = match act.at_once {
            None => many,
            Some(at_once) => {
                let users = st
                    .activity_users
                    .get(&format!("{id}|{d}|{b}"))
                    .map(|l| l.iter().map(|u| u.group_id.clone()).collect())
                    .unwrap_or_default();
                at_once - other(&st.model.other_activity, format!("{id}|{d}|{b}")) - kept_in(users)
            }
        };
        let loc = &act.location_id;
        let out = if !loc.is_null() && st.model.fit.has(loc) {
            nodes.node(format!("p|{}", text(Some(loc))))
        } else {
            1
        };
        let a = nodes.node(format!("a|{id}"));
        edges.push((a, out, max(0.0, min(left, many))));
    }
    let mut locs: Vec<&Value> = Vec::new();
    for act in &st.acts {
        if !locs.contains(&&act.location_id) {
            locs.push(&act.location_id);
        }
    }
    for loc in locs {
        if let Some(fit) = (!loc.is_null()).then(|| st.model.fit.get(loc)).flatten() {
            let l = text(Some(loc));
            let users = st
                .place_usage
                .get(&format!("{l}|{d}|{b}"))
                .map(|list| list.iter().map(|o| o.group_id.clone()).collect())
                .unwrap_or_default();
            let left = fit - other(&st.model.other_place, format!("{l}|{d}|{b}")) - kept_in(users);
            let p = nodes.node(format!("p|{l}"));
            edges.push((p, 1, max(0.0, left)));
        }
    }
    let weekday = st.days().get(d).and_then(|day| day.weekday);
    for s in &here {
        let g = nodes.node(format!("g|{}", text(Some(&s.group))));
        edges.push((0, g, 1.0));
        for &i in &s.eligible {
            if let Some(act) = st.acts.get(i)
                && runs_at(act, b, weekday)
            {
                let a = nodes.node(format!("a|{}", text(Some(&act.id))));
                edges.push((g, a, 1.0));
            }
        }
    }
    max_flow(nodes.count(), &edges)
}

/// How far some groups are from their weekly minimums (`shortfall`): pairs and sessions short,
/// and the sessions short per `group|activity`.
#[derive(Debug, Clone)]
struct Short {
    count: [f64; 2],
    short: Ledger<f64>,
}

fn short_of(st: &WeekState, groups: &[Value]) -> Short {
    let ((pairs, sessions), short) = shortfall(st, groups);
    Short {
        count: [f64::from(pairs), sessions],
        short,
    }
}

/// GEN-8.16: the first group and activity (in the build's order) further short now than before.
fn cost_of(now: &Short, before: &Short) -> Option<Cost> {
    for (k, missing) in now.short.iter() {
        if *missing > or_zero(before.short.get(k).copied()) {
            let mut parts = k.split('|');
            let g = parts.next().unwrap_or_default();
            let a = parts.next().map_or(Value::Null, Value::from);
            return Some(Cost {
                group_id: Value::from(g),
                activity_id: a,
            });
        }
    }
    None
}

// GEN-8.12: a move never takes a group below a minimum it meets, and never makes either count
// larger; a group already short may trade a short session for another group's.
fn worse_short(now: &Short, before: &Short) -> bool {
    now.count[0] > before.count[0] || now.count[1] > before.count[1]
}

fn lost_minimum(now: &Short, before: &Short) -> bool {
    now.short.keys().any(|k| !before.short.has(k))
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
#[derive(Debug, Clone)]
struct Opt {
    act: Option<usize>,
    bend: i64,
    ban: Option<usize>,
}

#[derive(Debug, Clone)]
struct Best {
    filled: i64,
    bends: i64,
    changes: i64,
    rank: Vec<f64>,
    short: Option<Short>,
    cost: Option<Cost>,
    placed: Vec<(usize, Slot)>,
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
    cells: Vec<String>,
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
    acts: Vec<usize>,
}

fn tally<'a, K: PartialEq>(list: &'a mut [Tally<K>], key: &K) -> Option<&'a mut Tally<K>> {
    list.iter_mut().find(|t| t.key == *key)
}

/// The search of one set of cells of day d (`solve`).
struct Solver {
    d: usize,
    ask: Ask,
    acts: Rc<Vec<Activity>>,
    vars: Vec<Slot>,
    keys: Vec<String>,
    is_var: HashSet<String>,
    was: HashMap<String, Option<String>>,
    filled_before: i64,
    groups_in: Vec<Value>,
    short_before: Short,
    emptied: HashSet<String>,
    no_start: HashSet<String>,
    banned: HashMap<String, Vec<String>>,
    work: i64,
    best: Option<Best>,
    exhausted: bool,
    filled: i64,
    bends: i64,
    changes: i64,
    group_turn: JsMap<i64>,
    block_turn: HashMap<String, i64>,
    longest: f64,
    known: HashMap<String, (Vec<i64>, Vec<Opt>)>,
}

/// What a search found: whether it improved the cells, whether it searched to the end, each cell
/// it changed (key, from, to), and who a fuller day would leave short.
struct Solved {
    improved: bool,
    exhausted: bool,
    moves: Vec<(String, Option<String>, Option<String>)>,
    cost: Option<Cost>,
}

fn now_in(st: &WeekState, k: &str) -> Option<String> {
    st.assigned.get(k).filter(|a| !a.is_empty()).cloned()
}

impl Solver {
    fn act(&self, i: usize) -> Option<&Activity> {
        self.acts.get(i)
    }

    fn slot(&self, i: usize) -> Option<&Slot> {
        self.vars.get(i)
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

    fn turn_group(&mut self, g: &Value) {
        let n = self.group_turn.get(g).copied().unwrap_or(0) + 1;
        self.group_turn.set(g.clone(), n);
    }

    fn stamp(&self, st: &WeekState, s: &Slot) -> Vec<i64> {
        let idx = st.block_idx(self.d, &s.block);
        let mut parts = vec![self.group_turn.get(&s.group).copied().unwrap_or(0)];
        let blocks = st.blocks_of(self.d);
        let mut k = 0usize;
        #[allow(clippy::cast_precision_loss)]
        while (k as f64) < self.longest {
            if let Some(x) = idx.and_then(|i| blocks.get(i + k)) {
                parts.push(self.block_turn.get(&block_text(x)).copied().unwrap_or(0));
            }
            k += 1;
        }
        parts
    }

    fn moved(&mut self, st: &WeekState, act: &Activity, g: &Value, b: &str) {
        self.turn_group(g);
        for id in st.own_blocks(act, self.d, b) {
            *self.block_turn.entry(id).or_insert(0) += 1;
        }
    }

    fn options_at(&mut self, st: &mut WeekState, i: usize) -> Vec<Opt> {
        let Some(s) = self.slot(i).cloned() else {
            return Vec::new();
        };
        let k = WeekState::key_of(&s);
        let now = self.stamp(st, &s);
        if let Some((seen, opts)) = self.known.get(&k)
            && *seen == now
        {
            return opts.clone();
        }
        let opts = self.work_out_options(st, &s);
        self.known.insert(k, (now, opts.clone()));
        opts
    }

    /// The activities that may start in cell s now, every cell they cover being one searched and
    /// still undecided.
    fn work_out_options(&self, st: &mut WeekState, s: &Slot) -> Vec<Opt> {
        let mut opts = Vec::new();
        let k = WeekState::key_of(s);
        if self.no_start.contains(&k) {
            return opts;
        }
        let out = self.banned.get(&k);
        for &a in &s.eligible {
            let Some(act) = self.act(a) else {
                continue;
            };
            if out.is_some_and(|o| o.contains(&text(Some(&act.id)))) {
                continue;
            }
            let Some(bend) = allowed(st, act, &s.group, self.d, &s.block) else {
                continue;
            };
            let own = st.own_blocks(act, self.d, &s.block);
            if own.iter().any(|id| {
                let c = cell_key(&s.g, self.d, id);
                !self.is_var.contains(&c) || self.emptied.contains(&c)
            }) {
                continue;
            }
            opts.push(Opt {
                act: Some(a),
                bend: i64::from(!bend.is_empty()),
                ban: None,
            });
        }
        opts
    }

    fn seat_left(&self, st: &WeekState, act: &Activity, b: &str) -> f64 {
        let Some(at_once) = act.at_once else {
            return f64::INFINITY;
        };
        let k = format!("{}|{}|{b}", text(Some(&act.id)), self.d);
        #[allow(clippy::cast_precision_loss)]
        let users = st.activity_users.get(&k).map_or(0, Vec::len) as f64;
        at_once - users - other(&st.model.other_activity, k)
    }

    fn fit_left(&self, st: &WeekState, loc: &Value, b: &str) -> f64 {
        let k = format!("{}|{}|{b}", text(Some(loc)), self.d);
        #[allow(clippy::cast_precision_loss)]
        let there = st.place_usage.get(&k).map_or(0, Vec::len) as f64;
        st.model.fit.get(loc).copied().unwrap_or(f64::NAN) - there - other(&st.model.other_place, k)
    }

    fn shared_place(st: &WeekState, act: &Activity) -> Option<Value> {
        (!act.location_id.is_null() && st.model.fit.has(&act.location_id))
            .then(|| act.location_id.clone())
    }

    /// Seats left at block b for these activities: groups at once, then the places they share.
    fn seats_at(&self, st: &WeekState, b: &str, acts: &[usize]) -> f64 {
        let mut seats = 0.0;
        let mut by_place: Vec<(Value, f64)> = Vec::new();
        for &a in acts {
            let Some(act) = self.act(a) else {
                continue;
            };
            let left = self.seat_left(st, act, b);
            match Self::shared_place(st, act) {
                Some(loc) => match by_place.iter_mut().find(|(l, _)| *l == loc) {
                    Some((_, want)) => *want += left,
                    None => by_place.push((loc, left)),
                },
                None => seats += left,
            }
        }
        for (loc, want) in by_place {
            seats += min(want, self.fit_left(st, &loc, b));
        }
        seats
    }

    /// The most more cells the day can fill, by a flow from groups to activities to places.
    /// Never less than the truth.
    fn by_flow(
        &self,
        st: &WeekState,
        by_block: &[Tally<String>],
        by_group: &[Tally<Value>],
        starts_of: &[(usize, Vec<usize>)],
    ) -> f64 {
        let mut nodes = Nodes::default();
        let mut edges = Vec::new();
        let mut groups_with: Vec<(usize, f64)> = Vec::new();
        for x in by_group {
            let g = nodes.node(format!("g|{}", text(Some(&x.key))));
            #[allow(clippy::cast_precision_loss)]
            edges.push((0, g, x.cells as f64));
            for &a in &x.acts {
                let Some(act) = self.act(a) else {
                    continue;
                };
                let an = nodes.node(format!("a|{}", text(Some(&act.id))));
                edges.push((g, an, act.span));
                match groups_with.iter_mut().find(|(i, _)| *i == a) {
                    Some((_, n)) => *n += 1.0,
                    None => groups_with.push((a, 1.0)),
                }
            }
        }
        let mut places: Vec<Value> = Vec::new();
        for (a, groups) in &groups_with {
            let Some(act) = self.act(*a) else {
                continue;
            };
            let caps: Vec<f64> = st
                .blocks_of(self.d)
                .iter()
                .map(|x| {
                    let id = block_text(x);
                    match by_block.iter().find(|t| t.key == id) {
                        #[allow(clippy::cast_precision_loss)]
                        Some(there) if there.acts.contains(a) => {
                            max(0.0, min(self.seat_left(st, act, &id), there.cells as f64))
                        }
                        _ => 0.0,
                    }
                })
                .collect();
            let starts = starts_of
                .iter()
                .find(|(i, _)| i == a)
                .map_or(&[][..], |(_, s)| s.as_slice());
            let cells = act.span * sessions_most(act.span, &caps, starts, *groups);
            let an = nodes.node(format!("a|{}", text(Some(&act.id))));
            let loc = Self::shared_place(st, act);
            let out = match &loc {
                None => 1,
                Some(l) => nodes.node(format!("p|{}", text(Some(l)))),
            };
            edges.push((an, out, cells));
            if let Some(l) = loc
                && !places.contains(&l)
            {
                places.push(l);
            }
        }
        for loc in &places {
            let mut room = 0.0;
            for x in by_block {
                let here = x.acts.iter().any(|&a| {
                    self.act(a)
                        .and_then(|act| Self::shared_place(st, act))
                        .is_some_and(|l| l == *loc)
                });
                if here {
                    #[allow(clippy::cast_precision_loss)]
                    let cells = x.cells as f64;
                    room += min(max(0.0, self.fit_left(st, loc, &x.key)), cells);
                }
            }
            let p = nodes.node(format!("p|{}", text(Some(loc))));
            edges.push((p, 1, room));
        }
        max_flow(nodes.count(), &edges)
    }

    fn spans(&self, opts: &[Opt]) -> bool {
        opts.iter().any(|o| {
            o.act
                .and_then(|a| self.act(a))
                .is_some_and(|a| a.span > 1.0)
        })
    }

    /// Looks at every undecided cell: its options, which cells can still be reached, the most more
    /// cells could be filled, and the cell to branch on. Cells nothing can reach are decided Open.
    fn look(&mut self, st: &mut WeekState) -> Look {
        let open: Vec<usize> = (0..self.vars.len())
            .filter(|&i| {
                self.keys
                    .get(i)
                    .is_some_and(|k| !st.assigned.has(k) && !self.emptied.contains(k))
            })
            .collect();
        self.work += 1;
        #[allow(clippy::cast_possible_wrap)]
        let looked = open.len() as i64;
        st.search.looks_left -= looked;
        let mut opts_of: HashMap<usize, Vec<Opt>> = HashMap::new();
        let mut reach: HashSet<String> = HashSet::new();
        for &i in &open {
            let opts = self.options_at(st, i);
            if let Some(s) = self.slot(i) {
                for o in &opts {
                    if let Some(act) = o.act.and_then(|a| self.act(a)) {
                        for id in st.own_blocks(act, self.d, &s.block) {
                            reach.insert(cell_key(&s.g, self.d, &id));
                        }
                    }
                }
            }
            opts_of.insert(i, opts);
        }
        let reached = |i: &usize| self.keys.get(*i).is_some_and(|k| reach.contains(k));
        let forced: Vec<usize> = open.iter().copied().filter(|i| !reached(i)).collect();
        let live: Vec<usize> = open.iter().copied().filter(|i| reached(i)).collect();
        let none: Vec<Opt> = Vec::new();
        let opts = |i: usize| opts_of.get(&i).unwrap_or(&none);
        // Bounds: by group (once a day: each activity at most once) and by time block (seats).
        let mut by_group: Vec<Tally<Value>> = Vec::new();
        let mut by_block: Vec<Tally<String>> = Vec::new();
        for &i in &live {
            let Some(s) = self.slot(i) else {
                continue;
            };
            if tally(&mut by_group, &s.group).is_none() {
                by_group.push(Tally {
                    key: s.group.clone(),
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
            if tally(&mut by_block, &s.block).is_none() {
                by_block.push(Tally {
                    key: s.block.clone(),
                    cells: 0,
                    acts: Vec::new(),
                });
            }
            if let Some(p) = tally(&mut by_block, &s.block) {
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
                let Some(act) = self.act(a) else {
                    continue;
                };
                for id in st.own_blocks(act, self.d, &s.block) {
                    if let Some(p) = tally(&mut by_block, &id)
                        && !p.acts.contains(&a)
                    {
                        p.acts.push(a);
                    }
                }
            }
        }
        let mut group_most = 0.0;
        for x in &by_group {
            let span = x
                .acts
                .iter()
                .filter_map(|&a| self.act(a))
                .fold(0.0, |n, a| n + a.span);
            #[allow(clippy::cast_precision_loss)]
            let cells = x.cells as f64;
            group_most += min(cells, span);
        }
        let mut block_most = 0.0;
        for x in &by_block {
            #[allow(clippy::cast_precision_loss)]
            let cells = x.cells as f64;
            block_most += min(cells, self.seats_at(st, &x.key, &x.acts));
        }
        let mut ub = min(group_most, block_most);
        // The per-activity bound costs more: worked out only when the others leave it open.
        #[allow(clippy::cast_precision_loss)]
        if !self.pruned(self.filled as f64 + ub) {
            let mut starts_of: Vec<(usize, Vec<usize>)> = Vec::new();
            for &i in &live {
                let Some(s) = self.slot(i) else {
                    continue;
                };
                let Some(idx) = st.block_idx(self.d, &s.block) else {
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
            ub = min(ub, self.by_flow(st, &by_block, &by_group, &starts_of));
        }
        // Multi-block activities first, one start at a time; then the cell with fewest options.
        let ask = self.ask;
        #[allow(clippy::cast_precision_loss)]
        let rank = |i: usize| -> [f64; 2] {
            let o = opts(i);
            [
                if ask.spans_first && self.spans(o) {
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
        let span = pick.filter(|_| ask.spans_first && ask.split).and_then(|p| {
            opts(p)
                .iter()
                .find(|o| {
                    o.act
                        .and_then(|a| self.act(a))
                        .is_some_and(|a| a.span > 1.0)
                })
                .cloned()
        });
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
            let s = short_of(st, &self.groups_in);
            vec![
                s.count[0],
                s.count[1],
                self.bends as f64,
                self.changes as f64,
            ]
        } else {
            vec![self.bends as f64, self.changes as f64]
        }
    }

    fn placed(&self, st: &WeekState) -> Vec<(usize, Slot)> {
        self.vars
            .iter()
            .filter_map(|s| {
                let k = WeekState::key_of(s);
                if st.span_tails.has(&k) {
                    return None;
                }
                act_at(st, &k).map(|a| (a, s.clone()))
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
                && lex_less(&short.count, &self.short_before.count)
                && self.best.as_ref().is_none_or(|b| {
                    let bc = b.short.as_ref().map_or([f64::NAN; 2], |s| s.count);
                    lex_less(
                        &[
                            short.count[0],
                            short.count[1],
                            self.bends as f64,
                            self.changes as f64,
                        ],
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
                cost_of(&short_of(st, &self.groups_in), &self.short_before)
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

    fn was_of(&self, k: &str) -> Option<&Option<String>> {
        self.was.get(k)
    }

    /// Decides cells forced Open; returns how many held something before.
    fn decide_open(&mut self, cells: &[usize]) -> i64 {
        let mut changed = 0;
        for &i in cells {
            let Some(s) = self.vars.get(i).cloned() else {
                continue;
            };
            let k = WeekState::key_of(&s);
            self.turn_group(&s.group);
            changed += i64::from(!matches!(self.was_of(&k), Some(None)));
            self.emptied.insert(k);
        }
        self.changes += changed;
        changed
    }

    fn undo_open(&mut self, cells: &[usize], changed: i64) {
        for &i in cells {
            let Some(s) = self.vars.get(i).cloned() else {
                continue;
            };
            self.emptied.remove(&WeekState::key_of(&s));
            self.turn_group(&s.group);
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
        let Some(s) = self.slot(pick).cloned() else {
            return f;
        };
        let before = self.was_of(&WeekState::key_of(&s)).cloned().flatten();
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
        let acts = Rc::clone(&self.acts);
        let key = |o: &Opt| -> Option<&Activity> { o.act.and_then(|a| acts.get(a)) };
        let gs = s.g.clone();
        opts.sort_by(|x, y| {
            let (Some(xa), Some(ya)) = (key(x), key(y)) else {
                return std::cmp::Ordering::Equal;
            };
            let first = |a: &Activity| {
                if before.as_deref() == Some(text(Some(&a.id)).as_str()) {
                    0.0
                } else {
                    1.0
                }
            };
            let tie = |a: &Activity| tie_of(st, &s, a).unwrap_or(f64::NAN);
            #[allow(clippy::cast_precision_loss)]
            compare_by(&[
                first(xa) - first(ya),
                (x.bend - y.bend) as f64,
                f64::from(priority_rank(xa.priority)) - f64::from(priority_rank(ya.priority)),
                f64::from(st.count(&gs, &text(Some(&xa.id))))
                    - f64::from(st.count(&gs, &text(Some(&ya.id)))),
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
            .cloned()
    }

    fn put(&mut self, st: &mut WeekState, f: &mut Frame) {
        let (Some(s), Some(o)) = (f.s.and_then(|i| self.slot(i)).cloned(), Self::opt_of(f)) else {
            return;
        };
        f.cells = Vec::new();
        f.changed = 0;
        let k = WeekState::key_of(&s);
        if let Some(act) = o.act.and_then(|a| self.act(a)).cloned() {
            st.place(&act, &s.g, self.d, &s.block);
            self.moved(st, &act, &s.group, &s.block);
            f.cells = st
                .own_blocks(&act, self.d, &s.block)
                .iter()
                .map(|id| cell_key(&s.g, self.d, id))
                .collect();
            let id = text(Some(&act.id));
            for c in &f.cells {
                f.changed += i64::from(self.was_of(c).is_none_or(|w| w.as_deref() != Some(&id)));
            }
        } else if let Some(ban) = o.ban.and_then(|a| self.act(a)) {
            let id = text(Some(&ban.id));
            let list = self.banned.entry(k).or_default();
            if !list.contains(&id) {
                list.push(id);
            }
            self.turn_group(&s.group);
        } else {
            // Nothing starts here; whether it ends Open is decided once nothing can reach it.
            self.no_start.insert(k);
            self.turn_group(&s.group);
        }
        #[allow(clippy::cast_possible_wrap)]
        let n = f.cells.len() as i64;
        self.filled += n;
        self.bends += o.bend;
        self.changes += f.changed;
    }

    fn take(&mut self, st: &mut WeekState, f: &Frame) {
        let (Some(s), Some(o)) = (f.s.and_then(|i| self.slot(i)).cloned(), Self::opt_of(f)) else {
            return;
        };
        let k = WeekState::key_of(&s);
        if let Some(act) = o.act.and_then(|a| self.act(a)).cloned() {
            st.unplace(&act, &s.g, self.d, &s.block);
            self.moved(st, &act, &s.group, &s.block);
        } else if let Some(ban) = o.ban.and_then(|a| self.act(a)) {
            let id = text(Some(&ban.id));
            if let Some(list) = self.banned.get_mut(&k) {
                list.retain(|x| *x != id);
            }
            self.turn_group(&s.group);
        } else {
            self.no_start.remove(&k);
            self.turn_group(&s.group);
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
fn solve(st: &mut WeekState, d: usize, keys: &[String], ask: Ask) -> Solved {
    // Placements that reach outside the cells searched (or a kept cell) stay where they are.
    let inside: HashSet<&String> = keys.iter().collect();
    let mut heads: Ledger<()> = Ledger::new();
    let mut fixed: HashSet<String> = HashSet::new();
    for k in keys {
        if !st.assigned.has(k) {
            continue;
        }
        let hk = head_of(st, k);
        let cells = cells_of_head(st, &hk);
        if cells
            .iter()
            .all(|x| inside.contains(x) && !st.kept_keys.has(x))
        {
            heads.set(hk, ());
        } else {
            fixed.extend(cells);
        }
    }
    let group_rank = |g: &Value| -> f64 {
        #[allow(clippy::cast_precision_loss)]
        st.search.group_rank.get(g).map_or(f64::NAN, |&i| i as f64)
    };
    let block_rank = |b: &str| -> f64 {
        #[allow(clippy::cast_precision_loss)]
        st.block_idx(d, b).map_or(f64::NAN, |i| i as f64)
    };
    let mut vars: Vec<Slot> = keys
        .iter()
        .filter(|k| !fixed.contains(*k))
        .filter_map(|k| st.search.free_slot_by_key.get(k).cloned())
        .collect();
    vars.sort_by(|x, y| {
        compare_by(&[
            block_rank(&x.block) - block_rank(&y.block),
            group_rank(&x.group) - group_rank(&y.group),
        ])
    });
    let var_keys: Vec<String> = vars.iter().map(WeekState::key_of).collect();
    let was: HashMap<String, Option<String>> = var_keys
        .iter()
        .map(|k| (k.clone(), now_in(st, k)))
        .collect();
    let was_heads: Vec<(usize, Slot)> = heads
        .keys()
        .filter_map(|hk| {
            let a = act_at(st, hk)?;
            let s = st.search.free_slot_by_key.get(hk)?.clone();
            Some((a, s))
        })
        .collect();
    #[allow(clippy::cast_possible_wrap)]
    let filled_before = var_keys.iter().filter(|k| st.assigned.has(*k)).count() as i64;
    let mut groups_in: Vec<Value> = Vec::new();
    for s in &vars {
        if !groups_in.contains(&s.group) {
            groups_in.push(s.group.clone());
        }
    }
    let short_before = short_of(st, &groups_in);
    let acts = Rc::clone(&st.search.acts);
    for (a, s) in &was_heads {
        if let Some(act) = acts.get(*a) {
            st.unplace(act, &s.g, s.day, &s.block);
        }
    }
    let longest = acts.iter().fold(f64::NEG_INFINITY, |m, a| max(m, a.span));
    let mut sv = Solver {
        d,
        ask,
        acts: Rc::clone(&acts),
        is_var: var_keys.iter().cloned().collect(),
        vars,
        keys: var_keys,
        was,
        filled_before,
        groups_in,
        short_before,
        emptied: HashSet::new(),
        no_start: HashSet::new(),
        banned: HashMap::new(),
        work: 0,
        best: None,
        exhausted: true,
        filled: 0,
        bends: 0,
        changes: 0,
        group_turn: JsMap::new(),
        block_turn: HashMap::new(),
        longest,
        known: HashMap::new(),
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
        if let Some(act) = acts.get(*a) {
            st.place(act, &s.g, s.day, &s.block);
        }
    }
    let mut moves = Vec::new();
    if sv.best.is_some() && apply {
        for k in &sv.keys {
            let now = now_in(st, k);
            let was = sv.was.get(k).cloned().flatten();
            if now != was {
                moves.push((k.clone(), was, now));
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
fn day_holds_most(st: &mut WeekState, d: usize) -> bool {
    let free: Vec<Slot> = free_on(st, d).to_vec();
    #[allow(clippy::cast_precision_loss)]
    let filled = free
        .iter()
        .filter(|s| st.assigned.has(&WeekState::key_of(s)))
        .count() as f64;
    if !st.search.day_limit.contains_key(&d) {
        let mut groups: Vec<Value> = Vec::new();
        for s in &free {
            if !groups.contains(&s.group) {
                groups.push(s.group.clone());
            }
        }
        let mut by_group = 0.0;
        for g in &groups {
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
        let mut blocks: Vec<String> = Vec::new();
        for s in &free {
            if !blocks.contains(&s.block) {
                blocks.push(s.block.clone());
            }
        }
        let mut by_block = 0.0;
        for b in &blocks {
            by_block += period_most(st, d, b);
            st.search.work_left -= 1;
            #[allow(clippy::cast_possible_wrap)]
            let n = free.len() as i64;
            st.search.looks_left -= n;
        }
        st.search.day_limit.insert(d, min(by_group, by_block));
    }
    st.search
        .day_limit
        .get(&d)
        .is_some_and(|most| filled >= *most)
}

/// A cell nothing can go in on its own: kept time overlaps it, nothing is for the group, no length
/// fits.
fn plainly_open(st: &WeekState, s: &Slot) -> bool {
    overlaps_kept(st, &s.g, s.day, &s.block) || s.eligible.is_empty() || !fits_alone(st, s)
}

/// Whether any activity set up for the group fits this cell's gap at its full length, alone.
fn fits_alone(st: &WeekState, s: &Slot) -> bool {
    let blocks = st.blocks_of(s.day);
    let idx = st.block_idx(s.day, &s.block);
    s.eligible
        .iter()
        .filter_map(|&i| st.acts.get(i))
        .any(|act| {
            let mut own: Vec<String> = Vec::new();
            let mut k = 0usize;
            #[allow(clippy::cast_precision_loss)]
            while (k as f64) < act.span {
                let Some(x) = idx.and_then(|i| blocks.get(i + k)).map(block_text) else {
                    return false;
                };
                if !st
                    .search
                    .free_slot_by_key
                    .contains_key(&cell_key(&s.g, s.day, &x))
                {
                    return false;
                }
                if own.iter().any(|o| st.peers(s.day, o).contains(&x)) {
                    return false;
                }
                own.push(x);
                k += 1;
            }
            true
        })
}

/// GEN-8.14: each cell a rearrangement changed, why ("fill", or "minimum" for GEN-8.18), and the
/// cells it filled (Open before, filled now).
fn record(
    st: &mut WeekState,
    moves: &[(String, Option<String>, Option<String>)],
    why: &'static str,
) {
    let filled: Vec<String> = moves
        .iter()
        .filter(|(_, from, _)| from.is_none())
        .map(|(k, _, _)| k.clone())
        .collect();
    for (k, from, to) in moves {
        let (group_id, day_index, block_id) = split_key(k);
        st.search.moves.push(SearchMove {
            group_id,
            day_index,
            block_id,
            from: from.clone(),
            to: to.clone(),
            why,
            to_fill: filled.clone(),
        });
    }
}

/// GEN-8.10 to 8.18, 8.24 to 8.32: step 8 over every day, then the minimums pass, the moves between
/// days, the search again on the days they changed, and the last resort.
pub fn search_week(st: &mut WeekState) {
    start_search(st);
    let days = st.days().len();
    for d in 0..days {
        // Each day is its part of the search's bar; what follows is at its end.
        st.part(d, days);
        fill_day(st, d);
    }
    st.part(1, 1);
    raise_minimums(st);
    // Then moves between days, for minimums a day on its own can't meet (week_across).
    let changed = move_across_days(st, false);
    // A move since may have lifted the minimum that kept a day from filling, and a day the moves
    // changed may now fit more in its Open cells (GEN-8.26): such days again.
    for d in 0..st.days().len() {
        if st.search.day_why.get(&d) == Some(&MIN_COST) || changed.contains(&d) {
            st.search.day_why.remove(&d);
            fill_day(st, d);
        }
    }
    // The last resort, minimums first (Greg, 2026-10-26; GEN-8.29 to 8.32): only now, with every
    // way that keeps each cell filled tried. Each day it changed is searched again.
    let traded = move_across_days(st, true);
    for d in 0..st.days().len() {
        if traded.contains(&d) {
            st.search.day_why.remove(&d);
            fill_day(st, d);
        }
    }
    st.looks_used = u64::try_from(LOOK_LIMIT - st.search.looks_left).unwrap_or(0);
}

/// [`record`], then the screen is told one of the changes (`recordAndTell`): a group moved from
/// one activity to another if there is one, else a cell filled.
fn record_and_tell(
    st: &mut WeekState,
    d: usize,
    moves: &[(String, Option<String>, Option<String>)],
    why: &'static str,
) {
    record(st, moves, why);
    if !st.watched() {
        return;
    }
    let m = moves
        .iter()
        .find(|(_, from, to)| from.is_some() && to.is_some())
        .or_else(|| moves.iter().find(|(_, _, to)| to.is_some()));
    if let Some((k, from, to)) = m {
        let (g, _, b) = split_key(k);
        let at = |code, activity: &Option<String>, to: Value| Now {
            activity: activity.clone().map_or(Value::Null, Value::from),
            to_activity: to,
            ..Now::in_day(code, d, Value::from(g.clone()), Value::from(b.clone()))
        };
        let to_id = to.clone().map_or(Value::Null, Value::from);
        st.tell(|_| match from {
            None => at("place", to, Value::Null),
            Some(_) => at("move", from, to_id),
        });
        st.pause();
    }
}

/// Step 8 for one day: fills what it can, then says what it found.
fn fill_day(st: &mut WeekState, d: usize) {
    // Each pass fills at least one more cell or ends the day, so the free cells bound the passes.
    let passes = free_on(st, d).len();
    for _ in 0..=passes {
        st.tell(|_| Now::in_day("searchDay", d, Value::Null, Value::Null));
        // A cell busy only because of a placement the search may move is still one to fill.
        let unproven: Vec<Slot> = free_on(st, d)
            .iter()
            .filter(|s| !st.assigned.has(&WeekState::key_of(s)) && !plainly_open(st, s))
            .cloned()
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
            st.tell(|_| Now::at_cell("search", 8, u, Value::Null, Value::Null));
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
        st.tell(|_| Now::in_day("searchDay", d, Value::Null, Value::Null));
        st.pause();
        let all: Vec<String> = free_on(st, d).iter().map(WeekState::key_of).collect();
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
    for d in 0..st.days().len() {
        let mut groups: Vec<Value> = Vec::new();
        for s in free_on(st, d) {
            if !groups.contains(&s.group) {
                groups.push(s.group.clone());
            }
        }
        let all: Vec<String> = free_on(st, d).iter().map(WeekState::key_of).collect();
        let mut pass = 0.0;
        while pass <= short_of(st, &groups).count[1] {
            let left = short_of(st, &groups).count[1];
            if out_of_work(st) || left == 0.0 || left.is_nan() {
                break;
            }
            st.tell(|_| Now::in_day("needed", d, Value::Null, Value::Null));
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
fn region_around(st: &WeekState, u: &Slot) -> Vec<String> {
    let d = u.day;
    let mut times: Vec<&str> = vec![u.block.as_str()];
    times.extend(st.peers(d, &u.block).iter().map(String::as_str));
    free_on(st, d)
        .iter()
        .filter(|s| s.group == u.group || times.contains(&s.block.as_str()))
        .map(WeekState::key_of)
        .collect()
}

/// GEN-8.31: whether a trade still holds as the week ends: the group that gained has at least as
/// many of the activity as once it gained it, and no more than its minimum.
fn trade_holds(st: &WeekState, t: &Trade) -> bool {
    let n = f64::from(st.count(&text(Some(&t.group_id)), &text(Some(&t.activity_id))));
    // By the activity's own id, as `actById` (a Map: the last activity with that id) holds it.
    let most = st
        .acts
        .iter()
        .rev()
        .find(|a| a.id == t.activity_id)
        .map_or(f64::NAN, |a| a.min);
    n >= t.count && n <= most
}

/// GEN-9.6, 3.15, 7.5, 8.15 to 8.17, 8.31: why each cell still Open is Open, in the order a
/// director would look: a trade that still holds, busy at an overlapping time, nothing set up for
/// the group, nothing runs then, no length fits, then what the search proved or that it ran out.
pub fn explain_open(st: &mut WeekState) {
    let mut cells = Vec::new();
    let free = st.free_slots.clone();
    for s in &free {
        let k = WeekState::key_of(s);
        if st.assigned.has(&k) {
            continue;
        }
        let trade = [st.search.trade_open.get(&k), st.repairs.trade.get(&k)]
            .into_iter()
            .flatten()
            .find(|t| trade_holds(st, t));
        if let Some(t) = trade {
            cells.push(OpenCell {
                key: k,
                why: TRADE,
                cost: Some(Cost {
                    group_id: t.group_id.clone(),
                    activity_id: t.activity_id.clone(),
                }),
            });
            continue;
        }
        let proven = st.search.day_why.get(&s.day).copied().unwrap_or(BUDGET);
        let busy = busy_at(st, &s.g, s.day, &s.block);
        let why = if overlaps_kept(st, &s.g, s.day, &s.block) || (busy && proven == SEARCHED) {
            OVERLAP
        } else if s.eligible.is_empty() {
            NONE_FOR
        } else if !s
            .eligible
            .iter()
            .filter_map(|&i| st.acts.get(i))
            .any(|act| runs_here(st, act, s.day, &s.block))
        {
            OFF_TIME
        } else if !fits_alone(st, s) {
            LENGTH
        } else if busy || proven != SEARCHED {
            proven
        } else {
            // Proven by searching the day, and nothing allowed fits it as the week stands.
            let acts = Rc::clone(&st.search.acts);
            let fits = s
                .eligible
                .iter()
                .filter_map(|&i| acts.get(i))
                .any(|act| allowed(st, act, &s.group, s.day, &s.block).is_some());
            if fits { SEARCHED } else { FULL }
        };
        let cost = if why == MIN_COST {
            st.search.day_cost.get(&s.day).cloned().flatten()
        } else {
            None
        };
        cells.push(OpenCell { key: k, why, cost });
    }
    st.search.open_cells = cells;
}

/// The search's part of the step case (`steps.js` ledgerState, step "8.10-8.18").
pub fn state(st: &WeekState) -> (Value, Value) {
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
        .map(|c| json!({ "key": c.key, "why": c.why, "cost": cost(&c.cost) }))
        .collect();
    let moves: Vec<Value> = st
        .search
        .moves
        .iter()
        .map(|m| {
            json!({ "groupId": m.group_id, "dayIndex": m.day_index, "blockId": m.block_id,
                    "from": m.from, "to": m.to, "why": m.why, "toFill": m.to_fill })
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
        assert_eq!(st.search.day_why.get(&0), Some(&BUDGET));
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
        let got: Vec<(&str, &str)> = st
            .search
            .open_cells
            .iter()
            .map(|c| (c.key.as_str(), c.why))
            .collect();
        assert_eq!(got, [("g1|0|b1", OVERLAP), ("g1|0|b2", BUDGET)]);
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
        let all = |st: &WeekState| -> Vec<String> {
            free_on(st, 0).iter().map(WeekState::key_of).collect()
        };
        let mut st = fresh();
        let keys = all(&st);
        let r = solve(&mut st, 0, &keys, Ask::new(true, 1000));
        assert!(r.improved && r.exhausted);
        let mut st = fresh();
        st.search.looks_left = 1;
        let r = solve(&mut st, 0, &keys, Ask::new(true, 1000));
        assert!(!r.improved && !r.exhausted);
        assert!(st.assigned.is_empty());
        let mut st = fresh();
        st.run_work_left = Some(st.rule_checks + 1);
        let r = solve(&mut st, 0, &keys, Ask::new(true, 1000));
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
        let (work, looks) = (st.search.work_left, st.search.looks_left);
        assert_eq!(group_day_most(&mut st, &json!("g1"), 0), None);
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
        let number_one = st.acts.iter().find(|a| a.id == json!(1)).unwrap().clone();
        st.place(&number_one, "g1", 0, "b0");
        let t = Trade {
            group_id: json!("g1"),
            activity_id: json!(1),
            count: 1.0,
        };
        assert!(trade_holds(&st, &t));
    }

    fn short(keys: &[(&str, f64)]) -> Short {
        let mut short = Ledger::new();
        for (k, n) in keys {
            short.set((*k).to_owned(), *n);
        }
        Short {
            count: [0.0, 0.0],
            short,
        }
    }

    /// GEN-8.16: a cost names its group and activity; with no activity, the field is left out.
    #[test]
    fn gen_8_16_a_cost_with_no_activity_leaves_the_field_out() {
        let mut st = ready(&camp(&two_blocks(), &swim(), ",", &json!([])));
        st.search.open_cells = vec![OpenCell {
            key: "g1|0|b0".into(),
            why: MIN_COST,
            cost: cost_of(&short(&[("g1", 1.0)]), &short(&[])),
        }];
        let (open, _) = state(&st);
        assert_eq!(open[0]["cost"], json!({ "groupId": "g1" }));
    }

    const GROUP_DAY_N: usize = 10;
}
