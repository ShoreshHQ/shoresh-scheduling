//! Step 7 of the protocol, never blank (`docs/engine/protocol.md`, GEN-7.1 to 7.8;
//! `weekNeverBlank.js`). It runs after the repairs (step 8, part 1) and before the search (step 8,
//! part 2), on every cell still empty ("How the passes depend on each other").
//!
//! Why it exists ("Why each pass exists"): the desktop left 30% of cells empty on the 400 camps;
//! Greg's decision 7 was "Never a blank cell", filled with the least-bad choice and flagged. Since
//! PR #146 it uses only activities the group is set up for and bends only the weekly max, so a
//! cell nothing allowed fits stays Open for the search.

use serde_json::Value;

use crate::setup::Activity;
use crate::week_options::{allowed, busy_at, tie_of};
use crate::week_rules::{lex_less, priority_rank, rule};
use crate::week_state::{Slot, WeekState};

/// GEN-7.1 to 7.5, 7.8 (`weekNeverBlank.js` neverBlank): each cell of `slots` still empty gets an
/// activity the group is set up for (7.2) that fits every limit, bending only its weekly max
/// (7.3): smallest overage first, then high priority, then the one the group has had least, then
/// the tie key (7.4). Nothing allowed fits: the cell stays Open (7.8). Its dots come from the
/// checks on the finished week, like any other cell's.
pub fn never_blank(st: &mut WeekState, slots: &[Slot]) {
    let acts: Vec<Activity> = st.acts.clone();
    for u in slots {
        if st.assigned.has(&WeekState::key_of(u)) {
            continue;
        }
        st.tell(|_| crate::progress::Now::at_cell("blank", 7, u, Value::Null, Value::Null));
        st.pause();
        let mut best: Option<(&Activity, [f64; 4])> = None;
        for act in &acts {
            // GEN-7.2: never an activity the group isn't set up for.
            if !st.eligible(act, &u.group) {
                continue;
            }
            // GEN-7.1: a limit forbids it (None); only the weekly max may bend.
            let Some(bends) = allowed(st, act, &u.group, u.day, &u.block) else {
                continue;
            };
            let id = crate::js::text(Some(&act.id));
            let had = f64::from(st.count(&u.g, &id));
            // GEN-7.3: how far over its weekly max it goes (the bend's only measure). `max` is
            // there whenever the weekly max bends (`check` notes it only then).
            let over = if bends.contains(&rule::WEEKLY_MAX) {
                had + 1.0 - act.max.unwrap_or(f64::NAN)
            } else {
                0.0
            };
            // A cell with no draw ranks as `undefined` does in JavaScript: never less.
            let tie = tie_of(st, u, act).unwrap_or(f64::NAN);
            let rank = [over, f64::from(priority_rank(act.priority)), had, tie];
            if best.as_ref().is_none_or(|(_, r)| lex_less(&rank, r)) {
                best = Some((act, rank));
            }
        }
        if let Some((act, _)) = best {
            st.place(act, &u.g, u.day, &u.block);
        }
    }
}

/// GEN-7.6 (`weekNeverBlank.js` finishOpen): a cell left out for an overlapping one that stayed
/// Open isn't busy after all, so it joins the cells to fill and is filled now. Each round frees at
/// least one cell, so the rounds end; there are never more rounds than free cells, plus one.
pub fn finish_open(st: &mut WeekState) {
    let mut round = 0;
    while round <= st.free_slots.len() {
        let freed: Vec<Slot> = st
            .busy_then
            .values()
            .filter(|s| !busy_at(st, &s.g, s.day, &s.block))
            .cloned()
            .collect();
        if freed.is_empty() {
            break;
        }
        for s in &freed {
            let k = WeekState::key_of(s);
            st.busy_then.delete(&k);
            st.open_slots.push(s.clone());
            if let Some(by_key) = st.open_slot_by_key.as_mut() {
                by_key.set(k, ());
            }
            st.empty_cells += 1;
        }
        never_blank(st, &freed);
        round += 1;
    }
}

