//! Step 8, moves between days (`docs/engine/protocol.md`, GEN-8.24 to 8.32; `weekAcross.js`),
//! run from the search ([`crate::week_search`]).
//!
//! Why it exists ("Why each pass exists"): after the search, 7 of the 400 camps still met fewer
//! weekly minimums than the desktop; their shortfalls needed a session moved to another day, and
//! the search works one day at a time (PR #157: 7 camps to 4). Minimums first, as a last resort
//! (Greg, 2026-10-26; PR #159: 4 camps to 2): when the only way to give a group its weekly minimum
//! leaves another group's cell with nothing allowed, give the minimum and leave that cell Open,
//! flagged. It runs after the search, then the search runs again on the days it changed (8.26);
//! the last resort runs only once every way that keeps all cells filled was tried (8.30).
//!
//! For each group short of an activity, a chain of up to 4 placements: the activity goes into the
//! group's cells on a day it doesn't have it; what was there moves to another of its days, and so
//! on; when the activity (or its place) is full then, another group's session there may make room.
//! A chain is kept only when it leaves fewer sessions short and no group newly or further short,
//! and (outside the last resort) no day with more Open cells. Only a weekly max may bend; locks,
//! hand edits and anything kept never move. Work is counted in moves tried, never time.

use std::collections::HashSet;
use std::rc::Rc;

use serde_json::Value;

use crate::js::{Ledger, max, text};
use crate::progress::Now;
use crate::setup::Activity;
use crate::week_options::{allowed, head_of, shortfall};
use crate::week_repair::Trade;
use crate::week_rules::lex_less;
use crate::week_search::{SearchMove, out_of_work, split_key};
use crate::week_state::{WeekState, block_text, cell_key};

// GEN-8.24, 8.28: steps of one chain, moves tried for one group and activity, and for the pass.
const CHAIN_STEPS: i64 = 4;
const PAIR_WORK: i64 = 3000;
const PASS_WORK: i64 = 60000;
/// Moves tried between pauses, so the screen keeps the tab responsive.
const PAUSE_EVERY: i64 = 200;

fn movable(st: &WeekState, k: &str) -> bool {
    st.search.free_slot_by_key.contains_key(k) && !st.kept_keys.has(k)
}

/// The placement covering a cell.
#[derive(Debug, Clone)]
struct Placement {
    act: usize,
    g: String,
    d: usize,
    b: String,
    keys: Vec<String>,
}

fn placement_at(st: &WeekState, k: &str) -> Option<Placement> {
    if !st.assigned.has(k) {
        return None;
    }
    let hk = head_of(st, k);
    let (g, d, b) = split_key(&hk);
    let act = st.assigned.get(&hk).and_then(|id| st.act_by_id(id))?;
    let keys = st
        .own_blocks(st.acts.get(act)?, d, &b)
        .iter()
        .map(|id| cell_key(&g, d, id))
        .collect();
    Some(Placement { act, g, d, b, keys })
}

/// Whether the group is short of its minimum of act (after a session was taken out).
fn needs(st: &WeekState, g: &Value, act: &Activity) -> bool {
    st.eligible(act, g) && f64::from(st.count(&text(Some(g)), &text(Some(&act.id)))) < act.min
}

/// The day's free cells nothing is in.
fn open_on(st: &WeekState, d: usize) -> usize {
    st.search.free_by_day.get(d).map_or(0, |l| {
        l.iter()
            .filter(|s| !st.assigned.has(&WeekState::key_of(s)))
            .count()
    })
}

fn short_of(st: &WeekState, groups: &[Value]) -> Ledger<f64> {
    shortfall(st, groups).1
}

fn total(short: &Ledger<f64>) -> f64 {
    short.values().fold(0.0, |n, x| n + x)
}

/// Sessions over a weekly max, for these groups.
fn over_max(st: &WeekState, groups: &[Value]) -> f64 {
    let mut n = 0.0;
    for g in groups {
        for act in &st.acts {
            if let Some(most) = act.max {
                n += max(
                    0.0,
                    f64::from(st.count(&text(Some(g)), &text(Some(&act.id)))) - most,
                );
            }
        }
    }
    n
}

