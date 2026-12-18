//! Protocol step 9 as a whole, write the why (`engine.js` from checkWeek on the week kept to its
//! answer): the finished week checked ([`crate::checks`]), each dot, Open cell and note said in
//! the camp's words ([`crate::words`]), its measure ([`crate::measure`]) and the notes kept with
//! it ([`crate::notes`]). [`state`] answers as the rulebook's step 9 cases hold it
//! (`rulebook/js/steps.js` whyState).

use std::collections::HashMap;

use serde_json::{Map, Value, json};

use crate::at_camp::at_camp;
use crate::check_inputs::places_by_id;
use crate::checks::{CheckModel, Checked, ShownDay, check_week};
use crate::js::{JsMap, text, truthy};
use crate::kept::lock_key;
use crate::measure::{Listed, measure_week};
use crate::notes::{notes_of, why_of};
use crate::read::{Model, read_setup};
use crate::setup::{list, read_parts_of_day};
use crate::terms::Terms;
use crate::words::{Named, blank_setup_note, floor_note, open_why, reason_for};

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

fn not_for(model: &Model) -> HashMap<String, Vec<String>> {
    model
        .acts
        .iter()
        .map(|a| {
            let set = model.eligibility.get(&a.id).map_or(&[][..], Vec::as_slice);
            let out = model
                .group_ids
                .iter()
                .filter(|g| !set.contains(g))
                .map(|g| text(Some(g)))
                .collect();
            (text(Some(&a.id)), out)
        })
        .collect()
}

/// WEEK-1.7: a season that numbers its days says them from the first day of its week (the
/// case's `dayNaming`, as a screen sets `c/dayNames` for its season), read as JavaScript's
/// arithmetic reads it: a first day of null means days are named; one missing or not a number is
/// NaN ("Day NaN").
fn numbered_from(camp: &Value) -> Option<f64> {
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
    parts: &'a JsMap<Value>,
    locked: Vec<String>,
) -> CheckModel<'a> {
    let mut divisions = JsMap::new();
    for g in model.groups.values() {
        divisions.set(g.id.clone(), g.division.clone());
    }
    let not_for = not_for(model);
    let m = model;
    CheckModel {
        activities: &m.acts,
        locations: places_by_id(camp.get("locations")),
        divisions,
        every_activity: &m.every_activity,
        set_time_locations: &m.set_time_location,
        elective_places: &m.elective_places,
        not_for,
        is_away: Box::new(move |g, b| {
            m.groups.get(&Value::from(g)).is_some_and(|grp| {
                let part = parts.get(&Value::from(b)).filter(|p| truthy(Some(p)));
                !at_camp(grp.availability.as_str(), part.and_then(Value::as_str))
            })
        }),
        locked,
        is_locked_open: Box::new(move |g, date, b| {
            m.locks.contains(&lock_key(
                &Value::from(date),
                &Value::from(g),
                &Value::from(b),
            ))
        }),
        others_at: Box::new(move |kind, id, d, b| {
            let map = if kind == "place" {
                &m.other_place
            } else {
                &m.other_activity
            };
            map.get(&Value::from(format!("{id}|{d}|{b}")))
                .copied()
                .unwrap_or(0.0)
        }),
        other_names_at: Box::new(move |loc, d, b| {
            m.other_place_names
                .get(&Value::from(format!("{loc}|{d}|{b}")))
                .map(|names| names.iter().map(|n| text(Some(n))).collect())
                .unwrap_or_default()
        }),
        first_day: m.first_day.clone(),
        numbered_from: numbered_from(camp),
    }
}

/// GEN-9.3: why a cell is Open, in camp words (`engine.js` openCells' reason): the named group
/// (the cell's own, or for `minCost` and `trade` the group left short) and, for those, the
/// activity, by their names in setup ("" when setup has none).
pub fn open_reason(
    model: &Model,
    t: &Terms,
    why: &str,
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
    reason_for(open_why(why).unwrap_or_default(), &n, t)
}

/// The week's dots, one entry per cell of each dotted placement (`engine.js` flagCells).
pub fn flag_cells(days: &[ShownDay], checked: &Checked) -> Vec<Value> {
    let mut flags = Vec::new();
    for p in &checked.placements {
        let Some((_, bends)) = checked.bends.iter().find(|(k, _)| *k == p.key) else {
            continue;
        };
        let reason = checked
            .flags
            .iter()
            .find(|(k, _)| *k == p.key)
            .map(|(_, r)| r.clone());
        let Some(day) = days.get(p.d) else { continue };
        for b in p.first..p.first + p.length {
            flags.push(json!({
                "date": day.date_value,
                "groupId": day.group_value(&p.group_id),
                "blockId": day.blocks.get(b).map(|x| x.id_value.clone()),
                "activityId": p.id,
                "bends": bends,
                "reason": reason,
            }));
        }
    }
    flags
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

    let flags = flag_cells(&days, &checked);
    let week = done.week;
    let open_cells = list(week.get("openCells"));
    let open_reasons: Vec<String> = open_cells
        .iter()
        .map(|c| {
            let short = c.get("shortGroupId").filter(|v| truthy(Some(v)));
            let named = short.or(c.get("groupId")).cloned().unwrap_or_default();
            let activity = short.and(c.get("shortActivityId"));
            open_reason(&model, &t, &text(c.get("why")), &named, activity)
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
    let not_for = not_for(&model);
    let listed: Vec<Listed<'_>> = model
        .acts
        .iter()
        .map(|a| Listed {
            act: a,
            not_for: not_for
                .get(&text(Some(&a.id)))
                .map_or(&[][..], Vec::as_slice),
        })
        .collect();
    let measure = measure_week(&checked, &listed, &days);
    let why = why_of(&notes, camp, &t);

    let mut out: Map<String, Value> = checked.rest.clone();
    out.insert("flags".into(), Value::Array(flags));
    out.insert(
        "wholeFlags".into(),
        Value::Array(
            checked
                .whole_flags
                .iter()
                .map(|(k, v)| json!([k, v]))
                .collect(),
        ),
    );
    out.insert("openReasons".into(), json!(open_reasons));
    out.insert("setupNotes".into(), json!(setup_notes));
    out.insert("floorReason".into(), floor_reason);
    out.insert("measure".into(), measure);
    out.insert("notes".into(), notes);
    out.insert("why".into(), why);
    Value::Object(out)
}
