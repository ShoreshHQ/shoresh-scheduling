//! Step 8 of the protocol, part 1 (`docs/engine/protocol.md`, GEN-8.1 to 8.8; `weekRepair.js`):
//! search before giving up, with the desktop's three repairs. They run after the rounds (steps
//! 4-6) and before never-blank (step 7), on purpose, while cells are still empty and cheap to move
//! ("How the passes depend on each other"):
//!
//! - Repair 1, [`repair`] (GEN-8.1): an empty cell is filled directly, or by lifting one placement
//!   (same group or same period) and refilling it, up to 3 deep, 300 lifts per cell. A tight week
//!   was left with blank cells a short reshuffle fills (desktop audit #20).
//! - Repair 2, [`min_repair`] (GEN-8.2 to 8.4): a group short of a weekly minimum gets one more
//!   session by an ejection chain, up to 3 deep; multi-block placements are lifted only when that
//!   fails, on their own budget. Generate filled every cell but left activities under their
//!   minimum (Greg's owner rule; desktop scorecard, 462 of 1,000 weeks without it). The chain may
//!   leave a cell for never-blank (GEN-8.4), so that build is weighed against a strict one.
//! - Repair 3, [`fill_repair`] (GEN-8.6): a cell blocked only by an activity's own session
//!   elsewhere moves that session in and refills the cell it left, up to 4 deep.
//!
//! Every step that doesn't end whole is undone (GEN-8.7); kept cells never move; only single-block
//! generated placements move, except repair 2's span lift. The work is bounded by fixed budgets
//! (GEN-8.8), counted exactly as JavaScript counts them (post-decrement, `||` short-circuit), so
//! the same camp stops at the same place on every machine.

use std::rc::Rc;

use serde_json::Value;

use crate::js::compare_by;
use crate::progress::Now;
use crate::week_options::{blocked_by, can_place};
use crate::week_rules::{priority_rank, rule};
use crate::week_state::{Act, Board, Cell, Group, IdSet, Ledger, Period, Slot, Table, WeekState};

/// GEN-8.1: repair 1's depth and lifts per cell (the desktop's limits).
const REPAIR_DEPTH: i64 = 3;
const REPAIR_LIFTS_PER_CELL: i64 = 300;
/// GEN-8.3: repair 2's depth, its span lift's own work, and its budget per chain.
const MIN_REPAIR_DEPTH: i64 = 3;
const SPAN_LIFT_WORK: i64 = 5000;
const MIN_REPAIR_BUDGET: i64 = 1500;
/// GEN-8.6: repair 3's depth.
const FILL_REPAIR_DEPTH: i64 = 4;

/// One move a chain made, to undo: the activity, where it starts, and whether it was placed (else
/// lifted).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Move {
    act: Act,
    group: Group,
    period: Period,
    placed: bool,
}

/// A cell a kept minimum-repair chain left Open in another group's row (GEN-8.31): the group
/// that gained, its activity, and how many it had then.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Trade {
    /// The group that gained.
    pub group: Group,
    /// The activity it gained.
    pub act: Act,
    /// The group's count of it then.
    pub count: f64,
}

/// The repairs' budgets and bookkeeping (`weekRepair.js` startRepairs).
#[derive(Debug, Clone, Default)]
pub struct Repairs {
    /// Repairs 2 and 3's work per pass: 20,000 and 200 more per cell to fill.
    pub work_per_pass: i64,
    /// The work left in this pass.
    pub work_left: i64,
    /// The budget of the chain being tried.
    pub min_budget: i64,
    /// Repair 1's lifts left for the cell being filled.
    pub lift_budget: i64,
    /// Repairs 2 and 3's journal: a chain that doesn't end whole is rolled back.
    journal: Vec<Move>,
    /// Cells the chain being tried left Open for never-blank, with the journal's length then.
    left: Vec<(Cell, usize)>,
    /// Cells a kept chain left Open in another group's row (GEN-8.31).
    pub trade: Ledger<Cell, Trade>,
    /// The move repair 3 made last (`lastMove`): the activity, the cell it left, and what kept it
    /// out. Only for the screen; never read by the build.
    last_move: Option<(Act, Slot, Option<&'static str>)>,
}

/// Step 3's part (`week.js` startRepairs): the budgets, once the grid is read; they scale with
/// the cells to fill.
pub fn start_repairs(st: &mut WeekState) {
    #[allow(clippy::cast_possible_wrap)]
    let cells = st.open_slots.len() as i64;
    st.repairs = Repairs {
        work_per_pass: 20000 + 200 * cells,
        work_left: 20000 + 200 * cells,
        ..Repairs::default()
    };
}

/// What every repair reads: the board, and each cell to fill by its cell.
struct Ctx {
    board: Rc<Board>,
    slot_at: Table<Cell, Option<Slot>>,
}

impl Ctx {
    fn new(st: &WeekState) -> Self {
        Self {
            board: Rc::clone(&st.board),
            slot_at: st.board.by_cell(&st.open_slots),
        }
    }