/// How many of these groups' early-week goals are met as the week stands.
fn early_met(st: &WeekState, groups: &[Value]) -> f64 {
    let mut met = 0.0;
    for g in groups {
        let gs = text(Some(g));
        for act in &st.acts {
            let Some((count, _)) = act.early else {
                continue;
            };
            let id = text(Some(&act.id));
            let Some(days) = st.early_days.get(&format!("{id}|{gs}")) else {
                continue;
            };
            if days.is_empty() {
                continue;
            }
            let mut n = 0.0;
            for d in days {
                n += st
                    .daily_usage
                    .get(&format!("{gs}|{d}|{id}"))
                    .map_or(0.0, |x| f64::from(*x));
            }
            if n >= count {
                met += 1.0;
            }
        }
    }
    met
}

/// Same-activity sessions on back-to-back days, for these groups.
fn back_to_back(st: &WeekState, groups: &[Value]) -> f64 {
    let mut n = 0.0;
    for g in groups {
        let gs = text(Some(g));
        for act in &st.acts {
            let id = text(Some(&act.id));
            for d in 1..st.days().len() {
                if st.on_day(&gs, d - 1, &id) && st.on_day(&gs, d, &id) {
                    n += 1.0;
                }
            }
        }
    }
    n
}

/// One step of a chain, kept so it can be undone or replayed.
#[derive(Debug, Clone)]
struct Step {
    act: usize,
    g: String,
    d: usize,
    b: String,
    placed: bool,
}

/// What a chain must still do: put a session back for a group, or refill a cell.
#[derive(Debug, Clone)]
enum Task {
    Place(usize, Value),
    Fill(String),
}

/// A start for the activity: its day, first block and cells.
struct Start {
    d: usize,
    b: String,
    keys: Vec<String>,
}

/// The search for one group and activity (`bestChain`).
struct Chain {
    acts: Rc<Vec<Activity>>,
    g0: Value,
    budget: i64,
    trade: bool,
    journal: Vec<Step>,
    groups: Vec<Value>,
    before: Ledger<f64>,
    before_total: f64,
    empty_before: i64,
    open_before: Vec<usize>,
    work: i64,
    best: Option<(Vec<f64>, Vec<Step>)>,
}

impl Chain {
    fn act(&self, i: usize) -> Option<Activity> {
        self.acts.get(i).cloned()
    }

    fn spent(&self, st: &WeekState) -> bool {
        self.work >= self.budget || out_of_work(st)
    }

    /// One move tried: charged to the search's budget at once, and every [`PAUSE_EVERY`] a pause
    /// for the screen (the week is mid-chain then; only what it is doing now is read).
    fn tried(&mut self, st: &mut WeekState) {
        self.work += 1;
        st.search.work_left -= 1;
        if self.work % PAUSE_EVERY == 0 {
            st.pause();
        }
    }

    fn do_place(&mut self, st: &mut WeekState, a: usize, g: &str, d: usize, b: &str) {
        if let Some(act) = self.acts.get(a) {
            st.place(act, g, d, b);
        }
        self.journal.push(Step {
            act: a,
            g: g.to_owned(),
            d,
            b: b.to_owned(),
            placed: true,
        });
    }

    fn do_unplace(&mut self, st: &mut WeekState, p: &Placement) {
        if let Some(act) = self.acts.get(p.act) {
            st.unplace(act, &p.g, p.d, &p.b);
        }
        self.journal.push(Step {
            act: p.act,
            g: p.g.clone(),
            d: p.d,
            b: p.b.clone(),
            placed: false,
        });
    }

    fn undo_to(&mut self, st: &mut WeekState, mark: usize) {
        while self.journal.len() > mark {
            let Some(j) = self.journal.pop() else {
                break;
            };
            if let Some(act) = self.acts.get(j.act) {
                if j.placed {
                    st.unplace(act, &j.g, j.d, &j.b);
                } else {
                    st.place(act, &j.g, j.d, &j.b);
                }
            }
        }
    }

