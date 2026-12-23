//! Step 8 of the protocol, part 1 (`docs/engine/protocol.md`, GEN-8.1 to 8.8; `weekRepair.js`):
//! search before giving up, with the desktop's three repairs. They run after the rounds (steps
//! 4-6) and before never-blank (step 7), on purpose, while cells are still empty and cheap to move
//! ("How the passes depend on each other"):
//!
//! - Repair 1, `reshuffle` (GEN-8.1): an empty cell is filled directly, or by lifting one
//!   placement (same group or same period) and refilling it, up to 3 deep, 300 lifts per cell. A
//!   tight week was left with blank cells a short reshuffle fills (desktop audit #20).
//! - Repair 2, `minimums` (GEN-8.2 to 8.4): a group short of a weekly minimum gets one more
//!   session by an ejection chain (`raise`), up to 3 deep; multi-block placements are lifted only
//!   when that fails, on their own budget. Generate filled every cell but left activities under
//!   their minimum (Greg's owner rule; desktop scorecard, 462 of 1,000 weeks without it). The chain
//!   may leave a cell for never-blank (GEN-8.4), so that build is weighed against a strict one.
//! - Repair 3, `move_in` (GEN-8.6): a cell blocked only by an activity's own session elsewhere
//!   moves that session in and refills the cell it left, up to 4 deep.
//!
//! Every step that doesn't end whole is undone (GEN-8.7; repairs 2 and 3 by `chain`); kept cells
//! never move; only single-block generated placements move, except repair 2's span lift. The work is
//! bounded by fixed budgets (GEN-8.8), counted exactly as JavaScript counts them, so the same camp
//! stops at the same place on every machine.

mod chain;
mod minimums;
mod move_in;
mod raise;
mod reshuffle;

use std::rc::Rc;

use crate::progress::share;
use crate::week_options::can_place;
use crate::week_rules::priority_rank;
use crate::week_state::{Act, Board, Cell, Group, Id, Ledger, Period, Slot, Table, WeekState};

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

/// The repairs' budgets, and what they leave for later steps (`weekRepair.js` startRepairs).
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
    /// Cells a kept chain left Open in another group's row (GEN-8.31).
    pub trade: Ledger<Cell, Trade>,
}

/// Step 3's part (`week.js` startRepairs): the budgets, once the grid is read; they scale with
/// the cells to fill.
pub fn start_repairs(st: &mut WeekState) {
    let cells = i64::try_from(st.open_slots.len()).unwrap_or(i64::MAX);
    let work = cells.saturating_mul(200).saturating_add(20_000);
    st.repairs = Repairs {
        work_per_pass: work,
        work_left: work,
        ..Repairs::default()
    };
}

/// Step 8, part 1, in the order `week.js` runs it: repair 1, repair 2, repair 3, each with its
/// part of the screen's bar from `at`; once repair 2 is done it is known whether the week will be
/// built again (`settle`). Returns where the bar is after them.
pub fn run_repairs(st: &mut WeekState, at: f64) -> f64 {
    let cells = Cells::new(st);
    st.pass(at, share::REPAIR);
    reshuffle::repair(st, &cells);
    let at = at + share::REPAIR;
    st.pass(at, share::MIN_REPAIR);
    minimums::min_repair(st, &cells);
    let at = at + share::MIN_REPAIR;
    st.settle();
    st.pass(at, share::FILL_REPAIR);
    move_in::fill_repair(st, &cells);
    at + share::FILL_REPAIR
}

/// The cells to fill, which stay the same through the repairs, and the board they are on.
struct Cells {
    board: Rc<Board>,
    /// Every one, in order.
    all: Vec<Slot>,
    by_group: Table<Group, Vec<Slot>>,
    by_period: Table<Period, Vec<Slot>>,
    at: Table<Cell, Option<Slot>>,
}

impl Cells {
    fn new(st: &WeekState) -> Self {
        Self {
            board: Rc::clone(&st.board),
            all: st.open_slots.clone(),
            by_group: listed(&st.open_slots, &st.open_slots_by_group),
            by_period: listed(&st.open_slots, &st.open_slots_by_period),
            at: st.board.by_cell(&st.open_slots),
        }
    }
}

