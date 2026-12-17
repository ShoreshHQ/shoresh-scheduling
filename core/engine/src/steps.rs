//! The build's protocol steps as the rulebook's step cases hold them (`rulebook/js/steps.js`
//! ledgerState): step 2, lay down what's fixed, and step 3, each cell's options, each answered
//! with the build's ledgers as they stand after it.

use serde_json::{Map, Value, json};

use crate::grid::identity;
use crate::js::{Ledger, num};
use crate::random::hash;
use crate::read::read_setup;
use crate::week_fixed::read_grid;
use crate::week_options::{draw_tie_keys, read_early_goals, tie_of};
use crate::week_state::{Occupant, User, WeekState};

/// How far a build is taken: through step 2, or on through step 3.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Through {
    /// Step 2, lay down what's fixed.
    Fixed,
    /// Step 3, each cell's options.
    Options,
}

/// The first build of a camp taken through a step, as its step case holds it; None when the
/// setup can't be built (step 1 says why).
pub fn after(camp: &Value, through: Through) -> Option<Value> {
    let model = read_setup(camp).ok()?;
    let mut st = WeekState::new(&model);
    read_grid(&mut st);
    if through == Through::Fixed {
        return Some(state(&st, through));
    }
    draw_tie_keys(&mut st);
    read_early_goals(&mut st);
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

/// GEN-3.11: the tie-break draws as a count and one FNV-1a number over them all, in the order
/// the free cells and activities run (`steps.js` tieDigest).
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
    let text = crate::canonical::canonical(&Value::Array(draws.clone()));
    json!({ "count": draws.len(), "digest": hash(&text) })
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
    }
    Value::Object(out)
}