    /// GEN-8.25, 8.26, 8.27, 8.30: whether the chain as it stands is kept, and if the best so far.
    #[allow(clippy::cast_precision_loss)]
    fn finish(&mut self, st: &WeekState) {
        // No day ends with more Open cells than it had (the last resort may, each cell saving at
        // least one session short: checked below).
        let opened = st.empty_cells - self.empty_before;
        if !self.trade {
            if opened > 0 {
                return;
            }
            let mut days: Vec<usize> = Vec::new();
            for j in &self.journal {
                if !days.contains(&j.d) {
                    days.push(j.d);
                }
            }
            for d in days {
                if open_on(st, d) > self.open_before.get(d).copied().unwrap_or(0) {
                    return;
                }
            }
        }
        let now = short_of(st, &self.groups);
        let mut now_total = self.before_total;
        for g in &self.groups {
            let prefix = format!("{}|", text(Some(g)));
            for (k, missing) in self.before.iter() {
                if k.starts_with(&prefix) {
                    now_total -= missing;
                }
            }
        }
        now_total += total(&now);
        if now_total >= self.before_total || opened as f64 > self.before_total - now_total {
            return;
        }
        for (k, missing) in now.iter() {
            if *missing > crate::js::or_zero(self.before.get(k).copied()) {
                return;
            }
        }
        // The last resort leaves as few cells Open as it can, then saves the most.
        let empty = st.empty_cells as f64;
        let rank = vec![
            if self.trade { empty } else { now_total },
            if self.trade { now_total } else { empty },
            over_max(st, &self.groups),
            -early_met(st, &self.groups),
            back_to_back(st, &self.groups),
            self.journal.len() as f64,
        ];
        if self.best.as_ref().is_none_or(|(r, _)| lex_less(&rank, r)) {
            self.best = Some((rank, self.journal.clone()));
        }
    }

    /// Sessions to put back first, then the emptied cells: a cell is refilled once nothing else
    /// is going to take it.
    fn run(&mut self, st: &mut WeekState, tasks: Vec<Task>, steps: i64) {
        if self.spent(st) {
            return;
        }
        if tasks.is_empty() {
            self.finish(st);
            return;
        }
        let i = tasks
            .iter()
            .position(|t| matches!(t, Task::Place(..)))
            .unwrap_or(0);
        let mut rest = tasks;
        let task = rest.remove(i);
        match task {
            Task::Fill(k) => self.fill(st, &k, rest, steps),
            Task::Place(a, g) => {
                if steps > 0 {
                    self.place(st, a, &g, rest, steps - 1);
                }
            }
        }
    }

    /// An emptied cell gets any one-block activity allowed for its group there.
    fn fill(&mut self, st: &mut WeekState, k: &str, rest: Vec<Task>, steps: i64) {
        if st.assigned.has(k) {
            self.run(st, rest, steps);
            return;
        }
        let (gs, d, b) = split_key(k);
        let g = Value::from(gs.clone());
        let mut any = false;
        for a in 0..self.acts.len() {
            if self.spent(st) {
                return;
            }
            let Some(act) = self.act(a) else {
                continue;
            };
            if !st.eligible(&act, &g) {
                continue;
            }
            // The last resort leaves a cell Open only when nothing allowed is left for its group
            // there, a longer activity starting there included.
            if act.span != 1.0 {
                if self.trade && !any {
                    self.tried(st);
                    any = allowed(st, &act, &g, d, &b).is_some();
                }
                continue;
            }
            self.tried(st);
            if allowed(st, &act, &g, d, &b).is_some() {
                any = true;
                let mark = self.journal.len();
                self.do_place(st, a, &gs, d, &b);
                self.run(st, rest.clone(), steps);
                self.undo_to(st, mark);
            }
        }
        // Or left Open, when the chain fills another cell in its place; in the last resort, only
        // another group's cell, and only when nothing allowed fits it.
        if !self.spent(st) && !(self.trade && (any || g == self.g0)) {
            self.run(st, rest, steps);
        }
    }

