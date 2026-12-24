//! The search, day by day (GEN-8.10 to 8.18, 8.26): each day filled, proven, or said to be left when
//! the work ran out; then rearranged for the weekly minimums.

use std::rc::Rc;

use serde_json::Value;

use super::open::plainly_open;
use super::proofs::day_holds_most;
use super::solver::{Ask, Change, Found, Goal, Order, solve};
use super::{DayWhy, free_on, groups_on, out_of_work, start_search};
use crate::progress::Now;
use crate::week_across::move_across_days;
use crate::week_options::short_counts;
use crate::week_state::{Act, Board, Cell, Day, Slot, WeekState};

// GEN-8.17, "Step 8 budget": the most steps of a region's search, the first try at a fuller day, a
// whole day's search, and each try of the minimums pass.
const REGION_WORK: i64 = 2000;
const FIND_WORK: i64 = 20000;
const DAY_WORK: i64 = 60000;
const MINIMUM_WORK: i64 = 5000;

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

impl SearchMove {
    /// The cell's day, as its key reads back.
    pub fn day(&self, board: &Board) -> Day {
        board.day_of(board.cut(self.cell).period)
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
        let short = matches!(st.search.day_why.get(d), Some(DayWhy::MinCost(_)));
        if short || changed.has(d) {
            fill_day(st, d);
        }
    }
    // The last resort, minimums first (Greg, 2026-10-26; GEN-8.29 to 8.32): only now, with every
    // way that keeps each cell filled tried. Each day it changed is searched again.
    let traded = move_across_days(st, true);
    for d in board.week_days().filter(|&d| traded.has(d)) {
        fill_day(st, d);
    }
    st.looks_used = st.search.looks_used();
}

/// Step 8 for one day: fills what it can, then says what it found.
fn fill_day(st: &mut WeekState, d: Day) {
    st.search.set_day_why(d, None);
    let why = fill_or_prove(st, d);
    st.search.set_day_why(d, why);
}

/// None when the passes run out. Each fills at least one more cell or ends the day, so there are as
/// many as free cells; only where ids clash (two groups, or two blocks of a day, with one id) can
/// a pass better a day without filling more of it.
fn fill_or_prove(st: &mut WeekState, d: Day) -> Option<DayWhy> {
    let all: Vec<Cell> = free_on(st, d).iter().map(|s| s.cell).collect();
    for _ in 0..=all.len() {
        say_day(st, "searchDay", d);
        // A cell busy only because of a placement the search may move is still one to fill.
        let unproven: Vec<Slot> = free_on(st, d)
            .iter()
            .filter(|s| !st.assigned.has(s.cell) && !plainly_open(st, s))
            .copied()
            .collect();
        // With none, every other cell is filled and these can never be: the day holds its most.
        if unproven.is_empty() || day_holds_most(st, d) {
            return Some(DayWhy::Proven);
        }
        if fill_near(st, d, &unproven) {
            continue;
        }
        if out_of_work(st) {
            return Some(DayWhy::Unfinished);
        }
        say_day(st, "searchDay", d);
        st.pause();
        match fuller_day(st, d, &all) {
            Found::Better(moves, _) => record(st, d, &moves, "fill"),
            Found::NoBetter if !out_of_work(st) => return Some(prove(st, d, &all)),
            Found::NoBetter | Found::Unfinished => return Some(DayWhy::Unfinished),
        }
    }
    None
}

/// Searches a small region around each of these Open cells, until one can be filled.
fn fill_near(st: &mut WeekState, d: Day, open: &[Slot]) -> bool {
    for u in open {
        if out_of_work(st) {
            return false;
        }
        st.tell(|b| Now::at_cell(b, "search", 8, u, Value::Null, Value::Null));
        st.pause();
        let region = region_around(st, u);
        let found = search(st, d, &region, Goal::Fill, Order::FewestFirst, REGION_WORK);
        if let Found::Better(moves, _) = found {
            record(st, d, &moves, "fill");
            return true;
        }
    }
    false
}

/// Searches the whole day for a fuller one: the order that finds the fills leaving fewest short
/// first; when it can't settle the day, the order that proves days soonest; then fewest options
/// first throughout.
fn fuller_day(st: &mut WeekState, d: Day, all: &[Cell]) -> Found {
    let mut found = Found::Unfinished;
    for (order, budget) in [
        (Order::LongFirst, FIND_WORK),
        (Order::LongSplit, DAY_WORK),
        (Order::FewestFirst, DAY_WORK),
    ] {
        if out_of_work(st) {
            break;
        }
        found = search(st, d, all, Goal::Fill, order, budget);
        if !matches!(found, Found::Unfinished) {
            break;
        }
    }
    found
}

/// A day searched to the end keeping every minimum is proven only once the same search, minimums
/// aside, ends too; a fuller day that leaves a minimum short is GEN-8.16's.
fn prove(st: &mut WeekState, d: Day, all: &[Cell]) -> DayWhy {
    match search(st, d, all, Goal::FillAnyway, Order::LongSplit, DAY_WORK) {
        Found::Better(_, cost) => DayWhy::MinCost(cost),
        Found::NoBetter => DayWhy::Proven,
        Found::Unfinished => DayWhy::Unfinished,
    }
}

/// [`solve`], on no more than what is left of the build's work.
fn search(
    st: &mut WeekState,
    d: Day,
    cells: &[Cell],
    goal: Goal,
    order: Order,
    budget: i64,
) -> Found {
    let budget = budget.min(st.search.work_left);
    let ask = Ask {
        goal,
        order,
        budget,
    };
    solve(st, d, cells, ask)
}

fn say_day(st: &mut WeekState, code: &'static str, d: Day) {
    st.tell(|b| Now::in_day(code, b.day_number(d), Value::Null, Value::Null));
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
        loop {
            let [_, left] = short_counts(st, &groups);
            if left == 0.0 || pass > left || out_of_work(st) {
                break;
            }
            say_day(st, "needed", d);
            st.pause();
            let order = Order::LongFirst;
            let found = search(st, d, &all, Goal::Minimums, order, MINIMUM_WORK);
            let Found::Better(moves, _) = found else {
                break;
            };
            record(st, d, &moves, "minimum");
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

/// GEN-8.14: each cell a rearrangement changed, why ("fill", or "minimum" for GEN-8.18), and the
/// cells it filled (Open before, filled now). The screen is told one of the changes: a group moved
/// from one activity to another if there is one, else a cell filled.
fn record(st: &mut WeekState, d: Day, moves: &[Change], why: &'static str) {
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
    let told = moves
        .iter()
        .find(|(_, from, to)| from.is_some() && to.is_some())
        .or_else(|| moves.iter().find(|(_, _, to)| to.is_some()));
    let Some(&(k, from, to)) = told else {
        return;
    };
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
