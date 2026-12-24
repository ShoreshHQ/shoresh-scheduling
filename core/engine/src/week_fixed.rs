//! Protocol step 2, lay down what's fixed (`weekFixed.js`; GEN-2.1 to GEN-2.10). Reads the grid
//! the build starts from: locked cells, fixed and recurring activities, special events and
//! elective sets, and in "fill the open cells" every filled cell, are kept as they are and counted
//! in the ledgers; locked Open cells and not-at-camp cells are set aside; every other cell is one
//! the build may fill (its options are step 3's, [`crate::week_options`]).

use std::collections::BTreeSet;
use std::rc::Rc;

use serde_json::Value;

use crate::at_camp::at_camp;
use crate::check_inputs::ElectivePlace;
use crate::js::text;
use crate::kept::{Run, keeps, lock_key, runs_of};
use crate::week_options::fillable;
use crate::week_state::{Act, Day, Group, Kept, Place, Slot, Table, WeekState};

/// What a kept item is to the build, read once from the grid's own record of it.
enum Item {
    /// An activity running this week.
    Activity(Act),
    /// Something the build doesn't place, and where it is: a fixed or recurring activity, or one
    /// off this week (GEN-2.10); a trip or an event is nowhere.
    At(Option<Place>),
    /// An elective set: its id as text, and where its offerings are.
    Electives(String, Vec<ElectivePlace>),
}

impl Item {
    fn read(st: &WeekState, item: &Value) -> Self {
        let id_text = text(item.get("id"));
        let id = item.get("id").unwrap_or(&Value::Null);
        let at = |l: Option<&Value>| Self::At(l.and_then(|l| st.board.place_with_id(l)));
        match text(item.get("kind")).as_str() {
            "A" => st
                .board
                .act_called(&id_text)
                .map_or_else(|| at(st.model.every_activity.get(id)), Self::Activity),
            "F" | "R" => at(st.model.set_time_location.get(id)),
            "E" => {
                let places = st.model.elective_places.get(id).cloned();
                Self::Electives(id_text, places.unwrap_or_default())
            }
            _ => Self::At(None),
        }
    }
}

/// GEN-2.1, 2.2, 2.9, 2.10: a kept run goes into the ledgers. An activity running this week counts
/// toward weekly totals, once a day and its place; an elective set takes up each of its offerings'
/// places (one group per division taking it); anything else only takes up its place.
fn keep_run(st: &mut WeekState, d: Day, g: Group, run: &Run) {
    let board = Rc::clone(&st.board);
    let item = Item::read(st, &run.item);
    let periods = board.periods_of(d).iter().skip(run.first).take(run.length);
    for (i, &p) in periods.enumerate() {
        let k = board.cell(g, p);
        st.kept_keys.set(k, ());
        let kept = Kept {
            item: run.item.clone(),
            head: i == 0,
        };
        st.kept_cells.set(k, kept);
        match &item {
            &Item::Activity(a) => {
                st.assigned.set(k, a);
                if i > 0 {
                    st.span_tails.set(k, ());
                }
                st.join_activity(a, g, p);
                if let Some(l) = board.place_of(a) {
                    st.occupy(l, g, p, Some(a));
                }
            }
            &Item::At(Some(l)) => st.occupy(l, g, p, None),
            Item::At(None) => {}
            Item::Electives(set, places) => {
                for place in places {
                    st.occupy_elective(set, place, g, p);
                }
            }
        }
    }
    if let Item::Activity(a) = item {
        st.count_session(a, g, d);
    }
}

