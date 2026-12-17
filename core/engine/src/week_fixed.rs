//! Protocol step 2, lay down what's fixed (`weekFixed.js`; GEN-2.1 to GEN-2.10). Reads the grid
//! the build starts from: locked cells, fixed and recurring activities, special events and
//! elective sets, and in "fill the open cells" every filled cell, are kept as they are and counted
//! in the ledgers; locked Open cells and not-at-camp cells are set aside; every other cell is one
//! the build may fill (its options are step 3's, [`crate::week_options`]).

use std::collections::BTreeSet;

use serde_json::Value;

use crate::at_camp::at_camp;
use crate::js::{JsMap, Ledger, text};
use crate::kept::{Run, keeps, lock_key, runs_of};
use crate::week_options::fillable;
use crate::week_state::{Slot, WeekState, block_text, cell_key};

/// GEN-2.1, 2.2, 2.9, 2.10: a kept run goes into the ledgers. An activity counts toward weekly
/// totals, once a day and its place; a fixed or recurring activity takes up its place; an
/// elective set takes up each of its offerings' places (one group per division taking it); an
/// activity off this week takes up its place and counts toward nothing else.
fn keep_run(st: &mut WeekState, d: usize, group: &Value, run: &Run) {
    let g = text(Some(group));
    let kind = text(run.item.get("kind"));
    let id = run.item.get("id").cloned().unwrap_or(Value::Null);
    let id_text = text(run.item.get("id"));
    let act = if kind == "A" {
        st.act_by_id(&id_text)
    } else {
        None
    };
    let blocks: Vec<String> = st
        .blocks_of(d)
        .iter()
        .skip(run.first)
        .take(run.length)
        .map(block_text)
        .collect();
    for (i, b) in blocks.iter().enumerate() {
        let k = cell_key(&g, d, b);
        st.kept_keys.set(k.clone(), ());
        st.kept_cells.set(k.clone(), (run.item.clone(), i == 0));
        if kind == "F" || kind == "R" {
            if let Some(loc) = st.model.set_time_location.get(&id).cloned() {
                st.occupy(&loc, &g, d, b, None);
            }
        } else if kind == "E" {
            let places = st
                .model
                .elective_places
                .get(&id)
                .cloned()
                .unwrap_or_default();
            for place in &places {
                st.occupy_elective(&id_text, place, &g, d, b);
            }
        } else if let Some(a) = act.and_then(|a| st.acts.get(a)).cloned() {
            st.assigned.set(k.clone(), text(Some(&a.id)));
            if i > 0 {
                st.span_tails.set(k, ());
            }
            st.occupy(&a.location_id, &g, d, b, Some(&a));
            st.join_activity(&a, &g, d, b);
        } else if kind == "A"
            && let Some(loc) = st.model.every_activity.get(&id).cloned()
        {
            st.occupy(&loc, &g, d, b, None);
        }
    }
    if let Some(a) = act.and_then(|a| st.acts.get(a)) {
        let a = text(Some(&a.id));
        WeekState::bump(&mut st.usage_count, &format!("{g}|{a}"), 1);
        WeekState::bump(&mut st.daily_usage, &format!("{g}|{d}|{a}"), 1);
    }
}

/// One group's row of one day: what it keeps goes into the ledgers, the rest is sorted into
/// locked Open (GEN-2.5, 2.7), away (GEN-2.6) and the cells to fill (GEN-3.10 picks among
/// overlapping ones).
fn read_row(st: &mut WeekState, d: usize, group: &Value) {
    let Some(day) = st.days().get(d) else {
        return;
    };
    let row = day.cells.get(group).cloned().unwrap_or_default();
    let date = day.date.clone();
    let runs: Vec<Run> = runs_of(&row)
        .into_iter()
        .filter(|run| keeps(&st.model, day, group, run))
        .collect();
    let mut covered = BTreeSet::new();
    for run in &runs {
        keep_run(st, d, group, run);
        covered.extend(run.first..run.first + run.length);
    }
    let g = text(Some(group));
    let availability = st
        .model
        .groups
        .get(group)
        .map(|grp| grp.availability.clone());
    let blocks = st.blocks_of(d).to_vec();
    let mut open = Vec::new();
    for b in 0..row.len() {
        if covered.contains(&b) {
            continue;
        }
        let Some(block) = blocks.get(b) else {
            continue;
        };
        let k = cell_key(&g, d, &block_text(block));
        let locked = st.model.locks.contains(&lock_key(
            &date,
            group,
            &block.id.clone().unwrap_or(Value::Null),
        ));
        match &availability {
            Some(_) if locked => st.locked_open.set(k, ()),
            None => st.locked_open.set(k, ()),
            Some(av) if !at_camp(av.as_str(), block.part_of_day.as_str()) => {
                st.away.set(k, ());
            }
            Some(_) => open.push(b),
        }
    }
    let eligible: Vec<usize> = (0..st.acts.len())
        .filter(|&i| st.acts.get(i).is_some_and(|a| st.eligible(a, group)))
        .collect();
    let chosen = fillable(st, d, &open, &covered, &eligible);
    for b in open {
        let Some(block) = blocks.get(b) else {
            continue;
        };
        let slot = Slot {
            group: group.clone(),
            g: g.clone(),
            day: d,
            block: block_text(block),
            eligible: eligible.clone(),
        };
        st.free_slots.push(slot.clone());
        if chosen.contains(&b) {
            st.open_slots.push(slot);
        } else {
            st.busy_then.set(WeekState::key_of(&slot), slot);
        }
    }
}

