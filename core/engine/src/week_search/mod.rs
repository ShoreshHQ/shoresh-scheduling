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
//!
//! The parts: `days` goes day by day; `proofs` proves a day full without searching it; `solver`
//! searches a set of cells exactly, dropping what `bounds` says can't do better; `flow` is the flow
//! both count with; `open` says why a cell stays Open; `output` writes the answers.

mod bounds;
mod days;
mod flow;
mod open;
mod output;
mod proofs;
mod solver;

use crate::week_repair::Trade;
use crate::week_rules::why::{BUDGET, MIN_COST, SEARCHED};
use crate::week_state::{Cell, Day, Group, Ledger, Period, Slot, Table, WeekState};

pub use days::{SearchMove, search_week};
pub use open::{Cost, OpenCell, explain_open};
pub use output::state;

// GEN-8.17, "Step 8 budget": work counted in search steps (each decides one cell), and the ceiling
// on cells looked at, both over the whole build.
const TOTAL_WORK: i64 = 2_000_000;
const LOOK_LIMIT: i64 = 15_000_000;

/// What the search found for a day it could not fill further.
#[derive(Debug, Clone, PartialEq)]
pub enum DayWhy {
    /// It holds the most it can (GEN-8.15).
    Proven,
    /// Only a day leaving this group short of this activity is fuller (GEN-8.16).
    MinCost(Option<Cost>),
    /// The work ran out first: never a proof (GEN-8.17).
    Unfinished,
}

impl DayWhy {
    /// Its code, as a cell's reason (GEN-9.6).
    pub fn code(&self) -> &'static str {
        match self {
            Self::Proven => SEARCHED,
            Self::MinCost(_) => MIN_COST,
            Self::Unfinished => BUDGET,
        }
    }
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
    /// What it found for each day, once searched.
    pub day_why: Table<Day, Option<DayWhy>>,
    /// Each day's most, without search, once worked out.
    day_limit: Table<Day, Option<f64>>,
    /// Cells the last resort left Open on purpose (GEN-8.29 to 8.31).
    pub trade_open: Ledger<Cell, Trade>,
    /// Each day's free cells.
    pub free_by_day: Table<Day, Vec<Slot>>,
    /// Every free cell, by its cell.
    pub free_at: Table<Cell, Option<Slot>>,
    /// Why each cell still Open is Open (step 9 words it).
    pub open_cells: Vec<OpenCell>,
}

impl Search {
    /// Charges a look at this many cells.
    fn look_at(&mut self, cells: usize) {
        self.looks_left -= i64::try_from(cells).unwrap_or(i64::MAX);
    }

    /// Cells looked at so far.
    fn looks_used(&self) -> u64 {
        u64::try_from(LOOK_LIMIT - self.looks_left).unwrap_or(0)
    }

    fn set_day_why(&mut self, d: Day, why: Option<DayWhy>) {
        if let Some(row) = self.day_why.get_mut(d) {
            *row = why;
        }
    }
}

/// GEN-8.8: whether the run's work is spent: rule checks plus the cells the search looked at.
fn over_run(st: &WeekState) -> bool {
    st.run_work_left
        .is_some_and(|left| st.rule_checks + st.search.looks_used() >= left)
}

/// Whether the search's work, its looks or the run's work is spent.
pub fn out_of_work(st: &WeekState) -> bool {
    st.search.work_left <= 0 || st.search.looks_left <= 0 || over_run(st)
}

/// Prepares the search: every free cell is one it may fill, and its work budget.
pub(crate) fn start_search(st: &mut WeekState) {
    // Every free cell, the ones left out for an overlapping cell included, is the search's.
    let busy = std::mem::take(&mut st.busy_then);
    for (cell, s) in busy.iter() {
        if !st.to_fill.has(cell) {
            st.open_slots.push(*s);
            st.to_fill.insert(cell);
            st.empty_cells += 1;
        }
    }
    let days = st.board.week_days().count();
    let mut free_by_day = Table::filled(days, Vec::new());
    for s in &st.free_slots {
        if let Some(list) = free_by_day.get_mut(s.day) {
            list.push(*s);
        }
    }
    st.search = Search {
        work_left: TOTAL_WORK,
        looks_left: LOOK_LIMIT,
        day_why: Table::filled(days, None),
        day_limit: Table::filled(days, None),
        free_by_day,
        free_at: st.board.by_cell(&st.free_slots),
        ..Search::default()
    };
}

/// Whether kept time overlaps the group's cell.
fn overlaps_kept(st: &WeekState, g: Group, p: Period) -> bool {
    let board = &st.board;
    board
        .peers(p)
        .iter()
        .any(|&q| st.kept_keys.has(board.cell(g, q)))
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use crate::week_fixed::read_grid;
    use crate::week_options::draw_tie_keys;
    use crate::week_rules::why::OVERLAP;
    use crate::week_state::Id;
    use serde_json::{Value, json};

    /// A one-day camp: these blocks (`[id, start, end]`), one group, these activities, its row.
    pub(super) fn camp(
        blocks: &[(&str, &str, &str)],
        activities: &Value,
        row: &str,
        locks: &Value,
    ) -> Value {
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
    pub(super) fn ready(camp: &Value) -> WeekState {
        let mut st = WeekState::new(&read_setup(camp).unwrap());
        read_grid(&mut st);
        draw_tie_keys(&mut st);
        st
    }

    pub(super) fn two_blocks() -> Vec<(&'static str, &'static str, &'static str)> {
        vec![("b0", "09:00", "10:00"), ("b1", "10:00", "11:00")]
    }

    pub(super) fn swim() -> Value {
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
        assert_eq!(
            *st.search.day_why.get(Day::new(0)),
            Some(DayWhy::Unfinished)
        );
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
}
