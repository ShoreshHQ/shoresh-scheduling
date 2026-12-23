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

use std::rc::Rc;

use serde_json::Value;

use crate::js::max;
use crate::progress::Now;
use crate::week_options::{Shortfall, allowed, early_sessions, head_of, shortfall};
use crate::week_repair::Trade;
use crate::week_rules::lex_less;
use crate::week_search::{SearchMove, out_of_work};
use crate::week_state::{Act, Board, Cell, Day, Group, GroupAct, IdSet, Ledger, Period, WeekState};

// GEN-8.24, 8.28: steps of one chain, moves tried for one group and activity, and for the pass.
const CHAIN_STEPS: i64 = 4;
const PAIR_WORK: i64 = 3000;
const PASS_WORK: i64 = 60000;
/// Moves tried between pauses, so the screen keeps the tab responsive.
const PAUSE_EVERY: i64 = 200;

fn movable(st: &WeekState, k: Cell) -> bool {
    st.search.free_at.get(k).is_some() && !st.kept_keys.has(k)
}

/// The placement covering a cell.
#[derive(Debug, Clone)]
struct Placement {
    act: Act,
    group: Group,
    period: Period,
    cells: Vec<Cell>,
}

fn placement_at(st: &WeekState, k: Cell) -> Option<Placement> {
    if !st.assigned.has(k) {
        return None;
    }
    let board = &st.board;
    let head = head_of(st, k);
    let act = *st.assigned.get(head)?;
    let cut = board.cut(head);
    let covered = board.covers(act, cut.period);
    Some(Placement {
        act,
        group: cut.group,
        period: cut.period,
        cells: covered.map(|p| board.cell(cut.group, p)).collect(),
    })
}

/// Whether the group is short of its minimum of act (after a session was taken out).
fn needs(st: &WeekState, g: Group, a: Act) -> bool {
    st.board.is_for(a, g) && f64::from(st.count(g, a)) < st.board.act(a).min
}

/// The day's free cells nothing is in.
fn open_on(st: &WeekState, d: Day) -> usize {
    let free = st.search.free_by_day.get(d).iter();
    free.filter(|s| !st.assigned.has(s.cell)).count()
}

fn short_of(st: &WeekState, groups: &[Group]) -> Shortfall {
    shortfall(st, groups.iter().copied())
}

fn total(short: &Shortfall) -> f64 {
    short.iter().fold(0.0, |n, (_, missing)| n + missing)
}

/// Sessions over a weekly max, for these groups.
fn over_max(st: &WeekState, groups: &[Group]) -> f64 {
    let mut n = 0.0;
    for &g in groups {
        for a in st.board.acts() {
            if let Some(most) = st.board.act(a).max {
                n += max(0.0, f64::from(st.count(g, a)) - most);
            }
        }
    }
    n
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
    let days: Vec<Day> = st.board.week_days().collect();
    let mut n = 0.0;
    for &g in groups {
        for a in st.board.acts() {
            for (x, y) in days.iter().zip(days.iter().skip(1)) {
                if st.on_day(g, *x, a) && st.on_day(g, *y, a) {
                    n += 1.0;
                }
            }
        }
    }
    n
}

/// One step of a chain, kept so it can be undone or replayed.
#[derive(Debug, Clone, Copy)]
struct Step {
    act: Act,
    group: Group,
    period: Period,
    placed: bool,
}

/// What a chain must still do: put a session back for a group, or refill a cell.
#[derive(Debug, Clone, Copy)]
enum Task {
    Place(Act, Group),
    Fill(Cell),
}

/// A start for the activity: its first period and its cells.
struct Start {
    period: Period,
    cells: Vec<Cell>,
}

/// The search for one group and activity (`bestChain`).
struct Chain {
    board: Rc<Board>,
    g0: Group,
    budget: i64,
    trade: bool,
    journal: Vec<Step>,
    groups: Vec<Group>,
    before: Shortfall,
    before_total: f64,
    empty_before: i64,
    open_before: Vec<(Day, usize)>,
    work: i64,
    best: Option<(Vec<f64>, Vec<Step>)>,
}

impl Chain {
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

    fn do_place(&mut self, st: &mut WeekState, act: Act, group: Group, period: Period) {
        st.place(act, group, period);
        self.journal.push(Step {
            act,
            group,
            period,
            placed: true,
        });
    }

    fn do_unplace(&mut self, st: &mut WeekState, p: &Placement) {
        st.unplace(p.act, p.group, p.period);
        self.journal.push(Step {
            act: p.act,
            group: p.group,
            period: p.period,
            placed: false,
        });
    }