/// One group's row of one day: what it keeps goes into the ledgers, the rest is sorted into
/// locked Open (GEN-2.5, 2.7), away (GEN-2.6) and the cells to fill (GEN-3.10 picks among
/// overlapping ones).
fn read_row(st: &mut WeekState, d: Day, g: Group) {
    let board = Rc::clone(&st.board);
    let id = board.group_id(g);
    let Some(day) = st.model.days.get(board.day_number(d)) else {
        return;
    };
    let Some(row) = day.cells.get(id) else {
        return;
    };
    let mut runs = runs_of(row);
    runs.retain(|run| keeps(&st.model, day, id, run));
    let covered: BTreeSet<usize> = runs
        .iter()
        .flat_map(|run| run.first..run.first + run.length)
        .collect();
    let group = st.model.groups.get(id);
    let mut open: Vec<(usize, Slot)> = Vec::new();
    let cells = day.blocks.iter().zip(board.periods_of(d));
    for (b, (block, &period)) in cells.enumerate() {
        if covered.contains(&b) {
            continue;
        }
        let cell = board.cell(g, period);
        let lock = lock_key(&day.date, id, &block.key());
        let Some(group) = group.filter(|_| !st.model.locks.contains(&lock)) else {
            st.locked_open.set(cell, ());
            continue;
        };
        if at_camp(group.availability.as_str(), block.part_of_day.as_str()) {
            let slot = Slot {
                group: g,
                day: d,
                period,
                cell,
            };
            open.push((b, slot));
        } else {
            st.away.set(cell, ());
        }
    }
    for run in &runs {
        keep_run(st, d, g, run);
    }
    let blocks: Vec<usize> = open.iter().map(|&(b, _)| b).collect();
    let chosen = fillable(st, d, &blocks, &covered, board.eligible(g));
    for (b, slot) in open {
        st.free_slots.push(slot);
        if chosen.contains(&b) {
            st.open_slots.push(slot);
        } else {
            st.busy_then.set(slot.cell, slot);
        }
    }
}