/// The cells each row lists by its place among them.
fn listed<K: Id>(slots: &[Slot], lists: &Table<K, Vec<usize>>) -> Table<K, Vec<Slot>> {
    let of = |list: &Vec<usize>| list.iter().filter_map(|&i| slots.get(i).copied()).collect();
    Table::new(lists.rows().iter().map(of).collect(), Vec::new())
}

/// The activities that fit a cell cleanly, best first. Every one set up for the group is checked,
/// and counted as work (GEN-8.8).
fn fits(st: &mut WeekState, cells: &Cells, s: &Slot) -> Vec<Act> {
    let own = cells.board.eligible(s.group).iter().copied();
    let mut fit: Vec<Act> = own
        .filter(|&a| can_place(st, a, s.group, s.period))
        .collect();
    by_rank(st, s.group, &mut fit);
    fit
}

/// High priority first, then the one the group has had least, then settings order (a stable sort).
fn by_rank(st: &WeekState, g: Group, acts: &mut [Act]) {
    acts.sort_by_key(|&a| (priority_rank(st.board.act(a).priority), st.count(g, a)));
}

#[cfg(test)]
mod tests {
    use super::chain::{Chain, May};
    use super::*;
    use crate::read::read_setup;
    use crate::week_fixed::read_grid;
    use crate::week_options::{draw_tie_keys, read_early_goals};
    use crate::week_place::place_by_priority;
    use crate::week_state::IdSet;
    use serde_json::{Value, json};

    /// A camp of these groups, each day of so many blocks an hour long, every cell to fill, up to
    /// step 3.
    fn ready(groups: &[&str], days: usize, blocks: usize, activities: &Value) -> WeekState {
        let named = |g: &&str| json!({ "id": g, "name": g });
        let block = |b: usize| {
            json!({ "id": format!("b{b}"), "startTime": format!("{:02}:00", 9 + b),
                    "endTime": format!("{:02}:00", 10 + b) })
        };
        let camp = json!({
            "programId": "p", "weekId": "w",
            "groups": groups.iter().map(named).collect::<Vec<_>>(),
            "activities": activities,
            "days": (0..days).map(|d| json!({
                "dateValue": format!("2026-07-{:02}", 6 + d),
                "blocks": (0..blocks).map(block).collect::<Vec<_>>(),
                "groups": groups.iter().map(|g| json!({ "id": g })).collect::<Vec<_>>(),
                "items": [], "rows": vec![",".repeat(blocks - 1); groups.len()]
            })).collect::<Vec<_>>()
        });
        let mut st = WeekState::new(&read_setup(&camp).unwrap());
        read_grid(&mut st);
        draw_tie_keys(&mut st);
        start_repairs(&mut st);
        read_early_goals(&mut st);
        st
    }

    /// GEN-8.8: the budgets scale with the cells to fill (20,000 and 200 a cell).
    #[test]
    fn gen_8_8_budgets_scale_with_the_cells() {
        let st = ready(
            &["g1", "g2"],
            1,
            2,
            &json!([{ "id": "swim", "name": "Swim" }]),
        );
        assert_eq!(st.repairs.work_per_pass, 20000 + 200 * 4);
        assert_eq!(st.repairs.work_left, st.repairs.work_per_pass);
    }

    /// GEN-8.8: each repair stops before it starts once the run's work is spent (`>=`): no rule
    /// checked, nothing moved; one unit more and it runs. (No rulebook case reaches this: it takes
    /// a camp past 40 million rule checks, too big to keep.)
    #[test]
    fn gen_8_8_each_repair_stops_when_the_run_work_is_spent() {
        // One group, two blocks, Swim at most once but at least twice: the rounds leave one cell
        // empty and the group short, so every repair has work to do.
        let swim = json!([
            { "id": "swim", "name": "Swim", "timesPerWeekMin": 2, "timesPerWeekMax": 1 }
        ]);
        let repairs: [fn(&mut WeekState, &Cells); 3] = [
            reshuffle::repair,
            minimums::min_repair,
            move_in::fill_repair,
        ];
        for run in repairs {
            for (more, runs) in [(0, false), (1, true)] {
                let mut st = ready(&["g1"], 1, 2, &swim);
                place_by_priority(&mut st);
                assert_eq!(st.empty_cells, 1);
                st.run_work_left = Some(st.rule_checks + st.looks_used + more);
                let (assigned, checks) = (st.assigned.clone(), st.rule_checks);
                let cells = Cells::new(&st);
                run(&mut st, &cells);
                assert_eq!(st.rule_checks > checks, runs);
                assert!(runs || st.assigned.iter().eq(assigned.iter()));
            }
        }
    }

