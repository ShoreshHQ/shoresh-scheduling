//! The build's protocol steps as the rulebook's step cases hold them (`rulebook/js/steps.js`
//! ledgerState): step 2, lay down what's fixed, step 3, each cell's options, steps 4 to 6,
//! place by priority, and step 8's first part (8.1-8.8), the desktop's three repairs, step 7,
//! never blank, and step 8's second part (8.10-8.18, with the moves between days, 8.24-8.32), the
//! search, each answered with the build's ledgers as they stand after it.

use serde_json::{Map, Value, json};

use crate::grid::identity;
use crate::js::{Ledger, num};
use crate::read::read_setup;
use crate::week_fixed::read_grid;
use crate::week_never_blank::run_never_blank;
use crate::week_options::{draw_tie_keys, read_early_goals, tie_of};
use crate::week_place::place_by_priority;
use crate::week_repair::{run_repairs, start_repairs};
use crate::week_search::{explain_open, search_week};
use crate::week_state::{Occupant, User, WeekState};

/// How far a build is taken: through step 2, or on through step 3.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Through {
    /// Step 2, lay down what's fixed.
    Fixed,
    /// Step 3, each cell's options.
    Options,
    /// Steps 4 to 6, place by priority, then top up.
    Place,
    /// Step 8, part 1 (8.1-8.8): the desktop's three repairs.
    Repair,
    /// Step 7, never blank.
    NeverBlank,
    /// Step 8, part 2 (8.10-8.18), with the moves between days (8.24-8.32): the search.
    Search,
}

/// GEN-8.8: the most work one Generate may do, over every build it makes (`engine.js` RUN_WORK):
/// rule checks plus cells the search looked at. The first build may use all of it.
pub const RUN_WORK: u64 = 40_000_000;

/// The first build of a camp taken through a step, as its step case holds it; None when the
/// setup can't be built (step 1 says why).
pub fn after(camp: &Value, through: Through) -> Option<Value> {
    let model = read_setup(camp).ok()?;
    let mut st = WeekState::new(&model);
    st.run_work_left = Some(RUN_WORK);
    read_grid(&mut st);
    if through == Through::Fixed {
        return Some(state(&st, through));
    }
    // Step 3 (`week.js`): the tie keys, the repairs' budgets (read by step 8), the early goals.
    draw_tie_keys(&mut st);
    start_repairs(&mut st);
    read_early_goals(&mut st);
    if matches!(
        through,
        Through::Place | Through::Repair | Through::NeverBlank | Through::Search
    ) {
        place_by_priority(&mut st);
    }
    if matches!(
        through,
        Through::Repair | Through::NeverBlank | Through::Search
    ) {
        run_repairs(&mut st);
    }
    if matches!(through, Through::NeverBlank | Through::Search) {
        run_never_blank(&mut st);
    }
    if through == Through::Search {
        search_week(&mut st);
        explain_open(&mut st);
    }
    Some(state(&st, through))
}

fn pairs<V>(map: &Ledger<V>, f: impl Fn(&V) -> Value) -> Value {
    Value::Array(map.iter().map(|(k, v)| json!([k, f(v)])).collect())
}

fn keys<V>(map: &Ledger<V>) -> Value {
    Value::Array(map.keys().map(|k| Value::from(k.clone())).collect())
}

fn occupant(o: &Occupant) -> Value {
    json!({ "groupId": o.group_id, "division": o.division, "actId": o.act_id, "sameDivision": o.same_division })
}

fn user(u: &User) -> Value {
    json!({ "groupId": u.group_id, "division": u.division })
}

/// A 64-bit FNV-1a hash of text's UTF-16 code units, as 16 hex digits (`steps.js` fnv64).
fn fnv64(text: &str) -> String {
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
            st.acts
                .iter()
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
    let mut out = Map::new();
    out.insert(
        "assigned".into(),
        pairs(&st.assigned, |a| Value::from(a.clone())),
    );
    out.insert("spanTails".into(), keys(&st.span_tails));
    out.insert("keptKeys".into(), keys(&st.kept_keys));
    out.insert(
        "usageCount".into(),
        pairs(&st.usage_count, |n| Value::from(*n)),
    );
    out.insert(
        "dailyUsage".into(),
        pairs(&st.daily_usage, |n| Value::from(*n)),
    );
    out.insert(
        "placeUsage".into(),
        pairs(&st.place_usage, |l| l.iter().map(occupant).collect()),
    );
    out.insert(
        "activityUsers".into(),
        pairs(&st.activity_users, |l| l.iter().map(user).collect()),
    );
    out.insert(
        "electiveDivisions".into(),
        pairs(&st.elective_divisions, |l| Value::Array(l.clone())),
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
            let slots = |list: &[crate::week_state::Slot]| -> Value {
                list.iter()
                    .map(|s| Value::from(WeekState::key_of(s)))
                    .collect()
            };
            out.insert("openSlots".into(), slots(&st.open_slots));
            out.insert("freeSlots".into(), slots(&st.free_slots));
            out.insert("busyThen".into(), keys(&st.busy_then));
            out.insert("lockedOpen".into(), keys(&st.locked_open));
            out.insert("away".into(), keys(&st.away));
            out.insert(
                "keptCells".into(),
                Value::Array(
                    st.kept_cells
                        .iter()
                        .map(|(k, (item, head))| json!([k, identity(item), head]))
                        .collect(),
                ),
            );
        }
        Through::Options => {
            out.insert("tieKeys".into(), tie_digest(st));
            out.insert("earlyDays".into(), pairs(&st.early_days, |l| json!(l)));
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
    use super::fnv64;

    /// The digest the step cases keep (`steps.js` fnv64), over UTF-16 code units.
    #[test]
    fn fnv64_as_javascript() {
        assert_eq!(fnv64(""), "cbf29ce484222325");
        assert_eq!(fnv64("a"), "af63dc4c8601ec8c");
    }
}
