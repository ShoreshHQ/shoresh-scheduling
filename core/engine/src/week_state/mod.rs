//! One week build's ledgers (`weekState.js`): what is in each cell, how often each group has had
//! each activity, who is at each place and activity in each block, and the two moves every step
//! makes, [`WeekState::place`] and its exact inverse [`WeekState::unplace`]. Every step reads and
//! writes this one value; none keeps ledgers of its own.
//!
//! The ledgers are keyed by the [`ids`] the [`board`] gave when the model was read, two of them
//! [`joined`] where a pair is counted. Each [`ledger`] keeps the order its keys went in, since later
//! steps walk them in that order.

pub mod board;
pub mod ids;
pub mod joined;
pub mod ledger;

use std::collections::HashSet;
use std::rc::Rc;

use serde_json::Value;

use crate::check_inputs::ElectivePlace;
use crate::js::text;
use crate::read::Model;

pub use board::Board;
pub use ids::{
    Act, ActGroup, ActTime, Cell, CellAct, Day, Division, Group, GroupAct, GroupDayAct, Id, Period,
    Place, PlaceTime,
};
pub use ledger::{IdSet, Ledger, Table};

/// Someone at a place in a period.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Occupant {
    /// The group.
    pub group: Group,
    /// Its division.
    pub division: Division,
    /// The activity it is doing there (none for an elective set's session).
    pub act: Option<Act>,
    /// Whether that activity is same division only.
    pub same_division: bool,
}

/// A group doing an activity in a period.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct User {
    /// The group.
    pub group: Group,
    /// Its division.
    pub division: Division,
}

/// A cell the build may fill (step 2, `weekFixed.js` readRow). The activities set up for its
/// group (GEN-3.1) are [`Board::eligible`]'s.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Slot {
    /// The group.
    pub group: Group,
    /// The day.
    pub day: Day,
    /// The day's block.
    pub period: Period,
    /// The cell the two make.
    pub cell: Cell,
}

/// What a kept cell holds.
#[derive(Debug, Clone, PartialEq)]
pub struct Kept {
    /// The item, as the grid had it.
    pub item: Value,
    /// Whether this is the item's first cell.
    pub head: bool,
}

/// The ledgers of one build.
#[derive(Debug, Clone)]
pub struct WeekState {
    /// What step 1 read: the days, groups, places, locks and settings the build works from.
    pub model: Model,
    /// The model's groups, days, periods, activities and places by id. Shared, so a step can read
    /// it while it changes the week.
    pub board: Rc<Board>,
    /// Whether the minimum repair may leave a cell for never-blank (GEN-8.4).
    pub lenient_repair: bool,
    /// Whether any repair chain did.
    pub left_for_never_blank: bool,
    /// GEN-8.8: how many times a placement was checked against the rules: the build's work.
    pub rule_checks: u64,
    /// The run's work still allowed when this build began.
    pub run_work_left: Option<u64>,
    /// Cells the step 8 search looked at.
    pub looks_used: u64,
    /// Each cell's activity, kept and generated.
    pub assigned: Ledger<Cell, Act>,
    /// Cells that carry on a multi-block placement.
    pub span_tails: Ledger<Cell, ()>,
    /// A group's sessions of an activity this week.
    pub usage_count: Ledger<GroupAct, u32>,
    /// A group's sessions of an activity that day.
    pub daily_usage: Ledger<GroupDayAct, u32>,
    /// Who is at each place in each period.
    pub place_usage: Ledger<PlaceTime, Vec<Occupant>>,
    /// The groups doing each activity in each period.
    pub activity_users: Ledger<ActTime, Vec<User>>,
    /// The divisions holding an elective offered at a place in a period (GEN-9.11).
    pub elective_divisions: Ledger<PlaceTime, Vec<Division>>,
    /// An elective set's sessions already counted at a place (GEN-2.2), by their JavaScript keys:
    /// only step 2 asks, once for each kept elective cell.
    sessions: HashSet<String>,
    /// Cells the generator may not change, whatever they hold (step 2).
    pub kept_keys: Ledger<Cell, ()>,
    /// What each kept cell holds.
    pub kept_cells: Ledger<Cell, Kept>,
    /// Step 2: the cells to fill now, in order.
    pub open_slots: Vec<Slot>,
    /// Step 2: every Open, at-camp, unlocked cell, in order.
    pub free_slots: Vec<Slot>,
    /// Step 2: cells left out because the group is busy at an overlapping time (GEN-3.10).
    pub busy_then: Ledger<Cell, Slot>,
    /// Step 2: locked Open cells, and cells of a group setup no longer has (GEN-2.5, GEN-2.7).
    pub locked_open: Ledger<Cell, ()>,
    /// Step 2: cells where the group isn't at camp (GEN-2.6).
    pub away: Ledger<Cell, ()>,
    /// The cells of [`WeekState::open_slots`] (none until step 2 has read the grid).
    pub to_fill: IdSet<Cell>,
    /// Step 2's cells to fill of each group, as indexes into [`WeekState::open_slots`].
    pub open_slots_by_group: Table<Group, Vec<usize>>,
    /// Step 2's cells to fill in each period, as indexes into [`WeekState::open_slots`].
    pub open_slots_by_period: Table<Period, Vec<usize>>,
    /// Step 3 (GEN-3.11): each free cell's tie-break draw for each activity.
    pub tie_keys: Table<CellAct, Option<f64>>,
    /// Step 3 (GEN-3.12): the days that count for each early-week goal.
    pub early_days: Ledger<ActGroup, Vec<Day>>,
    /// Open cells nothing is in yet.
    pub empty_cells: i64,
    /// Step 8, part 1 (GEN-8.8): the repairs' work budgets and trades, set by step 3
    /// (`week_repair::start_repairs`).
    pub repairs: crate::week_repair::Repairs,
    /// Step 8, part 2 (GEN-8.10 to 8.32): the search's budgets, findings and moves.
    pub search: crate::week_search::Search,
    /// The build's watcher, for the screen (`progress.js`): None when nobody watches. Never read
    /// by the build.
    pub watch: Option<Box<crate::progress::Watch>>,
}