/// Step 2: reads every group's row of every day into the ledgers, and sets out the cells to
/// fill: open slots (to fill now), free slots (every Open, at-camp, unlocked cell, in order),
/// busy then (left out because the group is busy at an overlapping time), locked Open and away.
pub fn read_grid(st: &mut WeekState) {
    let board = Rc::clone(&st.board);
    for g in board.grid_groups() {
        for d in board.week_days() {
            read_row(st, d, g);
        }
    }
    let mut by_group = Table::filled(board.group_count(), Vec::new());
    let mut by_period = Table::filled(board.period_count(), Vec::new());
    for (i, s) in st.open_slots.iter().enumerate() {
        st.to_fill.insert(s.cell);
        if let Some(list) = by_group.get_mut(s.group) {
            list.push(i);
        }
        if let Some(list) = by_period.get_mut(s.period) {
            list.push(i);
        }
    }
    st.empty_cells = i64::try_from(st.open_slots.len()).unwrap_or(i64::MAX);
    st.open_slots_by_group = by_group;
    st.open_slots_by_period = by_period;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use serde_json::json;

    fn camp(rows: &str, locks: Value, mode: &str) -> Value {
        json!({
            "programId": "p", "weekId": "w", "mode": mode, "locks": locks,
            "groups": [
                { "id": "g1", "name": "Bunk 1", "division": "jr" },
                { "id": "g2", "name": "Bunk 2", "division": "jr", "availability": "MorningOnly" }
            ],
            "activities": [
                { "id": "hike", "name": "Hike", "length": 2, "location": "trail", "groupsAtOnce": 2 },
                { "id": "swim", "name": "Swim", "location": "lake", "groupsAtOnce": 1 }
            ],
            "locations": [{ "id": "lake", "groupsThatFit": 1 }, { "id": "trail", "groupsThatFit": 2 }],
            "days": [{ "dateValue": "2026-07-06",
                "blocks": [
                    { "id": "b0", "startTime": "09:00", "endTime": "10:00" },
                    { "id": "b1", "startTime": "10:00", "endTime": "11:00" },
                    { "id": "b2", "startTime": "13:00", "endTime": "14:00" }
                ],
                "groups": [{ "id": "g1" }, { "id": "g2" }],
                "items": [{ "kind": "A", "id": "hike", "name": "Hike" }, { "kind": "A", "id": "swim", "name": "Swim" }],
                "rows": rows.split(';').collect::<Vec<_>>() }]
        })
    }

    fn grid(c: &Value) -> WeekState {
        let mut st = WeekState::new(&read_setup(c).unwrap());
        read_grid(&mut st);
        st
    }

    /// GEN-2.1, 2.2, 2.10: a fixed and a recurring activity, an elective set and an activity off
    /// this week each take up their place and count toward nothing else.
    #[test]
    fn gen_2_1_what_the_build_does_not_place_takes_up_its_place() {
        let mut c = camp("1,2,3;4,,", json!([]), "fillOpen");
        c["fixedActivities"] = json!([{ "id": "flag", "name": "Flag", "location": "lake" }]);
        c["recurringActivities"] = json!([{ "id": "lunch", "name": "Lunch", "location": "lake" }]);
        let art = json!({ "id": "art", "name": "Art", "location": "lake" });
        c["activities"].as_array_mut().unwrap().push(art);
        c["weekExceptions"] = json!([{ "id": "x", "week": "w", "activity": "art" }]);
        c["electiveOfferings"] = json!([{ "electiveSet": "chugim", "activity": "swim" }]);
        c["days"][0]["items"] = json!([
            { "kind": "F", "id": "flag", "name": "Flag" },
            { "kind": "R", "id": "lunch", "name": "Lunch" },
            { "kind": "A", "id": "art", "name": "Art" },
            { "kind": "E", "id": "chugim", "name": "Chugim", "placed": true }
        ]);
        let st = grid(&c);
        assert_eq!(st.kept_cells.len(), 4);
        assert!(st.assigned.is_empty() && st.usage_count.is_empty());
        let lake = st.board.place_with_id(&json!("lake")).unwrap();
        let there = ["b0", "b1", "b2"].map(|b| {
            let there = st.board.place_time(lake, st.period_id(0, b));
            let who = st.place_usage.list(there);
            assert!(who.iter().all(|o| o.act.is_none()));
            who.len()
        });
        assert_eq!(there, [2, 1, 1]);
    }

    /// GEN-2.3: a full build clears what isn't locked; a lock on any cell of a multi-block
    /// activity keeps all of it, counted (GEN-2.9).
    #[test]
    fn gen_2_3_a_lock_on_any_cell_keeps_the_whole_activity() {
        let locks = json!([{ "date": "2026-07-06", "groupId": "g1", "blockId": "b1" }]);
        let st = grid(&camp("1,^,2;,,", locks, "full"));
        let [b0, b1] = ["b0", "b1"].map(|b| st.cell_id("g1", 0, b));
        assert!(st.kept_keys.has(b0) && st.kept_keys.has(b1));
        assert!(st.span_tails.has(b1));
        assert_eq!(st.count(st.group_id("g1"), st.act_id("hike")), 1);
        assert_eq!(st.texts_of(&st.open_slots)[0], "g1|0|b2");
    }

    /// A row holding fewer cells than the day has blocks is Open in the others, and one holding more
    /// has none for them: step 1 gives every row a cell per block.
    #[test]
    fn every_row_has_a_cell_per_block() {
        for row in [",", ",,,,"] {
            let st = grid(&camp(&format!("{row};,,"), json!([]), "full"));
            let own = ["g1|0|b0", "g1|0|b1", "g1|0|b2"];
            assert_eq!(st.texts_of(&st.open_slots)[..3], own);
        }
    }

    /// GEN-2.4: fill the open cells keeps every filled cell.
    #[test]
    fn gen_2_4_fill_open_keeps_every_filled_cell() {
        let st = grid(&camp("1,^,2;,,", json!([]), "fillOpen"));
        assert_eq!(st.kept_keys.len(), 3);
        assert_eq!(st.count(st.group_id("g1"), st.act_id("swim")), 1);
    }

    /// GEN-2.5, GEN-2.6: a locked Open cell stays Open; a cell where the group isn't at camp is
    /// never filled.
    #[test]
    fn gen_2_5_and_2_6_locked_open_and_away() {
        let locks = json!([{ "date": "2026-07-06", "groupId": "g1", "blockId": "b0" }]);
        let mut c = camp(",,;,,", locks, "full");
        c["partsOfDay"] = json!([]);
        let st = grid(&c);
        assert!(st.locked_open.has(st.cell_id("g1", 0, "b0")));
        assert_eq!(st.away.len(), 3);
        assert_eq!(st.texts_of(&st.open_slots), ["g1|0|b1", "g1|0|b2"]);
        assert_eq!(st.empty_cells, 2);
    }
    /// GEN-2.9: a kept activity is known by its id's text: one sent with a null id is the activity
    /// whose id is "null".
    #[test]
    fn gen_2_9_a_kept_activity_by_its_ids_text() {
        let mut c = camp("1,,;,,", json!([]), "fillOpen");
        c["activities"][1]["id"] = json!("null");
        c["days"][0]["items"] = json!([{ "kind": "A", "id": null, "name": "Swim" }]);
        let st = grid(&c);
        assert_eq!(st.held("g1", 0, "b0"), Some("null"));
        assert_eq!(st.count(st.group_id("g1"), st.act_id("null")), 1);
    }
}
