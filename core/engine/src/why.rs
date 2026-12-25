//! Protocol step 9 as a whole, write the why (`engine.js` from checkWeek on the week kept to its
//! answer): the finished week checked ([`crate::checks`]), each dot, Open cell and note said in
//! the camp's words ([`crate::words`]), its measure ([`crate::measure`]) and the notes kept with
//! it ([`crate::notes`]). [`state`] answers as the rulebook's step 9 cases hold it
//! (`rulebook/js/steps.js` whyState).

use serde_json::{Value, json};

use crate::checks::{CheckModel, ShownDay, WhenNone, check_week, targets, write};
use crate::js::{JsMap, text, truthy};
use crate::measure::measure_week;
use crate::notes::{notes_of, why_of};
use crate::read::{Model, read_setup};
use crate::setup::{list, read_parts_of_day};
use crate::terms::Terms;
use crate::week_rules::OpenWhy;
use crate::words::{self, Named, blank_setup_note, floor_note};

/// What the build hands step 9 beside the camp: the finished week (a week case's `week`: its
/// days, Open cells with their codes and blank settings), the placements it kept as the
/// director's (`given.locked`) and what the floor found (`given.floor`).
pub struct Finished<'a> {
    /// The week as built.
    pub week: &'a Value,
    /// The placements kept ("date|groupId|firstBlockId").
    pub locked: Vec<String>,
    /// What step 8's floor found, its reason as a code (`given.floor`).
    pub floor: Option<&'a Value>,
}

/// WEEK-1.7: a season that numbers its days says them from the first day of its week (the
/// case's `dayNaming`, as a screen sets `c/dayNames` for its season), read as JavaScript's
/// arithmetic reads it: a first day of null means days are named; one missing or not a number is
/// NaN ("Day NaN").
pub(crate) fn numbered_from(camp: &Value) -> Option<f64> {
    let naming = camp.get("dayNaming")?;
    if !truthy(naming.get("numbered")) {
        return None;
    }
    match naming.get("firstDay") {
        Some(Value::Null) => None,
        None => Some(f64::NAN),
        Some(Value::Number(n)) => Some(n.as_f64().unwrap_or(f64::NAN)),
        Some(Value::Bool(b)) => Some(f64::from(u8::from(*b))),
        Some(Value::String(t)) => {
            let t = t.trim();
            Some(if t.is_empty() {
                0.0
            } else {
                t.parse().unwrap_or(f64::NAN)
            })
        }
        Some(_) => Some(f64::NAN),
    }
}

/// The checks' model of a camp (`engine.js` checkModel): its setup as step 1 read it, its time
/// blocks' parts of day, and the placements kept as the director's.
pub fn check_model<'a>(
    camp: &Value,
    model: &'a Model,
    parts: &JsMap<Value>,
    locked: Vec<String>,
) -> CheckModel<'a> {
    CheckModel::new(camp, model, parts, locked, numbered_from(camp))
}

/// GEN-9.3: why a cell is Open, in camp words (`engine.js` openCells' reason): the named group
/// (the cell's own, or for `minCost` and `trade` the group left short) and, for those, the
/// activity, by their names in setup ("" when setup has none).
pub fn open_reason(
    model: &Model,
    t: &Terms,
    why: OpenWhy,
    named: &Value,
    activity: Option<&Value>,
) -> String {
    let activity = activity
        .and_then(|id| model.acts.iter().rev().find(|a| a.id == *id))
        .map(|a| text(Some(&a.name)))
        .unwrap_or_default();
    let n = Named {
        group: model
            .groups
            .get(named)
            .map(|g| text(Some(&g.name)))
            .unwrap_or_default(),
        activity,
        ..Named::default()
    };
    words::open_reason(why, &n, t)
}

/// Step 9 on a camp's finished week, as the step 9 cases hold it; null when setup stops the
/// build at step 1.
pub fn state(camp: &Value, done: &Finished<'_>) -> Value {
    let Ok(model) = read_setup(camp) else {
        return Value::Null;
    };
    let t = Terms::new(camp.get("campWords"));
    let replaced = list(camp.get("replacedDates"));
    let days: Vec<ShownDay> = list(done.week.get("days"))
        .iter()
        .filter(|d| !d.get("dateValue").is_some_and(|v| replaced.contains(v)))
        .map(ShownDay::read)
        .collect();
    let parts = read_parts_of_day(camp.get("timeBlocks"));
    let check = check_model(camp, &model, &parts, done.locked.clone());
    let checked = check_week(&days, &check, &t);

    let week = done.week;
    let open_cells = list(week.get("openCells"));
    let open_reasons: Vec<String> = open_cells
        .iter()
        .map(|c| {
            let short = c.get("shortGroupId").filter(|v| truthy(Some(v)));
            let named = short.or(c.get("groupId")).cloned().unwrap_or_default();
            let activity = short.and(c.get("shortActivityId"));
            let why = OpenWhy::read(&text(c.get("why")));
            why.map_or_else(String::new, |why| {
                open_reason(&model, &t, why, &named, activity)
            })
        })
        .collect();
    let setup_notes: Vec<String> = model
        .setup_blank
        .iter()
        .map(|(field, _, name)| blank_setup_note(field, &text(Some(name)), &t))
        .collect();
    let notes = notes_of(open_cells, list(week.get("setupBlank")), done.floor);
    let floor_reason = notes
        .get("floor")
        .filter(|f| f.is_object())
        .map_or(Value::Null, |f| {
            let name = if truthy(f.get("name")) {
                text(f.get("name"))
            } else {
                String::new()
            };
            Value::from(floor_note(
                &text(f.get("kind")),
                &name,
                f.get("built"),
                f.get("imported"),
                &t,
            ))
        });
    let measure = measure_week(&checked, &model.acts, &check, &days);

    let mut out = write(&checked, &days, WhenNone::Empty);
    out.extend(targets(&model.acts));
    out.insert("wholeFlags".into(), json!(checked.whole));
    out.insert("openReasons".into(), json!(open_reasons));
    out.insert("setupNotes".into(), json!(setup_notes));
    out.insert("floorReason".into(), floor_reason);
    out.insert("measure".into(), measure.json());
    out.insert("notes".into(), notes.clone());
    out.insert("why".into(), why_of(&notes, camp, &t));
    Value::Object(out)
}