    /// The group's cells `act` could start in, in day and block order.
    fn starts(st: &WeekState, act: &Activity, g: &str) -> Vec<Start> {
        let id = text(Some(&act.id));
        let mut out = Vec::new();
        for d in 0..st.days().len() {
            if st.on_day(g, d, &id) {
                continue;
            }
            let blocks = st.blocks_of(d);
            let mut i = 0usize;
            #[allow(clippy::cast_precision_loss)]
            while i as f64 + act.span <= blocks.len() as f64 {
                let mut keys = Vec::new();
                let mut j = 0usize;
                while (j as f64) < act.span {
                    if let Some(x) = blocks.get(i + j) {
                        keys.push(cell_key(g, d, &block_text(x)));
                    }
                    j += 1;
                }
                if keys.iter().all(|k| movable(st, k))
                    && let Some(first) = blocks.get(i)
                {
                    out.push(Start {
                        d,
                        b: block_text(first),
                        keys,
                    });
                }
                i += 1;
            }
        }
        out
    }

    fn place(&mut self, st: &mut WeekState, a: usize, g: &Value, rest: Vec<Task>, steps: i64) {
        let Some(act) = self.act(a) else {
            return;
        };
        let gs = text(Some(g));
        for s in Self::starts(st, &act, &gs) {
            if self.spent(st) {
                return;
            }
            self.tried(st);
            let mark = self.journal.len();
            // Take out what is in the cells (whole placements; one reaching a kept cell can't move).
            let mut out: Vec<Placement> = Vec::new();
            let mut ok = true;
            for k in &s.keys {
                let Some(p) = placement_at(st, k) else {
                    continue;
                };
                if !p.keys.iter().all(|x| movable(st, x)) || p.act == a {
                    ok = false;
                    break;
                }
                self.do_unplace(st, &p);
                out.push(p);
            }
            if ok {
                // Refill cells a taken-out placement covered beyond these, and put back what the
                // group needs for a minimum.
                let mut more = Vec::new();
                for p in &out {
                    for x in &p.keys {
                        if !s.keys.contains(x) {
                            more.push(Task::Fill(x.clone()));
                        }
                    }
                    if let Some(pa) = self.acts.get(p.act)
                        && needs(st, g, pa)
                    {
                        more.push(Task::Place(p.act, g.clone()));
                    }
                }
                more.extend(rest.iter().cloned());
                if allowed(st, &act, g, s.d, &s.b).is_some() {
                    self.do_place(st, a, &gs, s.d, &s.b);
                    self.run(st, more, steps);
                } else if steps > 0 {
                    self.make_room(st, a, g, &s, more, steps);
                }
            }
            self.undo_to(st, mark);
        }
    }

    /// The activity, or its place, is full then: another group's session there makes room.
    fn make_room(
        &mut self,
        st: &mut WeekState,
        a: usize,
        g: &Value,
        s: &Start,
        rest: Vec<Task>,
        steps: i64,
    ) {
        let Some(act) = self.act(a) else {
            return;
        };
        let gs = text(Some(g));
        let mut seen: HashSet<String> = HashSet::new();
        let group_ids = st.model.group_ids.clone();
        for h in &group_ids {
            if h == g {
                continue;
            }
            let hs = text(Some(h));
            for k in &s.keys {
                let (_, _, b) = split_key(k);
                let Some(p) = placement_at(st, &cell_key(&hs, s.d, &b)) else {
                    continue;
                };
                let first = p.keys.first().cloned().unwrap_or_default();
                if seen.contains(&first) {
                    continue;
                }
                seen.insert(first);
                let Some(pa) = self.act(p.act) else {
                    continue;
                };
                let shares_place = !act.location_id.is_null() && pa.location_id == act.location_id;
                if p.act != a && !shares_place {
                    continue;
                }
                if !p.keys.iter().all(|x| movable(st, x)) || self.spent(st) {
                    continue;
                }
                self.tried(st);
                let mark = self.journal.len();
                self.do_unplace(st, &p);
                if allowed(st, &act, g, s.d, &s.b).is_some() {
                    self.do_place(st, a, &gs, s.d, &s.b);
                    let had_h = self.groups.contains(h);
                    if !had_h {
                        self.groups.push(h.clone());
                    }
                    let mut more: Vec<Task> =
                        p.keys.iter().map(|x| Task::Fill(x.clone())).collect();
                    if needs(st, h, &pa) {
                        more.push(Task::Place(p.act, h.clone()));
                    }
                    more.extend(rest.iter().cloned());
                    self.run(st, more, steps - 1);
                    if !had_h {
                        self.groups.retain(|x| x != h);
                    }
                }
                self.undo_to(st, mark);
            }
        }
    }
}