    /// Whether it is a cell to fill (`openSlotByKey.has(k)`).
    fn is_slot(&self, k: Cell) -> bool {
        self.slot_at.get(k).is_some()
    }
}

/// `getCount`, as a number.
fn count(st: &WeekState, g: Group, a: Act) -> f64 {
    f64::from(st.count(g, a))
}

/// Whether the cell holds this activity (`st.assigned.get(k) === act.id`).
fn holds(st: &WeekState, k: Cell, a: Act) -> bool {
    st.assigned.get(k) == Some(&st.board.named_act(a))
}

/// GEN-8.8: `st.minRepairBudget-- <= 0 || st.repairWorkLeft-- <= 0`, each spent as it is read.
fn spent(st: &mut WeekState) -> bool {
    let r = &mut st.repairs;
    let budget = r.min_budget;
    r.min_budget -= 1;
    if budget <= 0 {
        return true;
    }
    let work = r.work_left;
    r.work_left -= 1;
    work <= 0
}

/// The activities that fit a cell cleanly, high priority first, then the one the group has had
/// least (`fits`): each set up for the group is checked, in settings order.
fn fits(st: &mut WeekState, cx: &Ctx, s: &Slot) -> Vec<Act> {
    let mut out: Vec<Act> = Vec::new();
    for &a in cx.board.eligible(s.group) {
        if can_place(st, a, s.group, s.period) {
            out.push(a);
        }
    }
    sort_by_rank(st, s.group, &mut out);
    out
}

/// High priority first, then the one the group has had least (a stable sort, as JavaScript's).
fn sort_by_rank(st: &WeekState, g: Group, list: &mut [Act]) {
    let rank = |a: Act| f64::from(priority_rank(st.board.act(a).priority));
    list.sort_by(|&x, &y| compare_by(&[rank(x) - rank(y), count(st, g, x) - count(st, g, y)]));
}

/// GEN-8.1, repair 1 (`tryFill`): fill a stranded cell directly, or lift one placement in its
/// way (same group, or same period), fill the cell and refill the lifted cell, up to `depth`
/// deep. Every step that doesn't end filled is undone; nothing is lifted to its weekly minimum
/// or below (GEN-8.2).
fn try_fill(st: &mut WeekState, cx: &Ctx, u: &Slot, depth: i64, held: &mut IdSet<Cell>) -> bool {
    if st.assigned.has(u.cell) {
        return true;
    }
    if let Some(&direct) = fits(st, cx, u).first() {
        st.place(direct, u.group, u.period);
        return true;
    }
    if depth == 0 {
        return false;
    }
    held.insert(u.cell);
    for i in 0..st.open_slots.len() {
        if st.repairs.lift_budget <= 0 {
            break;
        }
        let Some(s) = st.open_slots.get(i).copied() else {
            continue;
        };
        if held.has(s.cell) || st.span_tails.has(s.cell) {
            continue;
        }
        if s.group != u.group && s.period != u.period {
            continue;
        }
        let Some(&lifted) = st.assigned.get(s.cell) else {
            continue;
        };
        if cx.board.length(lifted) != 1 || count(st, s.group, lifted) <= cx.board.act(lifted).min {
            continue;
        }
        st.repairs.lift_budget -= 1;
        st.unplace(lifted, s.group, s.period);
        for a in fits(st, cx, u) {
            st.place(a, u.group, u.period);
            if try_fill(st, cx, &s, depth - 1, held) {
                held.remove(u.cell);
                return true;
            }
            st.unplace(a, u.group, u.period);
        }
        st.place(lifted, s.group, s.period);
    }
    held.remove(u.cell);
    false
}

/// GEN-8.1: repair 1 over every empty cell, sweep after sweep while one fills (each productive
/// sweep fills a cell, so as many sweeps as cells always suffice; the cap is a guard). Stops when
/// the run's work is spent.
pub fn repair(st: &mut WeekState) {
    let cx = Ctx::new(st);
    let mut filled = true;
    let mut sweep = 0;
    while filled && sweep <= st.open_slots.len() {
        filled = false;
        for i in 0..st.open_slots.len() {
            let Some(u) = st.open_slots.get(i).copied() else {
                continue;
            };
            if st.assigned.has(u.cell) {
                continue;
            }
            if st.out_of_run_work() {
                return;
            }
            st.tell(|b| Now::at_cell(b, "fill", 8, &u, Value::Null, Value::Null));
            st.pause();
            st.repairs.lift_budget = REPAIR_LIFTS_PER_CELL;
            if try_fill(st, &cx, &u, REPAIR_DEPTH, &mut IdSet::default()) {
                filled = true;
            }
        }
        sweep += 1;
    }
}

fn j_place(st: &mut WeekState, act: Act, group: Group, period: Period) {
    st.place(act, group, period);
    st.repairs.journal.push(Move {
        act,
        group,
        period,
        placed: true,
    });
}

fn j_unplace(st: &mut WeekState, act: Act, group: Group, period: Period) {
    st.unplace(act, group, period);
    st.repairs.journal.push(Move {
        act,
        group,
        period,
        placed: false,
    });
}

/// GEN-8.7: undo the journal back to `mark`, and drop the cells left Open since.
fn rollback(st: &mut WeekState, mark: usize) {
    if !st.repairs.left.is_empty() {
        st.repairs.left.retain(|(_, at)| *at <= mark);
    }
    while st.repairs.journal.len() > mark {
        let Some(m) = st.repairs.journal.pop() else {
            break;
        };
        if m.placed {
            st.unplace(m.act, m.group, m.period);
        } else {
            st.place(m.act, m.group, m.period);
        }
    }
}

/// GEN-8.7: only generated single-block placements move, never a kept cell (not a cell to fill).
fn movable(st: &WeekState, cx: &Ctx, k: Cell) -> bool {
    cx.is_slot(k)
        && !st.span_tails.has(k)
        && st.assigned.get(k).is_some_and(|&a| cx.board.length(a) == 1)
}

/// The head cell of the multi-block placement covering k (k itself when it isn't a tail).
fn span_head(st: &WeekState, k: Cell) -> Option<Cell> {
    if !st.span_tails.has(k) {
        return Some(k);
    }
    let board = &st.board;
    let cut = board.cut(k);
    let before = board
        .periods_of(cut.day?)
        .get(..board.index_of(cut.period)?)?;
    for &p in before.iter().rev() {
        let head = board.cell(cut.group, p);
        if st.assigned.get(head) != st.assigned.get(k) {
            return None;
        }
        if !st.span_tails.has(head) {
            return Some(head);
        }
    }
    None
}

/// GEN-8.3: the head of a generated multi-block placement covering k, which the span lift may move.
fn movable_span_head(st: &WeekState, cx: &Ctx, k: Cell) -> Option<Cell> {
    if !st.assigned.has(k) {
        return None;
    }
    let head = span_head(st, k)?;
    let a = *st.assigned.get(head)?;
    (cx.is_slot(head) && cx.board.length(a) > 1).then_some(head)
}

/// Every cell of the placement whose head this is.
fn span_cells(st: &WeekState, head: Cell) -> Vec<Cell> {
    let board = &st.board;
    let cut = board.cut(head);
    match st.assigned.get(head) {
        Some(&a) if cut.day.is_some() => board
            .covers(a, cut.period)
            .map(|p| board.cell(cut.group, p))
            .collect(),
        _ => Vec::new(),
    }
}

/// A cell a chain empties: refilled with what fits, or (lenient, GEN-8.4) left Open for
/// never-blank; false when neither.
fn refill(st: &mut WeekState, cx: &Ctx, k: Cell, v: Option<Slot>, lenient: bool) -> bool {
    let fill = v.and_then(|v| Some((*fits(st, cx, &v).first()?, v)));
    if let Some((fill, v)) = fill {
        j_place(st, fill, v.group, v.period);
        true
    } else if lenient {
        st.left_for_never_blank = true;
        let at = st.repairs.journal.len();
        st.repairs.left.push((k, at));
        true
    } else {
        false
    }
}

#[cfg(test)]
thread_local! {
    /// Tests only: how often a strict chain couldn't refill a cell it emptied, by where (the
    /// span lift's vacated cells, the moved peers' cells).
    static REFUSED: std::cell::Cell<[u32; 2]> = const { std::cell::Cell::new([0, 0]) };
}

/// Tests only: notes a refill that failed at `site` (0 vacated, 1 a moved peer's cell).
#[cfg_attr(not(test), allow(unused_variables))]
fn note_refill(site: usize, ok: bool) {
    #[cfg(test)]
    if !ok {
        REFUSED.with(|r| {
            let mut n = r.get();
            if let Some(x) = n.get_mut(site) {
                *x += 1;
            }
            r.set(n);
        });
    }
}

/// How a chain may go (`raise`'s last four arguments).
#[derive(Clone, Copy)]
struct Chain {
    /// GEN-8.3: it may lift a whole multi-block placement.
    lift_spans: bool,
    /// GEN-8.4: a cell it empties may stay Open for never-blank.
    lenient: bool,
    /// The most Open cells the whole chain may leave (checked at the top only).
    limit: Option<i64>,
}

/// GEN-8.3, repair 2 (`raise`): one more session of `act` for a group short of its weekly
/// minimum, by an ejection chain: lift what sits in the cells it needs, place it, re-place
/// anything left short, up to `depth` deep.
#[allow(clippy::too_many_lines)]
fn raise(
    st: &mut WeekState,
    cx: &Ctx,
    act: Act,
    group: Group,
    depth: i64,
    held: &IdSet<Cell>,
    chain: Chain,
) -> bool {
    let min = cx.board.act(act).min;
    for hi in st.open_slots_by_group.get(group).clone() {
        if spent(st) {
            return false;
        }
        let Some(head) = st.open_slots.get(hi).copied() else {
            continue;
        };
        if !cx.board.is_for(act, group) {
            continue;
        }
        let cells: Vec<Cell> = cx
            .board
            .covers(act, head.period)
            .map(|p| cx.board.cell(group, p))
            .collect();
        if !cx.board.fits_day(act, head.period)
            || cells.iter().any(|&k| held.has(k) || !cx.is_slot(k))
        {
            continue;
        }
        let mut span_heads: Vec<Cell> = Vec::new();
        let mut blocked = false;
        for &k in &cells {
            if !st.assigned.has(k) || movable(st, cx, k) {
                if holds(st, k, act) {
                    blocked = true;
                }
                continue;
            }
            let span = if chain.lift_spans {
                movable_span_head(st, cx, k)
            } else {
                None
            };
            let Some(span) = span else {
                blocked = true;
                break;
            };
            if holds(st, span, act) || span_cells(st, span).iter().any(|&x| held.has(x)) {
                blocked = true;
                break;
            }
            if !span_heads.contains(&span) {
                span_heads.push(span);
            }
        }
        if blocked {
            continue;
        }
        let mark = st.repairs.journal.len();
        let mut lifted: Vec<Act> = Vec::new();
        let mut vacated: Vec<Cell> = Vec::new();
        // Whole multi-block placements first, then what is left in the cells.
        for (i, &k) in span_heads.iter().chain(&cells).enumerate() {
            let Some(&l) = st.assigned.get(k) else {
                continue;
            };
            if i < span_heads.len() {
                vacated.extend(span_cells(st, k).iter().filter(|x| !cells.contains(x)));
            }
            if let Some(s) = *cx.slot_at.get(k) {
                j_unplace(st, l, s.group, s.period);
            }
            lifted.push(l);
        }
        let mut next_held = held.clone();
        next_held.extend(cells.iter().copied());
        let mut moved: Vec<Slot> = Vec::new();
        if blocked_by(st, act, group, head.period) == Some(rule::GROUPS_AT_ONCE) && depth > 0 {
            for pi in st.open_slots_by_period.get(head.period).clone() {
                let Some(peer) = st.open_slots.get(pi).copied() else {
                    continue;
                };
                if peer.group == group
                    || !holds(st, peer.cell, act)
                    || !movable(st, cx, peer.cell)
                    || held.has(peer.cell)
                {
                    continue;
                }
                j_unplace(st, act, peer.group, peer.period);
                moved.push(peer);
                next_held.insert(peer.cell);
                if can_place(st, act, group, head.period) {
                    break;
                }
            }
        }
        if can_place(st, act, group, head.period) {
            j_place(st, act, group, head.period);
            let mut ok = true;
            for &l in &lifted {
                if count(st, group, l) >= cx.board.act(l).min {
                    continue;
                }
                let deeper = Chain {
                    limit: None,
                    ..chain
                };
                if depth == 0 || !raise(st, cx, l, group, depth - 1, &next_held, deeper) {
                    ok = false;
                    break;
                }
            }
            for &x in &vacated {
                if !ok {
                    break;
                }
                if st.assigned.has(x) {
                    continue;
                }
                ok = refill(st, cx, x, *cx.slot_at.get(x), chain.lenient);
                note_refill(0, ok);
            }
            for peer in &moved {
                if !ok {
                    break;
                }
                if count(st, peer.group, act) >= min {
                    continue;
                }
                let deeper = Chain {
                    limit: None,
                    ..chain
                };
                if !raise(st, cx, act, peer.group, depth - 1, &next_held, deeper) {
                    ok = false;
                }
            }
            for peer in &moved {
                if !ok {
                    break;
                }
                if st.assigned.has(peer.cell) {
                    continue;
                }
                ok = refill(st, cx, peer.cell, Some(*peer), chain.lenient);
                note_refill(1, ok);
            }
            if ok && chain.limit.is_none_or(|limit| st.empty_cells <= limit) {
                return true;
            }
        }
        rollback(st, mark);
    }
    false
}

/// GEN-8.6, repair 3 (`fillCell`): an empty cell every fitting activity is kept out of by one of
/// its own sessions (already on that day, at its weekly max, or another group holds its last
/// seat): move that session into the cell and fill the cell it left, up to `depth` steps.
fn fill_cell(st: &mut WeekState, cx: &Ctx, u: &Slot, depth: i64, held: &mut IdSet<Cell>) -> bool {
    if st.assigned.has(u.cell) {
        return true;
    }
    if let Some(&direct) = fits(st, cx, u).first() {
        j_place(st, direct, u.group, u.period);
        return true;
    }
    if depth == 0 {
        return false;
    }
    held.insert(u.cell);
    let own = cx.board.eligible(u.group).iter().copied();
    let mut candidates: Vec<Act> = own.filter(|&a| cx.board.length(a) == 1).collect();
    sort_by_rank(st, u.group, &mut candidates);
    for act in candidates {
        if spent(st) {
            break;
        }
        let blocker = blocked_by(st, act, u.group, u.period);
        let pool = if blocker == Some(rule::GROUPS_AT_ONCE) {
            st.open_slots_by_period.get(u.period).clone()
        } else {
            st.open_slots_by_group.get(u.group).clone()
        };
        let mut vacates: Vec<Slot> = Vec::new();
        for si in pool {
            let Some(s) = st.open_slots.get(si) else {
                continue;
            };
            if held.has(s.cell) || !holds(st, s.cell, act) || !movable(st, cx, s.cell) {
                continue;
            }
            // The group's own session elsewhere (once a day, weekly max), or another group's in
            // this very period (groups at once).
            let own = (blocker == Some(rule::ONCE_A_DAY) || blocker == Some(rule::WEEKLY_MAX))
                && s.group == u.group;
            let seat =
                blocker == Some(rule::GROUPS_AT_ONCE) && s.group != u.group && s.period == u.period;
            if own || seat {
                vacates.push(*s);
            }
        }
        // The same day first (a stable sort).
        vacates.sort_by_key(|s| s.day != u.day);
        for vacate in vacates {
            if spent(st) {
                break;
            }
            let mark = st.repairs.journal.len();
            j_unplace(st, act, vacate.group, vacate.period);
            if can_place(st, act, u.group, u.period) {
                j_place(st, act, u.group, u.period);
                let strict = Chain {
                    lift_spans: false,
                    lenient: false,
                    limit: None,
                };
                if fill_cell(st, cx, &vacate, depth - 1, held)
                    && (count(st, vacate.group, act) >= cx.board.act(act).min
                        || raise(st, cx, act, vacate.group, depth - 1, held, strict))
                {
                    held.remove(u.cell);
                    // The move that filled the cell, for the screen (the outermost one is last).
                    if st.watched() {
                        st.repairs.last_move = Some((act, vacate, blocker));
                    }
                    return true;
                }
            }
            rollback(st, mark);
        }
    }
    held.remove(u.cell);
    false
}

/// GEN-8.6: repair 3 over every empty cell, on a fresh pass of work. Stops when the run's work is
/// spent.
pub fn fill_repair(st: &mut WeekState) {
    let cx = Ctx::new(st);
    st.repairs.work_left = st.repairs.work_per_pass;
    for i in 0..st.open_slots.len() {
        let Some(u) = st.open_slots.get(i).copied() else {
            continue;
        };
        if st.assigned.has(u.cell) {
            continue;
        }
        if st.out_of_run_work() {
            return;
        }
        let n = st.open_slots.len();
        st.part(i, n);
        st.tell(|b| Now::at_cell(b, "fill", 8, &u, Value::Null, Value::Null));
        st.pause();
        st.repairs.min_budget = MIN_REPAIR_BUDGET;
        st.repairs.journal.clear();
        st.repairs.last_move = None;
        if fill_cell(st, &cx, &u, FILL_REPAIR_DEPTH, &mut IdSet::default()) && st.watched() {
            tell_move(st, &cx, &u);
        }
    }
}

/// The move repair 3 made to fill u, told to the screen (`tellMove`): another group had the
/// activity's last seat then, so that group moved to another activity in its cell (`full`); or the
/// group's own session of it moved into u (`shift`). A cell filled directly is not told.
fn tell_move(st: &mut WeekState, cx: &Ctx, u: &Slot) {
    let Some((act, vacate, blocker)) = st.repairs.last_move else {
        return;
    };
    let id = cx.board.act(act).id.clone();
    match st.assigned.get(vacate.cell).copied() {
        Some(to) if blocker == Some(rule::GROUPS_AT_ONCE) => {
            let to = Value::from(cx.board.act_text(to));
            st.tell(|b| Now::at_cell(b, "full", 8, &vacate, id, to));
        }
        _ => st.tell(|b| Now::at_cell(b, "shift", 8, u, id, Value::Null)),
    }
    st.pause();
}

/// GEN-8.31 (`keepRepairLeft`): a kept chain's cells left Open in another group's row are
/// remembered with the group that gained and its activity, to be said as a trade if they end
/// Open. A group's own cells keep their own reason.
fn keep_repair_left(st: &mut WeekState, group: Group, act: Act) {
    let left = std::mem::take(&mut st.repairs.left);
    for (cell, _) in left {
        // `splitKey(key)[0] !== groupId`: the key's group as text against the id as read.
        if st.board.cut(cell).group != group && !st.assigned.has(cell) {
            let count = count(st, group, act);
            st.repairs.trade.set(cell, Trade { group, act, count });
        }
    }
}

/// GEN-8.3, 8.4: repair 2 for every group short of an activity's weekly minimum, activity by
/// activity in settings order, group by group in the build's order. Each pass raises the count
/// by one, so the minimum bounds the passes (a guard). Only when a chain fails may it lift a
/// multi-block placement, on its own work. Stops when the run's work is spent.
pub fn min_repair(st: &mut WeekState) {
    let cx = Ctx::new(st);
    let board = Rc::clone(&cx.board);
    // Each activity and group is a part of the bar, in turn (`minRepair` pairs).
    let pairs = (board.acts().count() * board.grid_groups().count()).max(1);
    let mut pair = 0;
    for act in board.acts() {
        let (id, min) = (&board.act(act).id, board.act(act).min);
        for group in board.grid_groups() {
            st.part(pair, pairs);
            pair += 1;
            if !board.is_for(act, group) {
                continue;
            }
            let mut pass = 0.0;
            while pass <= min && count(st, group, act) < min {
                if st.out_of_run_work() {
                    return;
                }
                st.tell(|b| Now {
                    group: b.group_id(group).clone(),
                    activity: id.clone(),
                    ..Now::of("short", 8)
                });
                st.pause();
                let lenient = st.lenient_repair;
                st.repairs.min_budget = MIN_REPAIR_BUDGET;
                st.repairs.journal.clear();
                st.repairs.left.clear();
                let first = Chain {
                    lift_spans: false,
                    lenient,
                    limit: Some(st.empty_cells),
                };
                if raise(
                    st,
                    &cx,
                    act,
                    group,
                    MIN_REPAIR_DEPTH,
                    &IdSet::default(),
                    first,
                ) {
                    keep_repair_left(st, group, act);
                    pass += 1.0;
                    continue;
                }
                st.repairs.min_budget = MIN_REPAIR_BUDGET;
                st.repairs.journal.clear();
                st.repairs.left.clear();
                let shared = st.repairs.work_left;
                st.repairs.work_left = SPAN_LIFT_WORK;
                let spans = Chain {
                    lift_spans: true,
                    lenient,
                    limit: Some(st.empty_cells),
                };
                let raised = raise(
                    st,
                    &cx,
                    act,
                    group,
                    MIN_REPAIR_DEPTH,
                    &IdSet::default(),
                    spans,
                );
                st.repairs.work_left = shared;
                if !raised {
                    break;
                }
                keep_repair_left(st, group, act);
                pass += 1.0;
            }
        }
    }
}

/// Step 8, part 1, in the order `week.js` runs it: repair 1, repair 2, repair 3, each with its
/// part of the screen's bar from `at`; once repair 2 is done it is known whether the week will be
/// built again (`settle`). Returns where the bar is after them.
pub fn run_repairs(st: &mut WeekState, at: f64) -> f64 {
    use crate::progress::share;
    st.pass(at, share::REPAIR);
    repair(st);
    let at = at + share::REPAIR;
    st.pass(at, share::MIN_REPAIR);
    min_repair(st);
    let at = at + share::MIN_REPAIR;
    st.settle();
    st.pass(at, share::FILL_REPAIR);
    fill_repair(st);
    at + share::FILL_REPAIR
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use crate::week_fixed::read_grid;
    use crate::week_options::{draw_tie_keys, read_early_goals};
    use crate::week_place::place_by_priority;
    use serde_json::json;

    /// A tight day: two groups, two blocks, Swim one group at a time with a minimum of 2, so the
    /// rounds leave work for the repairs.
    fn after_rounds() -> WeekState {
        let camp = json!({
            "programId": "p", "weekId": "w",
            "groups": [{ "id": "g1", "name": "Bunk 1" }, { "id": "g2", "name": "Bunk 2" }],
            "activities": [
                { "id": "swim", "name": "Swim", "timesPerWeekMin": 2, "groupsAtOnce": 1 },
                { "id": "arts", "name": "Arts", "groupsAtOnce": 1 }
            ],
            "days": [
                { "dateValue": "2026-07-06",
                  "blocks": [
                      { "id": "b0", "startTime": "09:00", "endTime": "10:00" },
                      { "id": "b1", "startTime": "10:00", "endTime": "11:00" }
                  ],
                  "groups": [{ "id": "g1" }, { "id": "g2" }], "items": [], "rows": [",", ","] }
            ]
        });
        let mut st = WeekState::new(&read_setup(&camp).unwrap());
        read_grid(&mut st);
        draw_tie_keys(&mut st);
        start_repairs(&mut st);
        read_early_goals(&mut st);
        place_by_priority(&mut st);
        st
    }

    /// GEN-8.8: the budgets scale with the cells to fill (20,000 and 200 a cell).
    #[test]
    fn gen_8_8_budgets_scale_with_the_cells() {
        let st = after_rounds();
        assert_eq!(st.repairs.work_per_pass, 20000 + 200 * 4);
        assert_eq!(st.repairs.work_left, st.repairs.work_per_pass);
    }

    /// One group, one day, two blocks, Swim at most once but at least twice: the rounds leave
    /// one cell empty and Bunk 1 short, so every repair has work to do.
    fn short_and_empty() -> WeekState {
        let camp = json!({
            "programId": "p", "weekId": "w",
            "groups": [{ "id": "g1", "name": "Bunk 1" }],
            "activities": [
                { "id": "swim", "name": "Swim", "timesPerWeekMin": 2, "timesPerWeekMax": 1 }
            ],
            "days": [
                { "dateValue": "2026-07-06",
                  "blocks": [
                      { "id": "b0", "startTime": "09:00", "endTime": "10:00" },
                      { "id": "b1", "startTime": "10:00", "endTime": "11:00" }
                  ],
                  "groups": [{ "id": "g1" }], "items": [], "rows": [","] }
            ]
        });
        let mut st = WeekState::new(&read_setup(&camp).unwrap());
        read_grid(&mut st);
        draw_tie_keys(&mut st);
        start_repairs(&mut st);
        read_early_goals(&mut st);
        place_by_priority(&mut st);
        assert_eq!(st.empty_cells, 1);
        st
    }

    /// GEN-8.8: each repair stops before it starts once the run's work is spent (`>=`): no rule
    /// checked, nothing moved; one unit more and it runs. (No rulebook case reaches this: it takes
    /// a camp past 40 million rule checks, too big to keep.)
    #[test]
    fn gen_8_8_each_repair_stops_when_the_run_work_is_spent() {
        let repairs: [fn(&mut WeekState); 3] = [repair, min_repair, fill_repair];
        for run in repairs {
            let mut st = short_and_empty();
            st.run_work_left = Some(st.rule_checks + st.looks_used);
            let (assigned, checks) = (st.assigned.clone(), st.rule_checks);
            run(&mut st);
            assert!(st.assigned.iter().eq(assigned.iter()));
            assert_eq!(st.rule_checks, checks);

            let mut st = short_and_empty();
            st.run_work_left = Some(st.rule_checks + st.looks_used + 1);
            let checks = st.rule_checks;
            run(&mut st);
            assert!(st.rule_checks > checks);
        }
    }

    /// GEN-8.7: random camp 54 (rulebook case properties-002) is a camp where a strict chain
    /// (repair 3's raise) moves a peer out and can't refill its cell, so the chain is undone.
    #[test]
    fn gen_8_7_camp_54_reaches_a_strict_refill_that_fails() {
        let cases: Value =
            serde_json::from_str(include_str!("../../../rulebook/cases/week/properties.json"))
                .unwrap();
        let camp = cases["cases"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["id"] == "properties-002")
            .unwrap()["camp"]
            .clone();
        REFUSED.with(|r| r.set([0, 0]));
        let model = crate::read::read_setup(&camp).unwrap();
        crate::steps::build(&model, crate::steps::RUN_WORK, false, false, &mut |_, _| {});
        let refused = REFUSED.with(std::cell::Cell::get);
        assert!(refused[1] > 0, "refused {refused:?}");
    }

    /// GEN-8.8: a chain's budget and the pass's work are each spent as JavaScript's
    /// `budget-- <= 0 || work-- <= 0` spends them: the work only while the budget lasts.
    #[test]
    fn gen_8_8_spent_counts_as_javascript() {
        let mut st = after_rounds();
        st.repairs.min_budget = 0;
        st.repairs.work_left = 5;
        assert!(spent(&mut st));
        assert_eq!((st.repairs.min_budget, st.repairs.work_left), (-1, 5));
        st.repairs.min_budget = 1;
        st.repairs.work_left = 0;
        assert!(spent(&mut st));
        assert_eq!((st.repairs.min_budget, st.repairs.work_left), (0, -1));
        st.repairs.min_budget = 1;
        st.repairs.work_left = 1;
        assert!(!spent(&mut st));
    }
}