/// Step 7 as `week.js` runs it: every cell to fill, then the cells freed after it.
pub fn run_never_blank(st: &mut WeekState) {
    let slots = st.open_slots.clone();
    never_blank(st, &slots);
    finish_open(st);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use crate::week_fixed::read_grid;
    use crate::week_options::draw_tie_keys;
    use serde_json::{Value, json};

    /// One group, one day; `blocks` and `activities` as given, every cell Open.
    fn ready(blocks: &Value, activities: &Value) -> WeekState {
        let camp = json!({
            "programId": "p", "weekId": "w",
            "groups": [{ "id": "g1", "name": "Bunk 1" }],
            "activities": activities,
            "days": [{ "dateValue": "2026-07-06", "blocks": blocks,
                       "groups": [{ "id": "g1" }], "items": [], "rows": [""] }]
        });
        let mut st = WeekState::new(&read_setup(&camp).unwrap());
        read_grid(&mut st);
        draw_tie_keys(&mut st);
        st
    }

    fn one_block() -> Value {
        json!([{ "id": "b0", "startTime": "09:00", "endTime": "10:00" }])
    }

    /// GEN-7.8: nothing allowed fits (a max of 0 is a limit, GEN-7.3): the cell stays Open.
    #[test]
    fn gen_7_8_a_cell_nothing_fits_stays_open() {
        let mut st = ready(
            &one_block(),
            &json!([{ "id": "swim", "name": "Swim", "timesPerWeekMax": 0 }]),
        );
        run_never_blank(&mut st);
        assert!(st.assigned.is_empty());
        assert_eq!(st.empty_cells, 1);
    }

    /// GEN-7.3, 7.4: the smallest overage goes first, even over high priority and fewer had.
    #[test]
    fn gen_7_3_smallest_overage_first() {
        let mut st = ready(
            &one_block(),
            &json!([
                { "id": "arts", "name": "Arts", "timesPerWeekMax": 1, "priority": "High" },
                { "id": "swim", "name": "Swim", "timesPerWeekMax": 3 }
            ]),
        );
        // Bunk 1 has had Arts twice (one more is 2 over) and Swim three times (1 over): Swim wins.
        st.usage_count.set("g1|arts".into(), 2);
        st.usage_count.set("g1|swim".into(), 3);
        run_never_blank(&mut st);
        assert_eq!(st.assigned.get("g1|0|b0").map(String::as_str), Some("swim"));
        // With the overage equal, high priority wins over fewer had.
        let mut st = ready(
            &one_block(),
            &json!([
                { "id": "arts", "name": "Arts", "timesPerWeekMax": 3, "priority": "High" },
                { "id": "swim", "name": "Swim", "timesPerWeekMax": 1 }
            ]),
        );
        st.usage_count.set("g1|arts".into(), 3);
        st.usage_count.set("g1|swim".into(), 1);
        run_never_blank(&mut st);
        assert_eq!(st.assigned.get("g1|0|b0").map(String::as_str), Some("arts"));
    }

    /// GEN-7.6: a cell left out for an overlapping one that stayed Open joins the cells to fill
    /// (open cells, their index, the empty count) and is filled; a second pass frees nothing, so
    /// the rounds end. No rulebook case shows the cells to fill after step 7, so this pins them.
    #[test]
    fn gen_7_6_a_cell_left_out_is_filled_after_all() {
        let mut st = ready(
            &json!([
                { "id": "b0", "startTime": "09:00", "endTime": "10:00" },
                { "id": "b1", "startTime": "09:30", "endTime": "10:30" }
            ]),
            &json!([{ "id": "swim", "name": "Swim" }]),
        );
        assert_eq!((st.open_slots.len(), st.busy_then.len()), (1, 1));
        let left_out = st.busy_then.keys().next().cloned().unwrap();
        // The cell chosen stays Open (nothing placed): the one left out is free.
        let empty = st.empty_cells;
        finish_open(&mut st);
        assert!(st.busy_then.is_empty());
        assert_eq!(st.open_slots.len(), 2);
        assert_eq!(WeekState::key_of(&st.open_slots[1]), left_out);
        assert!(st.open_slot_by_key.as_ref().unwrap().has(&left_out));
        assert_eq!(st.assigned.get(&left_out).map(String::as_str), Some("swim"));
        assert_eq!(st.empty_cells, empty);
        let before = st.rule_checks;
        finish_open(&mut st);
        assert_eq!((st.open_slots.len(), st.rule_checks), (2, before));
    }
}
