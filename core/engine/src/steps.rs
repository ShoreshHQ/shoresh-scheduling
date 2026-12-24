//! What a Generate went through, written down as the rulebook's cases hold it: each protocol step
//! with the build's ledgers as they stand after it ([`steps_of`], `rulebook/js/steps.js`
//! ledgerState), and what the screen is told ([`progress_of`]). The run itself is
//! [`crate::week_run`]'s.

use serde_json::{Map, Value, json};

use crate::grid::identity;
use crate::js::num;
use crate::progress::Points;
use crate::read::read_setup;
use crate::week_floor::{Reason, floor};
use crate::week_options::tie_of;
use crate::week_run::{RUN_WORK, Run, Through};
use crate::week_state::{Board, Cell, Id, Kept, Ledger, Occupant, Slot, User, WeekState};

impl Through {
    /// The step cases' name for it.
    pub fn name(self) -> &'static str {
        match self {
            Self::Fixed => "2",
            Self::Options => "3",
            Self::Place => "4-6",
            Self::Repair => "8.1-8.8",
            Self::NeverBlank => "7",
            Self::Search => "8.10-8.18",
        }
    }
}

/// What a camp's Generate tells the screen as it builds (`engine.js` generateWeekSteps' yields,
/// each with `watch.now`), as the rulebook's progress cases hold it: `[at, now]` per pause. A
/// setup step 1 stops tells nothing.
pub fn progress_of(camp: &Value) -> Vec<Value> {
    progress_within(camp, RUN_WORK)
}

/// [`progress_of`] with the most work the run may do (GEN-8.8).
pub fn progress_within(camp: &Value, run_work: u64) -> Vec<Value> {
    let Ok(model) = read_setup(camp) else {
        return Vec::new();
    };
    let mut run = Run::new(camp, run_work);
    run.points = Some(Points::default());
    floor(&mut run, &model);
    run.points.map(|p| p.out).unwrap_or_default()
}

/// Every step of a camp's Generate, in the order run, as the step cases hold them
/// (`rulebook/js/steps.js` stepsOf): step 1, each build's steps 2 to 8.10-8.18, and the floor.
pub fn steps_of(camp: &Value) -> Vec<Value> {
    steps_within(camp, RUN_WORK)
}

/// [`steps_of`] with the most work the run may do (GEN-8.8; `generateWeekSteps`' runWork, which a
/// test may set smaller).
pub fn steps_within(camp: &Value, run_work: u64) -> Vec<Value> {
    let read = read_setup(camp);
    let mut out = vec![json!({ "step": "1", "state": crate::read::state(&read) })];
    if let Ok(model) = read {
        let mut write = |n, step: Through, st: &WeekState| {
            out.push(json!({ "step": step.name(), "build": n, "state": state(st, step) }));
        };
        let mut run = Run::new(camp, run_work);
        run.told = Some(&mut write);
        let (found, _) = floor(&mut run, &model);
        let state = found.json(found.reason.map(Reason::code));
        out.push(json!({ "step": "8.19-8.23", "state": state }));
    }
    out
}

/// A ledger as JavaScript's Map writes: each key's text and its value, in the order they went in.
fn pairs<K: Id, V>(
    map: &Ledger<K, V>,
    key: impl Fn(K) -> String,
    value: impl Fn(&V) -> Value,
) -> Value {
    Value::Array(map.iter().map(|(k, v)| json!([key(k), value(v)])).collect())
}

fn keys<V>(board: &Board, map: &Ledger<Cell, V>) -> Value {
    map.keys()
        .map(|k| Value::from(board.cell_text(k)))
        .collect()
}

fn occupant(board: &Board, o: &Occupant) -> Value {
    json!({ "groupId": board.group_text(o.group), "division": board.division_id(o.division),
            "actId": board.text_of(o.act), "sameDivision": o.same_division })
}

fn user(board: &Board, u: &User) -> Value {
    json!({ "groupId": board.group_text(u.group), "division": board.division_id(u.division) })
}

/// A 64-bit FNV-1a hash of text's UTF-16 code units, as 16 hex digits (`steps.js` fnv64).
pub fn fnv64(text: &str) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for unit in text.encode_utf16() {
        h ^= u64::from(unit);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
}

/// GEN-3.11: the tie-break draws as a count, the first and last three, and a 64-bit FNV-1a over
/// them all, in the order the free cells and activities run (`steps.js` tieDigest).
fn tie_digest(st: &WeekState) -> Value {
    let draws: Vec<Value> = st
        .free_slots
        .iter()
        .flat_map(|s| {
            st.board
                .acts()
                .map(move |a| tie_of(st, s, a).map_or(Value::Null, num))
        })
        .collect();
    let first: Vec<Value> = draws.iter().take(3).cloned().collect();
    let last: Vec<Value> = draws
        .iter()
        .skip(draws.len().saturating_sub(3))
        .cloned()
        .collect();
    let text = crate::canonical::canonical(&Value::Array(draws.clone()));
    json!({ "count": draws.len(), "first": first, "last": last, "digest": fnv64(&text) })
}