    /// GEN-8.8: a chain's budget and the pass's work are each spent as JavaScript's
    /// `budget-- <= 0 || work-- <= 0` spends them: the work only while the budget lasts.
    #[test]
    fn gen_8_8_spent_counts_as_javascript() {
        let mut st = ready(&["g1"], 1, 1, &json!([{ "id": "swim", "name": "Swim" }]));
        let cells = Cells::new(&st);
        for (budget, work, after, spent) in [
            (0, 5, (-1, 5), true),
            (1, 0, (0, -1), true),
            (1, 1, (0, 0), false),
        ] {
            let mut chain = Chain::new(&mut st, &cells, May::default());
            chain.st.repairs.min_budget = budget;
            chain.st.repairs.work_left = work;
            assert_eq!(chain.spent(), spent);
            assert_eq!((st.repairs.min_budget, st.repairs.work_left), after);
        }
    }

    /// GEN-8.4, 8.7: Bunk 2 has the only seat in Swim and nothing else to do. A strict chain that
    /// gives Bunk 1 the seat can't refill Bunk 2's cell, so all of it is undone; a lenient one
    /// leaves that cell Open.
    #[test]
    fn gen_8_7_a_strict_chain_that_cannot_refill_is_undone() {
        let swim = json!([{ "id": "swim", "name": "Swim", "groupsAtOnce": 1 }]);
        for leave_open in [false, true] {
            let mut st = ready(&["g1", "g2"], 1, 1, &swim);
            let (swim, g1, g2) = (st.act_id("swim"), st.group_id("g1"), st.group_id("g2"));
            st.place(swim, g2, st.period_id(0, "b0"));
            let cells = Cells::new(&st);
            let may = May {
                lift_spans: false,
                leave_open,
            };
            let mut chain = Chain::new(&mut st, &cells, may);
            let raised = chain.raise(swim, g1, 1, &IdSet::default(), None);
            let left = chain.left_open();
            assert_eq!(raised, leave_open);
            assert_eq!(st.left_for_never_blank, leave_open);
            assert_eq!((st.count(g1, swim), st.count(g2, swim)), {
                if leave_open { (1, 0) } else { (0, 1) }
            });
            let g2_cell = st.cell_id("g2", 0, "b0");
            assert_eq!(left, if leave_open { vec![g2_cell] } else { vec![] });
        }
    }

    /// GEN-8.3: two activities called "swim", 3 a week and 1 a week. The chain that gives the first
    /// a second session puts Arts back where Swim was, since one is enough for the last "swim": no
    /// session gained, however often. One pass more than the minimum, and it stops.
    #[test]
    fn gen_8_3_two_activities_of_one_id_end() {
        let acts = json!([
            { "id": "swim", "name": "First", "timesPerWeekMin": 3, "sortOrder": 1 },
            { "id": "arts", "name": "Arts", "timesPerWeekMin": 1, "sortOrder": 2 },
            { "id": "swim", "name": "Last", "timesPerWeekMin": 1, "sortOrder": 3 }
        ]);
        let mut st = ready(&["g1"], 2, 1, &acts);
        let (swim, arts, g1) = (st.act_id("swim"), st.act_id("arts"), st.group_id("g1"));
        st.place(swim, g1, st.period_id(0, "b0"));
        st.place(arts, g1, st.period_id(1, "b0"));
        st.watch = Some(Box::default());
        let cells = Cells::new(&st);
        minimums::min_repair(&mut st, &cells);
        assert_eq!(st.take_pauses().len(), 4);
        assert_eq!((st.count(g1, swim), st.count(g1, arts)), (1, 1));
    }
}