impl WeekState {
    /// A build's ledgers, empty, over the model step 1 read.
    pub fn new(model: &Model) -> Self {
        Self {
            model: model.clone(),
            board: Rc::new(Board::new(model)),
            lenient_repair: true,
            left_for_never_blank: false,
            rule_checks: 0,
            run_work_left: None,
            looks_used: 0,
            assigned: Ledger::default(),
            span_tails: Ledger::default(),
            usage_count: Ledger::default(),
            daily_usage: Ledger::default(),
            place_usage: Ledger::default(),
            activity_users: Ledger::default(),
            elective_divisions: Ledger::default(),
            sessions: HashSet::new(),
            kept_keys: Ledger::default(),
            kept_cells: Ledger::default(),
            open_slots: Vec::new(),
            free_slots: Vec::new(),
            busy_then: Ledger::default(),
            locked_open: Ledger::default(),
            away: Ledger::default(),
            to_fill: IdSet::default(),
            open_slots_by_group: Table::filled(0, Vec::new()),
            open_slots_by_period: Table::filled(0, Vec::new()),
            tie_keys: Table::filled(0, None),
            early_days: Ledger::default(),
            empty_cells: 0,
            repairs: crate::week_repair::Repairs::default(),
            search: crate::week_search::Search::default(),
            watch: None,
        }
    }

    /// Sessions of an activity a group has this week.
    pub fn count(&self, g: Group, a: Act) -> u32 {
        self.usage_count.count(self.board.group_act(g, a))
    }

    /// The same, as the rules weigh it against a minimum or a max (`getCount`).
    pub fn sessions(&self, g: Group, a: Act) -> f64 {
        f64::from(self.count(g, a))
    }

    /// Sessions of an activity a group has that day.
    pub fn count_on(&self, g: Group, d: Day, a: Act) -> u32 {
        self.daily_usage.count(self.board.group_day_act(g, d, a))
    }

    /// Whether a group has the activity that day.
    pub fn on_day(&self, g: Group, d: Day, a: Act) -> bool {
        self.count_on(g, d, a) > 0
    }

    /// Adds a cell to the ones to fill, after step 2: only step 2's own cells are listed by group
    /// and by period.
    pub(crate) fn add_to_fill(&mut self, slot: Slot) {
        self.open_slots.push(slot);
        self.to_fill.insert(slot.cell);
        self.empty_cells += 1;
    }

    /// Counts one more session of an activity for a group, that week and that day.
    pub(crate) fn count_session(&mut self, a: Act, g: Group, d: Day) {
        self.usage_count.add_one(self.board.group_act(g, a));
        self.daily_usage.add_one(self.board.group_day_act(g, d, a));
    }