/// A cell a kept chain changed.
struct Moved {
    g: String,
    d: usize,
    b: String,
    from: Option<String>,
    to: Option<String>,
}

/// GEN-8.24 to 8.27, 8.29, 8.30: every chain up to [`CHAIN_STEPS`] for one group and activity, the
/// best put in. Returns the work done and the cells it changed (None: no chain, week unchanged).
fn best_chain(
    st: &mut WeekState,
    g0: &Value,
    need: usize,
    budget: i64,
    trade: bool,
) -> (i64, Option<Vec<Moved>>) {
    let acts = Rc::clone(&st.search.acts);
    let group_ids = st.model.group_ids.clone();
    let before = short_of(st, &group_ids);
    let open_before = (0..st.days().len()).map(|d| open_on(st, d)).collect();
    let mut chain = Chain {
        acts: Rc::clone(&acts),
        g0: g0.clone(),
        budget,
        trade,
        journal: Vec::new(),
        groups: vec![g0.clone()],
        before_total: total(&before),
        before,
        empty_before: st.empty_cells,
        open_before,
        work: 0,
        best: None,
    };
    chain.run(st, vec![Task::Place(need, g0.clone())], CHAIN_STEPS);
    let work = chain.work;
    let Some((_, journal)) = chain.best else {
        return (work, None);
    };
    // Put the best chain in, and say each cell it changed.
    let mut was: Ledger<Option<String>> = Ledger::new();
    for j in &journal {
        let Some(act) = acts.get(j.act) else {
            continue;
        };
        for id in st.own_blocks(act, j.d, &j.b) {
            let k = cell_key(&j.g, j.d, &id);
            if !was.has(&k) {
                let from = st.assigned.get(&k).cloned();
                was.set(k, from);
            }
        }
        if j.placed {
            st.place(act, &j.g, j.d, &j.b);
        } else {
            st.unplace(act, &j.g, j.d, &j.b);
        }
    }
    let mut moves = Vec::new();
    for (k, from) in was.iter() {
        let to = st.assigned.get(k).cloned();
        if *from != to && !st.span_tails.has(k) {
            let (g, d, b) = split_key(k);
            moves.push(Moved {
                g,
                d,
                b,
                from: from.clone(),
                to,
            });
        }
    }
    (work, Some(moves))
}

/// GEN-8.24, 8.29: the pass over every group, in the build's order, and every activity it is
/// short of, in setup's order; each kept chain is applied and recorded (why "minimum"). A group
/// and activity no chain helps is not tried again. Returns the days a chain changed.
pub fn move_across_days(st: &mut WeekState, trade: bool) -> HashSet<usize> {
    let mut changed = HashSet::new();
    let mut left = PASS_WORK;
    let mut tried: HashSet<String> = HashSet::new();
    let acts = Rc::clone(&st.search.acts);
    let group_ids = st.model.group_ids.clone();
    for g in &group_ids {
        let gs = text(Some(g));
        let mut helped = true;
        while helped && left > 0 && !out_of_work(st) {
            helped = false;
            for (a, need) in acts.iter().enumerate() {
                let id = text(Some(&need.id));
                let k = format!("{gs}|{id}");
                if tried.contains(&k)
                    || f64::from(st.count(&gs, &id)) >= need.min
                    || !st.eligible(need, g)
                {
                    continue;
                }
                if left <= 0 || out_of_work(st) {
                    break;
                }
                st.tell(|_| Now {
                    group: g.clone(),
                    activity: need.id.clone(),
                    ..Now::of("short", 8)
                });
                st.pause();
                let (work, moves) = best_chain(st, g, a, PAIR_WORK.min(left), trade);
                left -= work;
                let Some(moves) = moves else {
                    tried.insert(k);
                    continue;
                };
                for m in &moves {
                    changed.insert(m.d);
                }
                if trade {
                    note_trades(st, g, need, &moves);
                }
                let now = told(st, g, need, &moves, trade);
                for m in moves {
                    st.search.moves.push(SearchMove {
                        group_id: m.g,
                        day_index: m.d,
                        block_id: m.b,
                        from: m.from,
                        to: m.to,
                        why: "minimum",
                        to_fill: Vec::new(),
                    });
                }
                if let Some(now) = now {
                    st.tell(|_| now);
                    st.pause();
                }
                helped = true;
                break;
            }
        }
    }
    changed
}