    fn undo_to(&mut self, st: &mut WeekState, mark: usize) {
        while self.journal.len() > mark {
            let Some(j) = self.journal.pop() else {
                break;
            };
            if j.placed {
                st.unplace(j.act, j.group, j.period);
            } else {
                st.place(j.act, j.group, j.period);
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
            let changed = |d: Day| {
                let mut steps = self.journal.iter();
                steps.any(|j| self.board.day_of(j.period) == d)
            };
            let mut before = self.open_before.iter();
            if before.any(|&(d, had)| changed(d) && open_on(st, d) > had) {
                return;
            }
        }
        let now = short_of(st, &self.groups);
        let mut now_total = self.before_total;
        for &g in &self.groups {
            for (k, missing) in self.before.iter() {
                if self.board.is_of_group(k, g) {
                    now_total -= missing;
                }
            }
        }
        now_total += total(&now);
        if now_total >= self.before_total || opened as f64 > self.before_total - now_total {
            return;
        }
        if now.iter().any(|(k, missing)| missing > self.before.of(k)) {
            return;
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
            Task::Fill(k) => self.fill(st, k, rest, steps),
            Task::Place(a, g) => {
                if steps > 0 {
                    self.place(st, a, g, rest, steps - 1);
                }
            }
        }
    }

    /// An emptied cell gets any one-block activity allowed for its group there.
    fn fill(&mut self, st: &mut WeekState, k: Cell, rest: Vec<Task>, steps: i64) {
        if st.assigned.has(k) {
            self.run(st, rest, steps);
            return;
        }
        let board = Rc::clone(&self.board);
        let cut = board.cut(k);
        let (g, p) = (cut.group, cut.period);
        let mut any = false;
        for a in board.acts() {
            if self.spent(st) {
                return;
            }
            if !board.is_for(a, g) {
                continue;
            }
            // The last resort leaves a cell Open only when nothing allowed is left for its group
            // there, a longer activity starting there included.
            if board.length(a) != 1 {
                if self.trade && !any {
                    self.tried(st);
                    any = allowed(st, a, g, p).is_some();
                }
                continue;
            }
            self.tried(st);
            if allowed(st, a, g, p).is_some() {
                any = true;
                let mark = self.journal.len();
                self.do_place(st, a, g, p);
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
    fn starts(st: &WeekState, a: Act, g: Group) -> Vec<Start> {
        let board = &st.board;
        let mut out = Vec::new();
        for d in board.week_days().filter(|&d| !st.on_day(g, d, a)) {
            for periods in board.periods_of(d).windows(board.length(a)) {
                let cells: Vec<Cell> = periods.iter().map(|&p| board.cell(g, p)).collect();
                if let Some(&period) = periods.first()
                    && cells.iter().all(|&k| movable(st, k))
                {
                    out.push(Start { period, cells });
                }
            }
        }
        out
    }

    fn place(&mut self, st: &mut WeekState, a: Act, g: Group, rest: Vec<Task>, steps: i64) {
        for s in Self::starts(st, a, g) {
            if self.spent(st) {
                return;
            }
            self.tried(st);
            let mark = self.journal.len();
            // Take out what is in the cells (whole placements; one reaching a kept cell can't move).
            let mut out: Vec<Placement> = Vec::new();
            let mut ok = true;
            for &k in &s.cells {
                let Some(p) = placement_at(st, k) else {
                    continue;
                };
                if !p.cells.iter().all(|&x| movable(st, x)) || p.act == a {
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
                    let beyond = p.cells.iter().filter(|x| !s.cells.contains(x));
                    more.extend(beyond.map(|&x| Task::Fill(x)));
                    if needs(st, g, p.act) {
                        more.push(Task::Place(p.act, g));
                    }
                }
                more.extend(&rest);
                if allowed(st, a, g, s.period).is_some() {
                    self.do_place(st, a, g, s.period);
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
        a: Act,
        g: Group,
        s: &Start,
        rest: Vec<Task>,
        steps: i64,
    ) {
        let board = Rc::clone(&self.board);
        let day = board.day_of(s.period);
        let mut seen: IdSet<Cell> = IdSet::default();
        for h in board.grid_groups().filter(|&h| h != g) {
            for &k in &s.cells {
                let there = board.period_on(day, board.cut(k).period);
                let Some(p) = there.and_then(|p| placement_at(st, board.cell(h, p))) else {
                    continue;
                };
                let Some(&first) = p.cells.first() else {
                    continue;
                };
                if seen.has(first) {
                    continue;
                }
                seen.insert(first);
                let place = board.place_of(a);
                let shares_place = place.is_some() && board.place_of(p.act) == place;
                if p.act != a && !shares_place {
                    continue;
                }
                if !p.cells.iter().all(|&x| movable(st, x)) || self.spent(st) {
                    continue;
                }
                self.tried(st);
                let mark = self.journal.len();
                self.do_unplace(st, &p);
                if allowed(st, a, g, s.period).is_some() {
                    self.do_place(st, a, g, s.period);
                    let had_h = self.groups.contains(&h);
                    if !had_h {
                        self.groups.push(h);
                    }
                    let mut more: Vec<Task> = p.cells.iter().map(|&x| Task::Fill(x)).collect();
                    if needs(st, h, p.act) {
                        more.push(Task::Place(p.act, h));
                    }
                    more.extend(&rest);
                    self.run(st, more, steps - 1);
                    if !had_h {
                        self.groups.retain(|x| *x != h);
                    }
                }
                self.undo_to(st, mark);
            }
        }
    }
}

/// A cell a kept chain changed: what it held and what it holds now.
#[derive(Debug, Clone, Copy)]
struct Moved {
    cell: Cell,
    from: Option<Act>,
    to: Option<Act>,
}

/// GEN-8.24 to 8.27, 8.29, 8.30: every chain up to [`CHAIN_STEPS`] for one group and activity, the
/// best put in. Returns the work done and the cells it changed (None: no chain, week unchanged).
fn best_chain(
    st: &mut WeekState,
    g0: Group,
    need: Act,
    budget: i64,
    trade: bool,
) -> (i64, Option<Vec<Moved>>) {
    let board = Rc::clone(&st.board);
    let before = shortfall(st, board.grid_groups());
    let mut chain = Chain {
        board: Rc::clone(&board),
        g0,
        budget,
        trade,
        journal: Vec::new(),
        groups: vec![g0],
        before_total: total(&before),
        before,
        empty_before: st.empty_cells,
        open_before: board.week_days().map(|d| (d, open_on(st, d))).collect(),
        work: 0,
        best: None,
    };
    chain.run(st, vec![Task::Place(need, g0)], CHAIN_STEPS);
    let work = chain.work;
    let Some((_, journal)) = chain.best else {
        return (work, None);
    };
    // Put the best chain in, and say each cell it changed.
    let mut was: Ledger<Cell, Option<Act>> = Ledger::default();
    for j in &journal {
        for p in board.covers(j.act, j.period) {
            let k = board.cell(j.group, p);
            if !was.has(k) {
                was.set(k, st.assigned.get(k).copied());
            }
        }
        if j.placed {
            st.place(j.act, j.group, j.period);
        } else {
            st.unplace(j.act, j.group, j.period);
        }
    }
    let mut moves = Vec::new();
    for (cell, &from) in was.iter() {
        let to = st.assigned.get(cell).copied();
        if from != to && !st.span_tails.has(cell) {
            moves.push(Moved { cell, from, to });
        }
    }
    (work, Some(moves))
}

/// GEN-8.24, 8.29: the pass over every group, in the build's order, and every activity it is
/// short of, in setup's order; each kept chain is applied and recorded (why "minimum"). A group
/// and activity no chain helps is not tried again. Returns the days a chain changed.
pub fn move_across_days(st: &mut WeekState, trade: bool) -> IdSet<Day> {
    let board = Rc::clone(&st.board);
    let mut changed = IdSet::default();
    let mut left = PASS_WORK;
    let mut tried: IdSet<GroupAct> = IdSet::default();
    for g in board.grid_groups() {
        let mut helped = true;
        while helped && left > 0 && !out_of_work(st) {
            helped = false;
            for need in board.acts() {
                let pair = board.group_act(g, need);
                if tried.has(pair) || !needs(st, g, need) {
                    continue;
                }
                if left <= 0 || out_of_work(st) {
                    break;
                }
                st.tell(|b| Now {
                    group: b.group_id(g).clone(),
                    activity: b.act(need).id.clone(),
                    ..Now::of("short", 8)
                });
                st.pause();
                let (work, moves) = best_chain(st, g, need, PAIR_WORK.min(left), trade);
                left -= work;
                let Some(moves) = moves else {
                    tried.insert(pair);
                    continue;
                };
                changed.extend(moves.iter().map(|m| day_of(&board, m)));
                if trade {
                    note_trades(st, g, need, &moves);
                }
                let now = told(st, g, need, &moves, trade);
                for Moved { cell, from, to } in moves {
                    st.search.moves.push(SearchMove {
                        cell,
                        from,
                        to,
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

/// The changed cell's day, as its key reads back.
fn day_of(board: &Board, m: &Moved) -> Day {
    board.day_of(board.cut(m.cell).period)
}

/// What the screen is told of a kept chain (`tellAndRecord`): the cell a last resort left Open
/// for the group (`trade`); else one of the group's activities moved from one day to another, so
/// it gets `need` once more (`across`); else the cell `need` went into (`place`, `move`). None when
/// nobody watches.
fn told(st: &WeekState, g: Group, need: Act, moves: &[Moved], trade: bool) -> Option<Now> {
    if !st.watched() {
        return None;
    }
    let board = &st.board;
    let (needed, needed_id) = (Some(board.named_act(need)), &board.act(need).id);
    let group = board.group_text(g);
    let day = |m: &Moved| day_of(board, m);
    let mine: Vec<&Moved> = moves
        .iter()
        .filter(|m| board.group_text(board.cut(m.cell).group) == group)
        .collect();
    let put = mine
        .iter()
        .copied()
        .find(|m| m.to == needed)
        .or_else(|| moves.first())?;
    let moved = mine.iter().copied().find(|m| {
        m.to.is_some()
            && m.to != needed
            && day(m) != day(put)
            && mine.iter().any(|x| day(x) == day(put) && x.from == m.to)
    });
    let left = moves
        .iter()
        .find(|m| trade && m.from.is_some() && m.to.is_none());
    let block = |m: &Moved| Value::from(board.block(board.cut(m.cell).period));
    let cell = |code, m: &Moved| {
        let group = Value::from(board.group_text(board.cut(m.cell).group));
        Now::in_day(code, board.day_number(day(m)), group, block(m))
    };
    Some(if let Some(l) = left {
        Now {
            to_activity: needed_id.clone(),
            for_group: Some(board.group_id(g).clone()),
            ..cell("trade", l)
        }
    } else if let Some(m) = moved {
        Now {
            group: board.group_id(g).clone(),
            block: block(m),
            activity: board.text_of(m.to),
            to_activity: needed_id.clone(),
            to_day: Some(board.day_number(day(m))),
            times: Some(st.count(g, need)),
            ..Now::of("across", 8)
        }
        .on(board.day_number(day(put)))
    } else if put.from.is_none() {
        Now {
            activity: board.text_of(put.to),
            ..cell("place", put)
        }
    } else {
        Now {
            activity: board.text_of(put.from),
            to_activity: board.text_of(put.to),
            ..cell("move", put)
        }
    })
}

/// GEN-8.31: the cells a last-resort chain left Open, kept with the group and activity they were
/// left for. A chain may also fill a cell that was Open; then one cell it left Open is that Open
/// cell moved (the same day and time block first, then the same group, else the chain's first),
/// and keeps its own reason.
fn note_trades(st: &mut WeekState, group: Group, act: Act, moves: &[Moved]) {
    let board = Rc::clone(&st.board);
    let cut = |m: &Moved| board.cut(m.cell);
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
        let pick = at(&|m| cut(m).period == cut(f).period)
            .or_else(|| at(&|m| cut(m).group == cut(f).group))
            .or_else(|| free.first().copied());
        if let Some(p) = pick {
            moved.push(p);
        }
    }
    let count = f64::from(st.count(group, act));
    for &i in &opened {
        if moved.contains(&i) {
            continue;
        }
        if let Some(m) = moves.get(i) {
            let left = board.cell(cut(m).group, cut(m).period);
            let trade = Trade { group, act, count };
            st.search.trade_open.set(left, trade);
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
        assert!(st.board.week_days().all(|d| !changed.has(d)));
        assert!(st.assigned.is_empty());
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
        st.place(st.act_id(act), st.group_id(g), st.period_id(d, b));
    }

    /// The best chain giving g one more Swim: its work, and each cell it changed (key, from, to).
    fn swim_chain(st: &mut WeekState, trade: bool) -> (i64, Option<Vec<[String; 3]>>) {
        let (g, swim) = (st.group_id("g"), st.act_id("swim"));
        let (work, moves) = best_chain(st, g, swim, PAIR_WORK, trade);
        let held = |a: Option<Act>| a.map_or("Open", |a| st.board.act_text(a)).to_owned();
        let change = |m: Moved| [st.board.cell_text(m.cell), held(m.from), held(m.to)];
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

    /// GEN-8.31: a chain that fills an Open cell moves that cell's Open to one it empties: at the
    /// same time first, then in the same group, else the chain's first; the rest are traded.
    #[test]
    fn gen_8_31_a_moved_open_cell_prefers_the_same_group() {
        let acts = json!([{ "id": "swim", "name": "Swim", "timesPerWeekMin": 1 }]);
        let mut st = week(2, &["g", "h"], &acts, &json!([]));
        let (g, swim) = (st.group_id("g"), st.act_id("swim"));
        let m = |cell: Cell, from: Option<Act>, to: Option<Act>| Moved { cell, from, to };
        let moves = [
            m(st.cell_id("h", 0, "b1"), Some(swim), None),
            m(st.cell_id("g", 1, "b1"), Some(swim), None),
            m(st.cell_id("g", 0, "b0"), None, Some(swim)),
        ];
        note_trades(&mut st, g, swim, &moves);
        let traded: Vec<Cell> = st.search.trade_open.keys().collect();
        assert_eq!(traded, [st.cell_id("h", 0, "b1")]);
    }
}