    /// A group at a place in a period, doing an activity or not.
    pub fn occupy(&mut self, l: Place, g: Group, p: Period, doing: Option<Act>) {
        let board = &self.board;
        let who = Occupant {
            group: g,
            division: board.division(g),
            act: doing,
            same_division: doing.is_some_and(|a| board.act(a).same_division),
        };
        self.place_usage.push(board.place_time(l, p), who);
    }

    /// GEN-2.2, GEN-9.11: an elective set's group at one of its offerings' places: the groups
    /// sharing a session are one occupant, but each one's division is there.
    pub fn occupy_elective(&mut self, set_id: &str, offered: &ElectivePlace, g: Group, p: Period) {
        let Some(l) = self.board.place_with_id(&offered.location_id) else {
            return;
        };
        let there = self.board.place_time(l, p);
        let division = self.board.division(g);
        if !self.elective_divisions.list(there).contains(&division) {
            self.elective_divisions.push(there, division);
        }
        let session = offered.session_of(&Value::from(self.board.group_text(g)));
        if session.is_null() {
            return;
        }
        let held = format!(
            "{set_id}|{}|{}|{}|{}|{}",
            text(Some(&offered.activity_id)),
            text(Some(&session)),
            self.board.group_text(g),
            self.board.day_number(self.board.day_of(p)),
            self.board.block(p)
        );
        if self.sessions.insert(held) {
            self.occupy(l, g, p, None);
        }
    }

    pub(crate) fn join_activity(&mut self, a: Act, g: Group, p: Period) {
        let who = User {
            group: g,
            division: self.board.division(g),
        };
        self.activity_users.push(self.board.act_time(a, p), who);
    }

    /// Places an activity for a group at a cell, its tail included.
    pub fn place(&mut self, a: Act, g: Group, p: Period) {
        let board = Rc::clone(&self.board);
        self.assigned.set(board.cell(g, p), a);
        self.count_session(a, g, board.day_of(p));
        for (i, q) in board.covers(a, p).enumerate() {
            let k = board.cell(g, q);
            if self.to_fill.has(k) {
                self.empty_cells -= 1;
            }
            if i > 0 {
                self.assigned.set(k, a);
                self.span_tails.set(k, ());
            }
            if let Some(l) = board.place_of(a) {
                self.occupy(l, g, q, Some(a));
            }
            self.join_activity(a, g, q);
        }
    }

    /// The exact inverse of [`WeekState::place`], span tails included.
    pub fn unplace(&mut self, a: Act, g: Group, p: Period) {
        let board = Rc::clone(&self.board);
        self.usage_count.take_one(board.group_act(g, a));
        self.daily_usage
            .take_one(board.group_day_act(g, board.day_of(p), a));
        for q in board.covers(a, p) {
            let k = board.cell(g, q);
            if self.to_fill.has(k) {
                self.empty_cells += 1;
            }
            self.assigned.delete(k);
            self.span_tails.delete(k);
            // An emptied list stays, and keeps its place in the ledger.
            if let Some(list) = board
                .place_of(a)
                .and_then(|l| self.place_usage.get_mut(board.place_time(l, q)))
                && let Some(i) = list.iter().position(|o| o.group == g && o.act == Some(a))
            {
                list.remove(i);
            }
            if let Some(list) = self.activity_users.get_mut(board.act_time(a, q))
                && let Some(i) = list.iter().position(|u| u.group == g)
            {
                list.remove(i);
            }
        }
    }

    /// Whether the run's work is spent: the repairs stop then.
    pub fn out_of_run_work(&self) -> bool {
        self.run_work_left
            .is_some_and(|left| self.rule_checks + self.looks_used >= left)
    }
}

/// How the unit tests of the steps name what they place and read: by the camp's own ids.
#[cfg(test)]
#[allow(clippy::unwrap_used)]
impl WeekState {
    pub(crate) fn act_id(&self, id: &str) -> Act {
        self.board.act_called(id).unwrap()
    }

    pub(crate) fn group_id(&self, id: &str) -> Group {
        self.board.group_called(id).unwrap()
    }

    pub(crate) fn period_id(&self, d: usize, b: &str) -> Period {
        self.board.period_called(Day::new(d), b).unwrap()
    }