/// What the screen is told of a kept chain (`tellAndRecord`): the cell a last resort left Open
/// for the group (`trade`); else one of the group's activities moved from one day to another, so
/// it gets `need` once more (`across`); else the cell `need` went into (`place`, `move`). None when
/// nobody watches.
fn told(st: &WeekState, g: &Value, need: &Activity, moves: &[Moved], trade: bool) -> Option<Now> {
    if !st.watched() {
        return None;
    }
    let gs = text(Some(g));
    let need_id = text(Some(&need.id));
    let id = |a: &Option<String>| a.clone().map_or(Value::Null, Value::from);
    let mine: Vec<&Moved> = moves.iter().filter(|m| m.g == gs).collect();
    let put = mine
        .iter()
        .copied()
        .find(|m| m.to.as_deref() == Some(need_id.as_str()))
        .or_else(|| moves.first())?;
    let moved = mine.iter().copied().find(|m| {
        m.to.is_some()
            && m.to.as_deref() != Some(need_id.as_str())
            && m.d != put.d
            && mine.iter().any(|x| x.d == put.d && x.from == m.to)
    });
    let left = moves
        .iter()
        .find(|m| trade && m.from.is_some() && m.to.is_none());
    let cell = |code, m: &Moved| {
        Now::in_day(
            code,
            m.d,
            Value::from(m.g.clone()),
            Value::from(m.b.clone()),
        )
    };
    Some(if let Some(l) = left {
        Now {
            to_activity: need.id.clone(),
            for_group: Some(g.clone()),
            ..cell("trade", l)
        }
    } else if let Some(m) = moved {
        Now {
            group: g.clone(),
            block: Value::from(m.b.clone()),
            activity: id(&m.to),
            to_activity: need.id.clone(),
            to_day: Some(m.d),
            times: Some(st.count(&gs, &need_id)),
            ..Now::of("across", 8)
        }
        .on(put.d)
    } else if put.from.is_none() {
        Now {
            activity: id(&put.to),
            ..cell("place", put)
        }
    } else {
        Now {
            activity: id(&put.from),
            to_activity: id(&put.to),
            ..cell("move", put)
        }
    })
}

