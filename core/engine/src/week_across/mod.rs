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
//!
//! The parts: `chain` is a chain being tried, its work and the way back; `moves` tries every way it
//! can go on; `weigh` says whether one that ended is kept; `trades` notes the cells the last resort
//! left Open; `told` says a kept chain to the screen.

mod chain;
mod moves;
mod told;
mod trades;
mod weigh;

use std::rc::Rc;

use chain::{Chain, Step};

use crate::progress::Now;
use crate::week_search::{SearchMove, out_of_work};
use crate::week_state::{Act, Board, Cell, Day, Group, GroupAct, IdSet, Ledger, WeekState};

// GEN-8.24, 8.28: placements in one chain, moves tried for one group and activity, and for the pass.
const PLACEMENTS: u32 = 4;
const PAIR_WORK: i64 = 3000;
const PASS_WORK: i64 = 60000;

/// GEN-8.24, 8.29: the pass over every group, in the build's order, and every activity it is
/// short of, in setup's order; each kept chain is put in and recorded (why "minimum"), then the
/// group's activities are gone through again. A group and activity no chain helps is not tried
/// again. Returns the days a chain changed.
pub fn move_across_days(st: &mut WeekState, last_resort: bool) -> IdSet<Day> {
    let board = Rc::clone(&st.board);
    let mut changed = IdSet::default();
    let mut left = PASS_WORK;
    let mut helpless: IdSet<GroupAct> = IdSet::default();
    for group in board.grid_groups() {
        while left > 0 && !out_of_work(st) {
            let to_try = |&a: &Act| !helpless.has(board.group_act(group, a)) && needs(st, group, a);
            let Some(need) = board.acts().find(to_try) else {
                break;
            };
            st.tell(|b| Now {
                group: b.group_id(group).clone(),
                activity: b.act(need).id.clone(),
                ..Now::of("short", 8)
            });
            st.pause();
            let (work, best) = best_chain(st, &board, (group, need), left, last_resort);
            left -= work;
            let Some(steps) = best else {
                helpless.insert(board.group_act(group, need));
                continue;
            };
            let moves = put_in(st, &board, &steps);
            changed.extend(moves.iter().map(|m| m.day(&board)));
            if last_resort {
                trades::note(st, group, need, &moves);
            }
            told::tell(st, group, need, &moves, last_resort);
            st.search.moves.extend(moves);
        }
    }
    changed
}

/// Whether the group is short of its minimum of the activity.
fn needs(st: &WeekState, g: Group, a: Act) -> bool {
    st.board.is_for(a, g) && st.sessions(g, a) < st.board.act(a).min
}

/// GEN-8.24 to 8.27, 8.29, 8.30: tries every chain that gives the group a session of the activity,
/// on what is left of the pass's work. The moves tried, and the best chain's steps if any is kept;
/// the week is as it was.
fn best_chain(
    st: &mut WeekState,
    board: &Board,
    pair: (Group, Act),
    left: i64,
    last_resort: bool,
) -> (i64, Option<Vec<Step>>) {
    let mut chain = Chain::new(st, board, pair, PAIR_WORK.min(left), last_resort);
    chain.run(PLACEMENTS);
    (chain.work, chain.best.map(|(_, steps)| steps))
}