    pub(crate) fn cell_id(&self, g: &str, d: usize, b: &str) -> Cell {
        self.board.cell(self.group_id(g), self.period_id(d, b))
    }

    /// The cells, as their keys read.
    pub(crate) fn texts_of(&self, slots: &[Slot]) -> Vec<String> {
        slots.iter().map(|s| self.board.cell_text(s.cell)).collect()
    }

    /// What a cell holds, by the activity's id.
    pub(crate) fn held(&self, g: &str, d: usize, b: &str) -> Option<&str> {
        let a = self.assigned.get(self.cell_id(g, d, b))?;
        Some(self.board.act_text(*a))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use serde_json::json;

    fn camp() -> Value {
        json!({
            "programId": "p", "weekId": "w",
            "groups": [{ "id": "g1", "name": "Bunk 1", "division": "jr" }],
            "activities": [
                { "id": "hike", "name": "Hike", "length": 2, "location": "trail", "groupsAtOnce": 2 },
                { "id": "swim", "name": "Swim", "location": "lake", "groupsAtOnce": 1 }
            ],
            "locations": [{ "id": "lake", "groupsThatFit": 1 }],
            "days": [{ "dateValue": "2026-07-06",
                "blocks": [
                    { "id": "b0", "startTime": "09:00", "endTime": "10:00" },
                    { "id": "b1", "startTime": "09:30", "endTime": "11:00" },
                    { "id": "b2", "startTime": "11:00", "endTime": "12:00" }
                ],
                "groups": [{ "id": "g1" }], "items": [], "rows": [",,"] }]
        })
    }

    /// unplace is place's exact inverse, a multi-block activity's tail included.
    #[test]
    fn unplace_undoes_place() {
        let model = read_setup(&camp()).unwrap();
        let mut st = WeekState::new(&model);
        let (hike, g1, b1) = (st.act_id("hike"), st.group_id("g1"), st.period_id(0, "b1"));
        st.place(hike, g1, b1);
        assert_eq!(st.held("g1", 0, "b2"), Some("hike"));
        assert!(st.span_tails.has(st.cell_id("g1", 0, "b2")));
        assert_eq!(st.count(g1, hike), 1);
        assert!(st.on_day(g1, Day::new(0), hike));
        st.unplace(hike, g1, b1);
        assert!(st.assigned.is_empty() && st.span_tails.is_empty() && st.usage_count.is_empty());
        assert!(!st.on_day(g1, Day::new(0), hike));
    }

    /// GEN-9.10: an activity alone at its place is built with no place, its groups at once
    /// lowered to the groups that fit.
    #[test]
    fn gen_9_10_a_place_of_its_own_is_folded_into_groups_at_once() {
        let st = WeekState::new(&read_setup(&camp()).unwrap());
        let swim = st.board.act(st.act_id("swim"));
        assert_eq!(
            (swim.location_id.clone(), swim.at_once),
            (Value::Null, Some(1.0))
        );
    }

    /// GEN-3.9: blocks that overlap in time are peers; blocks that only touch are not.
    #[test]
    fn gen_3_9_overlapping_blocks() {
        let model = read_setup(&camp()).unwrap();
        assert_eq!(board::overlapping(&model.days[0].blocks), [(0, 1), (1, 0)]);
        let st = WeekState::new(&model);
        let [b0, b1, b2] = ["b0", "b1", "b2"].map(|b| st.period_id(0, b));
        assert_eq!(st.board.peers(b0), [b1]);
        assert_eq!(st.board.peers(b1), [b0]);
        assert!(st.board.peers(b2).is_empty());
    }

    /// GEN-3.4: whoever is at a place is counted by how its id reads: links 1 and "1" are one place.
    #[test]
    fn gen_3_4_two_links_that_read_alike_are_one_place() {
        let mut camp = camp();
        camp["activities"][0]["location"] = json!("1");
        camp["activities"][1]["location"] = json!(1);
        let mut st = WeekState::new(&read_setup(&camp).unwrap());
        let (g1, b0) = (st.group_id("g1"), st.period_id(0, "b0"));
        let places = ["hike", "swim"].map(|a| st.board.place_of(st.act_id(a)).unwrap());
        assert_ne!(places[0], places[1]);
        st.place(st.act_id("hike"), g1, b0);
        for place in places {
            let there = st.board.place_time(place, b0);
            assert_eq!(st.place_usage.list(there).len(), 1);
        }
    }
}