/// The ledgers as `steps.js` ledgerState writes them after this step.
pub fn state(st: &WeekState, through: Through) -> Value {
    let b: &Board = &st.board;
    let mut out = Map::new();
    out.insert(
        "assigned".into(),
        pairs(&st.assigned, |k| b.cell_text(k), |a| b.text_of(Some(*a))),
    );
    out.insert("spanTails".into(), keys(b, &st.span_tails));
    out.insert("keptKeys".into(), keys(b, &st.kept_keys));
    out.insert(
        "usageCount".into(),
        pairs(
            &st.usage_count,
            |k| b.group_act_text(k),
            |n| Value::from(*n),
        ),
    );
    out.insert(
        "dailyUsage".into(),
        pairs(
            &st.daily_usage,
            |k| b.group_day_act_text(k),
            |n| Value::from(*n),
        ),
    );
    out.insert(
        "placeUsage".into(),
        pairs(
            &st.place_usage,
            |k| b.place_time_text(k),
            |l| l.iter().map(|o| occupant(b, o)).collect(),
        ),
    );
    out.insert(
        "activityUsers".into(),
        pairs(
            &st.activity_users,
            |k| b.act_time_text(k),
            |l| l.iter().map(|u| user(b, u)).collect(),
        ),
    );
    out.insert(
        "electiveDivisions".into(),
        pairs(
            &st.elective_divisions,
            |k| b.place_time_text(k),
            |l| l.iter().map(|&d| b.division_id(d).clone()).collect(),
        ),
    );
    out.insert("emptyCells".into(), Value::from(st.empty_cells));
    out.insert("ruleChecks".into(), Value::from(st.rule_checks));
    out.insert("looksUsed".into(), Value::from(st.looks_used));
    out.insert(
        "leftForNeverBlank".into(),
        Value::from(st.left_for_never_blank),
    );
    match through {
        Through::Fixed => {
            let slots = |list: &[Slot]| -> Value {
                list.iter()
                    .map(|s| Value::from(b.cell_text(s.cell)))
                    .collect()
            };
            out.insert("openSlots".into(), slots(&st.open_slots));
            out.insert("freeSlots".into(), slots(&st.free_slots));
            out.insert("busyThen".into(), keys(b, &st.busy_then));
            out.insert("lockedOpen".into(), keys(b, &st.locked_open));
            out.insert("away".into(), keys(b, &st.away));
            out.insert(
                "keptCells".into(),
                Value::Array(
                    st.kept_cells
                        .iter()
                        .map(|(k, Kept { item, head })| {
                            json!([b.cell_text(k), identity(item), head])
                        })
                        .collect(),
                ),
            );
        }
        Through::Options => {
            out.insert("tieKeys".into(), tie_digest(st));
            let days = pairs(
                &st.early_days,
                |k| b.act_group_text(k),
                |l| l.iter().map(|&d| Value::from(b.day_number(d))).collect(),
            );
            out.insert("earlyDays".into(), days);
        }
        Through::Place | Through::Repair | Through::NeverBlank => {}
        Through::Search => {
            let (open, moves) = crate::week_search::state(st);
            out.insert("openCells".into(), open);
            out.insert("searchMoves".into(), moves);
        }
    }
    Value::Object(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// GEN-8.8: the build from the imported week gets the run's work less everything before it:
    /// the first build's rule checks and cells looked at, and the seeding's rule checks. What
    /// today's JavaScript does with rulebook case floor-009 at each limit (generateWeekSteps with a
    /// smaller runWork): the second build's rule checks and cells looked at, and which build is
    /// kept with how many cells.
    #[test]
    fn gen_8_8_the_second_build_gets_what_the_run_has_left() {
        let cases: Value =
            serde_json::from_str(include_str!("../../../rulebook/cases/week/floor.json")).unwrap();
        let camp = &cases["cases"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["id"] == "floor-009")
            .unwrap()["camp"];
        for (work, checks, looks) in [
            (1830, 8, 9),
            (1834, 11, 9),
            (1838, 14, 9),
            (1845, 24, 9),
            (1860, 26, 12),
        ] {
            let steps = steps_within(camp, work);
            let last = steps
                .iter()
                .find(|s| s["step"] == "8.10-8.18" && s["build"] == 2)
                .unwrap();
            assert_eq!(
                (&last["state"]["ruleChecks"], &last["state"]["looksUsed"]),
                (&Value::from(checks), &Value::from(looks)),
                "run work {work}"
            );
            let floor = &steps.last().unwrap()["state"];
            assert_eq!(
                (&floor["used"], &floor["built"]),
                (&Value::from("seeded"), &Value::from(4))
            );
        }
    }

    /// The digest the step cases keep (`steps.js` fnv64), over UTF-16 code units.
    #[test]
    fn fnv64_as_javascript() {
        assert_eq!(fnv64(""), "cbf29ce484222325");
        assert_eq!(fnv64("a"), "af63dc4c8601ec8c");
    }
}