/// Puts a chain in, and says each cell it changed (GEN-8.27).
fn put_in(st: &mut WeekState, board: &Board, steps: &[Step]) -> Vec<SearchMove> {
    let mut was: Ledger<Cell, Option<Act>> = Ledger::default();
    for step in steps {
        for cell in step.placement().cells(board) {
            if !was.has(cell) {
                was.set(cell, st.assigned.get(cell).copied());
            }
        }
        step.take(st);
    }
    let changes = was.iter().map(|(cell, &from)| SearchMove {
        cell,
        from,
        to: st.assigned.get(cell).copied(),
        why: "minimum",
        to_fill: Vec::new(),
    });
    changes
        .filter(|m| m.from != m.to && !st.span_tails.has(m.cell))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use crate::week_fixed::read_grid;
    use crate::week_options::draw_tie_keys;
    use serde_json::{Value, json};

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
        assert_eq!(before - st.search.work_left, 60_000);
    }

    /// GEN-8.17, 8.28: once the search's work is spent the pass stops, and says nothing of the
    /// groups still short; with one move left it says the one it tries.
    #[test]
    fn gen_8_28_no_group_is_tried_once_the_work_is_spent() {
        let swim = json!([{ "id": "swim", "name": "Swim", "timesPerWeekMin": 1 }]);
        for (left, told) in [(0, 0), (1, 1)] {
            let mut st = week(1, &["g", "h"], &swim, &json!([]));
            st.search.work_left = left;
            st.watch = Some(Box::default());
            move_across_days(&mut st, false);
            assert_eq!(st.take_pauses().len(), told);
        }
    }

    /// GEN-8.26: the days a chain changed are the ones to search again, and no others.
    #[test]
    fn gen_8_26_says_the_days_a_chain_changed() {
        let swim = json!([{ "id": "swim", "name": "Swim", "timesPerWeekMin": 1 }]);
        let mut st = week(2, &["g"], &swim, &json!([]));
        let changed = move_across_days(&mut st, false);
        let days: Vec<bool> = st.board.week_days().map(|d| changed.has(d)).collect();
        assert_eq!(days, [true, false]);
        assert_eq!(st.held("g", 0, "b0"), Some("swim"));
    }

    /// A week of `days` days, each with blocks b0 and b1, these groups (rows all Open), these
    /// activities, eligibility rows and places; ready for the search, nothing placed.
    pub(super) fn week(
        days: usize,
        groups: &[&str],
        activities: &Value,
        elig: &Value,
    ) -> WeekState {
        week_of(days, &["b0", "b1"], groups, activities, elig)
    }

    /// The same, with these blocks each day.
    pub(super) fn week_of(
        days: usize,
        blocks: &[&str],
        groups: &[&str],
        activities: &Value,
        elig: &Value,
    ) -> WeekState {
        let blocks: Vec<Value> = blocks
            .iter()
            .enumerate()
            .map(|(i, id)| {
                json!({ "id": id, "startTime": format!("{:02}:00", 9 + i),
                        "endTime": format!("{:02}:00", 10 + i) })
            })
            .collect();
        let row = ",".repeat(blocks.len() - 1);
        let ids: Vec<Value> = groups.iter().map(|g| json!({ "id": g })).collect();
        let days: Vec<Value> = (0..days)
            .map(|d| {
                json!({ "dateValue": format!("2026-07-{:02}", 6 + d), "blocks": blocks,
                        "groups": ids, "items": [], "rows": vec![row.clone(); groups.len()] })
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

    pub(super) fn put(st: &mut WeekState, act: &str, g: &str, d: usize, b: &str) {
        st.place(st.act_id(act), st.group_id(g), st.period_id(d, b));
    }

    /// A cell a chain changed: its group, day and block, what it held and holds now ("" for Open).
    pub(super) fn moved(
        st: &WeekState,
        (g, d, b, from, to): (&str, usize, &str, &str, &str),
    ) -> SearchMove {
        let act = |id: &str| (!id.is_empty()).then(|| st.act_id(id));
        SearchMove {
            cell: st.cell_id(g, d, b),
            from: act(from),
            to: act(to),
            why: "minimum",
            to_fill: Vec::new(),
        }
    }

    /// The Lake holds one group: Swim for g there needs h's two-block Canoe out.
    pub(super) fn lake_week(days: usize, extra: &Value) -> WeekState {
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

    /// GEN-8.28: wherever a chain's moves run out, it tries no more: refilling a cell, placing a
    /// session or making room.
    #[test]
    fn gen_8_28_a_chain_never_tries_more_than_its_moves() {
        let extra = json!([{ "id": "arts", "name": "Arts", "timesPerWeekMin": 1 },
                           { "id": "crafts", "name": "Crafts" }, { "id": "games", "name": "Games" }]);
        for last_resort in [false, true] {
            let work_of = |moves: i64| {
                let mut st = lake_week(2, &extra);
                put(&mut st, "crafts", "g", 0, "b0");
                put(&mut st, "games", "g", 1, "b1");
                let (g, swim, board) = (st.group_id("g"), st.act_id("swim"), Rc::clone(&st.board));
                best_chain(&mut st, &board, (g, swim), moves, last_resort).0
            };
            let all = work_of(PAIR_WORK);
            assert!(all > 10 && all < PAIR_WORK, "{all}");
            for moves in 1..=all {
                assert_eq!(work_of(moves), moves);
            }
        }
    }
}