/// GEN-8.31: the cells a last-resort chain left Open, kept with the group and activity they were
/// left for. A chain may also fill a cell that was Open; then one cell it left Open is that Open
/// cell moved (the same day and time block first, then the same group, else the chain's first),
/// and keeps its own reason.
fn note_trades(st: &mut WeekState, g: &Value, need: &Activity, moves: &[Moved]) {
    let opened: Vec<usize> = (0..moves.len())
        .filter(|&i| {
            moves
                .get(i)
                .is_some_and(|m| m.from.is_some() && m.to.is_none())
        })
        .collect();
    let mut moved: Vec<usize> = Vec::new();
    for f in moves.iter().filter(|m| m.from.is_none() && m.to.is_some()) {
        let free: Vec<usize> = opened
            .iter()
            .copied()
            .filter(|i| !moved.contains(i))
            .collect();
        let at = |p: &dyn Fn(&Moved) -> bool| {
            free.iter().copied().find(|&i| moves.get(i).is_some_and(p))
        };
        let pick = at(&|m| m.d == f.d && m.b == f.b)
            .or_else(|| at(&|m| m.g == f.g))
            .or_else(|| free.first().copied());
        if let Some(p) = pick {
            moved.push(p);
        }
    }
    let count = f64::from(st.count(&text(Some(g)), &text(Some(&need.id))));
    for &i in &opened {
        if moved.contains(&i) {
            continue;
        }
        if let Some(m) = moves.get(i) {
            st.search.trade_open.set(
                cell_key(&m.g, m.d, &m.b),
                Trade {
                    group_id: g.clone(),
                    activity_id: need.id.clone(),
                    count,
                },
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use crate::week_fixed::read_grid;
    use crate::week_options::draw_tie_keys;
    use serde_json::json;

    /// GEN-8.28: moves between days stop at 60,000 moves tried per build, each charged to the
    /// search's budget as it is tried. Here 30 groups are each short of 40 activities nothing
    /// may place (a weekly max of 0 is a limit): each pair tries all 60 of the group's cells, so
    /// the 1,200 pairs would try 72,000 moves; the pass stops at 60,000.
    #[test]
    fn gen_8_28_moves_between_days_stop_at_the_pass_budget() {
        let blocks: Vec<Value> = (0..12)
            .map(|i| {
                json!({ "id": format!("b{i:02}"), "startTime": format!("{:02}:00", 8 + i),
                        "endTime": format!("{:02}:45", 8 + i) })
            })
            .collect();
        let groups: Vec<Value> = (0..30)
            .map(|i| json!({ "id": format!("g{i:02}"), "name": format!("Bunk {i}") }))
            .collect();
        let ids: Vec<Value> = (0..30)
            .map(|i| json!({ "id": format!("g{i:02}") }))
            .collect();
        let row = [""; 12].join(",");
        let days: Vec<Value> = (0..5)
            .map(|d| {
                json!({ "dateValue": format!("2026-07-{:02}", 6 + d), "blocks": blocks,
                        "groups": ids, "items": [], "rows": vec![row.clone(); 30] })
            })
            .collect();
        let activities: Vec<Value> = (0..40)
            .map(|i| {
                json!({ "id": format!("a{i:02}"), "name": format!("A{i:02}"),
                        "timesPerWeekMin": 1, "timesPerWeekMax": 0 })
            })
            .collect();
        let camp = json!({ "programId": "p", "weekId": "w", "groups": groups,
                           "activities": activities, "days": days });
        let mut st = WeekState::new(&read_setup(&camp).unwrap());
        read_grid(&mut st);
        draw_tie_keys(&mut st);
        crate::week_search::start_search(&mut st);
        let before = st.search.work_left;
        let changed = move_across_days(&mut st, false);
        assert!(changed.is_empty() && st.assigned.is_empty());
        assert_eq!(before - st.search.work_left, PASS_WORK);
    }

    /// A week of `days` days, each with blocks b0 and b1, these groups (rows all Open), these
    /// activities, eligibility rows and places; ready for the search, nothing placed.
    fn week(days: usize, groups: &[&str], activities: &Value, elig: &Value) -> WeekState {
        let blocks = json!([{ "id": "b0", "startTime": "09:00", "endTime": "10:00" },
                            { "id": "b1", "startTime": "10:00", "endTime": "11:00" }]);
        let ids: Vec<Value> = groups.iter().map(|g| json!({ "id": g })).collect();
        let days: Vec<Value> = (0..days)
            .map(|d| {
                json!({ "dateValue": format!("2026-07-{:02}", 6 + d), "blocks": blocks,
                        "groups": ids, "items": [], "rows": vec![","; groups.len()] })
            })
            .collect();
        let named: Vec<Value> = groups
            .iter()
            .map(|g| json!({ "id": g, "name": g }))
            .collect();
        let camp = json!({ "programId": "p", "weekId": "w", "groups": named,
                           "activities": activities, "eligibilities": elig, "days": days,
                           "locations": [{ "id": "lake", "name": "Lake" }] });
        let mut st = WeekState::new(&read_setup(&camp).unwrap());
        read_grid(&mut st);
        draw_tie_keys(&mut st);
        crate::week_search::start_search(&mut st);
        st
    }

    fn put(st: &mut WeekState, act: &str, g: &str, d: usize, b: &str) {
        let a = st.acts[st.act_by_id(act).unwrap()].clone();
        st.place(&a, g, d, b);
    }

    fn act_index(st: &WeekState, id: &str) -> usize {
        st.search
            .acts
            .iter()
            .position(|a| a.id == json!(id))
            .unwrap()
    }

    /// What a chain changed: (group, day, block, from, to).
    type Change = (String, usize, String, Option<String>, Option<String>);

    fn changes(moves: Option<Vec<Moved>>) -> Option<Vec<Change>> {
        moves.map(|ms| {
            ms.into_iter()
                .map(|m| (m.g, m.d, m.b, m.from, m.to))
                .collect()
        })
    }

    fn change(g: &str, d: usize, b: &str, from: Option<&str>, to: Option<&str>) -> Change {
        (
            g.into(),
            d,
            b.into(),
            from.map(Into::into),
            to.map(Into::into),
        )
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
        let swim = act_index(&st, "swim");
        let (_, moves) = best_chain(&mut st, &json!("g"), swim, PAIR_WORK, false);
        assert_eq!(
            changes(moves),
            Some(vec![change("g", 1, "b0", None, Some("swim"))])
        );
    }

    /// The Lake holds one group: Swim for g there needs h's two-block Canoe out.
    fn lake_week(days: usize, extra: &Value) -> WeekState {
        let mut acts = vec![
            json!({ "id": "swim", "name": "Swim", "location": "lake", "timesPerWeekMin": 1 }),
            json!({ "id": "canoe", "name": "Canoe", "location": "lake", "length": 2 }),
        ];
        acts.extend(extra.as_array().unwrap().iter().cloned());
        let elig = json!([
            { "id": "e-swim", "activity": "swim", "group": "g" },
            { "id": "e-canoe", "activity": "canoe", "group": "h" },
            { "id": "e-arts", "activity": "arts", "group": "h" },
            { "id": "e-crafts", "activity": "crafts", "group": "g" },
            { "id": "e-games", "activity": "games", "group": "g" }
        ]);
        let mut st = week(days, &["g", "h"], &Value::Array(acts), &elig);
        put(&mut st, "canoe", "h", 0, "b0");
        st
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
        let swim = act_index(&st, "swim");
        let before = st.search.work_left;
        let (work, moves) = best_chain(&mut st, &json!("g"), swim, PAIR_WORK, true);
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
        let swim = act_index(&st, "swim");
        let (_, moves) = best_chain(&mut st, &json!("g"), swim, PAIR_WORK, true);
        assert_eq!(
            changes(moves),
            Some(vec![change("g", 1, "b0", None, Some("swim"))])
        );
    }

    /// GEN-8.31: a chain that fills an Open cell moves that cell's Open to one it empties: at the
    /// same time first, then in the same group, else the chain's first; the rest are traded.
    #[test]
    fn gen_8_31_a_moved_open_cell_prefers_the_same_group() {
        let acts = json!([{ "id": "swim", "name": "Swim", "timesPerWeekMin": 1 }]);
        let mut st = week(2, &["g", "h"], &acts, &json!([]));
        let m = |g: &str, d: usize, b: &str, from: Option<&str>, to: Option<&str>| Moved {
            g: g.into(),
            d,
            b: b.into(),
            from: from.map(Into::into),
            to: to.map(Into::into),
        };
        let moves = [
            m("h", 0, "b1", Some("swim"), None),
            m("g", 1, "b1", Some("swim"), None),
            m("g", 0, "b0", None, Some("swim")),
        ];
        let need = st.acts[0].clone();
        note_trades(&mut st, &json!("g"), &need, &moves);
        let traded: Vec<&String> = st.search.trade_open.keys().collect();
        assert_eq!(traded, ["h|0|b1"]);
    }
}