/// Step 2: reads every group's row of every day into the ledgers, and sets out the cells to
/// fill: open slots (to fill now), free slots (every Open, at-camp, unlocked cell, in order),
/// busy then (left out because the group is busy at an overlapping time), locked Open and away.
pub fn read_grid(st: &mut WeekState) {
    for group in st.model.group_ids.clone() {
        for d in 0..st.days().len() {
            if st.days().get(d).is_some_and(|day| day.cells.has(&group)) {
                read_row(st, d, &group);
            }
        }
    }
    let mut by_key = Ledger::new();
    let mut by_group: JsMap<Vec<usize>> = JsMap::new();
    let mut by_period: Ledger<Vec<usize>> = Ledger::new();
    for (i, s) in st.open_slots.iter().enumerate() {
        by_key.set(WeekState::key_of(s), ());
        match by_group.get_mut(&s.group) {
            Some(list) => list.push(i),
            None => by_group.set(s.group.clone(), vec![i]),
        }
        let pk = format!("{}|{}", s.day, s.block);
        match by_period.get_mut(&pk) {
            Some(list) => list.push(i),
            None => by_period.set(pk, vec![i]),
        }
    }
    st.empty_cells = i64::try_from(st.open_slots.len()).unwrap_or(i64::MAX);
    st.open_slot_by_key = Some(by_key);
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

    fn keys(slots: &[Slot]) -> Vec<String> {
        slots.iter().map(WeekState::key_of).collect()
    }

    /// GEN-2.3: a full build clears what isn't locked; a lock on any cell of a multi-block
    /// activity keeps all of it, counted (GEN-2.9).
    #[test]
    fn gen_2_3_a_lock_on_any_cell_keeps_the_whole_activity() {
        let locks = json!([{ "date": "2026-07-06", "groupId": "g1", "blockId": "b1" }]);
        let st = grid(&camp("1,^,2;,,", locks, "full"));
        assert!(st.kept_keys.has("g1|0|b0") && st.kept_keys.has("g1|0|b1"));
        assert!(st.span_tails.has("g1|0|b1"));
        assert_eq!(st.count("g1", "hike"), 1);
        assert_eq!(keys(&st.open_slots)[0], "g1|0|b2");
    }

    /// GEN-2.4: fill the open cells keeps every filled cell.
    #[test]
    fn gen_2_4_fill_open_keeps_every_filled_cell() {
        let st = grid(&camp("1,^,2;,,", json!([]), "fillOpen"));
        assert_eq!(st.kept_keys.len(), 3);
        assert_eq!(st.count("g1", "swim"), 1);
    }

    /// GEN-2.5, GEN-2.6: a locked Open cell stays Open; a cell where the group isn't at camp is
    /// never filled.
    #[test]
    fn gen_2_5_and_2_6_locked_open_and_away() {
        let locks = json!([{ "date": "2026-07-06", "groupId": "g1", "blockId": "b0" }]);
        let mut c = camp(",,;,,", locks, "full");
        c["partsOfDay"] = json!([]);
        let st = grid(&c);
        assert!(st.locked_open.has("g1|0|b0"));
        assert_eq!(st.away.len(), 3);
        assert_eq!(keys(&st.open_slots), vec!["g1|0|b1", "g1|0|b2"]);
        assert_eq!(st.empty_cells, 2);
    }
}
