//! Protocol step 2, lay down what's fixed (`weekFixed.js`; GEN-2.1 to GEN-2.10). Reads the grid
//! the build starts from: locked cells, fixed and recurring activities, special events and
//! elective sets, and in "fill the open cells" every filled cell, are kept as they are and counted
//! in the ledgers; locked Open cells and not-at-camp cells are set aside; every other cell is one
//! the build may fill (its options are step 3's, [`crate::week_options`]).

use std::collections::BTreeSet;
use std::rc::Rc;

use serde_json::Value;

use crate::at_camp::at_camp;
use crate::js::text;
use crate::kept::{Run, keeps, lock_key, runs_of};
use crate::week_options::fillable;
use crate::week_state::{Day, Group, Kept, Slot, Table, WeekState};

/// GEN-2.1, 2.2, 2.9, 2.10: a kept run goes into the ledgers. An activity counts toward weekly
/// totals, once a day and its place; a fixed or recurring activity takes up its place; an
/// elective set takes up each of its offerings' places (one group per division taking it); an
/// activity off this week takes up its place and counts toward nothing else.
fn keep_run(st: &mut WeekState, d: Day, g: Group, run: &Run) {
    let board = Rc::clone(&st.board);
    let kind = text(run.item.get("kind"));
    let id = run.item.get("id").cloned().unwrap_or(Value::Null);
    let id_text = text(run.item.get("id"));
    let act = if kind == "A" {
        board.act_called(&id_text)
    } else {
        None
    };
    // Where something the build doesn't place is, by its own record.
    let place = match kind.as_str() {
        "F" | "R" => st.model.set_time_location.get(&id),
        "A" if act.is_none() => st.model.every_activity.get(&id),
        _ => None,
    }
    .and_then(|l| board.place_with_id(l));
    let offered = if kind == "E" {
        st.model.elective_places.get(&id).cloned()
    } else {
        None
    }
    .unwrap_or_default();
    let periods = board.periods_of(d).iter().skip(run.first).take(run.length);
    for (i, &p) in periods.enumerate() {
        let k = board.cell(g, p);
        st.kept_keys.set(k, ());
        let kept = Kept {
            item: run.item.clone(),
            head: i == 0,
        };
        st.kept_cells.set(k, kept);
        for place in &offered {
            st.occupy_elective(&id_text, place, g, p);
        }
        if let Some(a) = act {
            st.assigned.set(k, a);
            if i > 0 {
                st.span_tails.set(k, ());
            }
            st.join_activity(a, g, p);
        }
        if let Some(l) = act.map_or(place, |a| board.place_of(a)) {
            st.occupy(l, g, p, act);
        }
    }
    if let Some(a) = act {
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
    let cells = row.len();
    let runs: Vec<Run> = runs_of(row)
        .into_iter()
        .filter(|run| keeps(&st.model, day, id, run))
        .collect();
    let covered: BTreeSet<usize> = runs
        .iter()
        .flat_map(|run| run.first..run.first + run.length)
        .collect();
    let availability = st.model.groups.get(id).map(|grp| &grp.availability);
    let mut open = Vec::new();
    for (b, (block, &p)) in day.blocks.iter().zip(board.periods_of(d)).enumerate() {
        if b >= cells || covered.contains(&b) {
            continue;
        }
        let k = board.cell(g, p);
        let locked = st
            .model
            .locks
            .contains(&lock_key(&day.date, id, &block.key()));
        match availability {
            Some(_) if locked => st.locked_open.set(k, ()),
            None => st.locked_open.set(k, ()),
            Some(av) if !at_camp(av.as_str(), block.part_of_day.as_str()) => st.away.set(k, ()),
            Some(_) => open.push((b, p, k)),
        }
    }
    for run in &runs {
        keep_run(st, d, g, run);
    }
    let blocks: Vec<usize> = open.iter().map(|(b, _, _)| *b).collect();
    let chosen = fillable(st, d, &blocks, &covered, board.eligible(g));
    for (b, period, cell) in open {
        let slot = Slot {
            group: g,
            day: d,
            period,
            cell,
        };
        st.free_slots.push(slot);
        if chosen.contains(&b) {
            st.open_slots.push(slot);
        } else {
            st.busy_then.set(cell, slot);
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
}
