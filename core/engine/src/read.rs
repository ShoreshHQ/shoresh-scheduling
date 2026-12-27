//! Protocol step 1 as a whole (`engine.js` generateWeekSteps, up to its first build): a camp's
//! setup read into the model every later step builds from, or why it can't be built (GEN-1.3,
//! GEN-1.4, GEN-1.11). [`state`] writes the model as the rulebook's step cases hold it
//! (`rulebook/js/steps.js` readState).

use serde_json::{Map, Value, json};

use crate::check_inputs::{ElectivePlace, every_activity, read_elective_places};
use crate::js::{JsMap, compare_values, num, push_once, text, to_number, truthy};
use crate::order::sort_by;
use crate::sameness::acts_as_built;
use crate::setup::{
    Activity, Day, Group, list, minutes, read_activities, read_days, read_eligibility, read_groups,
    read_locations, read_parts_of_day, read_set_time_locations, short_week_minimums,
};

/// What step 1 read: everything a build works from.
#[derive(Debug, Clone)]
pub struct Model {
    /// The week's days to build, in date order.
    pub days: Vec<Day>,
    /// The camp's normal first day of the week (1 Monday ... 7 Sunday).
    pub first_day: Value,
    /// The groups in setup.
    pub groups: JsMap<Group>,
    /// The groups in setup order, then any the grid has that setup doesn't.
    pub group_ids: Vec<Value>,
    /// The activities running this week, in sort order.
    pub acts: Vec<Activity>,
    /// Who each activity is set up for.
    pub eligibility: JsMap<Vec<Value>>,
    /// How many groups fit at each place.
    pub fit: JsMap<f64>,
    /// Each place's area of camp.
    pub areas: JsMap<String>,
    /// Where each fixed and recurring activity is.
    pub set_time_location: JsMap<Value>,
    /// Where every activity is, running or not.
    pub every_activity: JsMap<Value>,
    /// The locked cells' keys.
    pub locks: Vec<String>,
    /// Where each elective set takes place.
    pub elective_places: JsMap<Vec<ElectivePlace>>,
    /// "full" or "fillOpen".
    pub mode: &'static str,
    /// What seeds the tie-break draws (GEN-3.11): program, week and option.
    pub seed: String,
    /// Other programs' groups at each place, day and block.
    pub other_place: JsMap<f64>,
    /// Other programs' groups doing each activity, day and block.
    pub other_activity: JsMap<f64>,
    /// What other programs are doing at each place, day and block, by name.
    pub other_place_names: JsMap<Vec<Value>>,
    /// GEN-1.5, GEN-1.6: the settings left blank and taken as 1: (field, id, name).
    pub setup_blank: Vec<(&'static str, Value, Value)>,
    /// The dates a special day replaces (GEN-2.8).
    pub replaced: Vec<Value>,
}

/// Why a setup can't be built: no activity running (or none set up), no day to build (or every
/// day a special day), or an option that can't be built.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stop {
    /// GEN-1.3: no activity runs this week.
    NoneRunning,
    /// GEN-1.3: no activity is set up.
    NoneSetUp,
    /// GEN-1.4: every day is a special day.
    EveryDaySpecial,
    /// GEN-1.4: the week has no days.
    NoDays,
    /// GEN-1.11: that option can't be built.
    BadOption,
}

impl Stop {
    /// Its code, as the step cases hold it.
    pub fn code(self) -> &'static str {
        match self {
            Self::NoneRunning => "noneRunning",
            Self::NoneSetUp => "noneSetUp",
            Self::EveryDaySpecial => "everyDaySpecial",
            Self::NoDays => "noDays",
            Self::BadOption => "badOption",
        }
    }
}

const LAST_OPTION: f64 = 9999.0;

/// GEN-1.11: Try another's option: a whole number 1 to 9999, as a number or plain digits; left
/// out, the first.
fn option_of(value: Option<&Value>) -> Option<f64> {
    let option = match value {
        None | Some(Value::Null) => return Some(1.0),
        Some(Value::String(s)) if s.is_empty() => return Some(1.0),
        Some(Value::String(s)) if s.bytes().all(|c| c.is_ascii_digit()) => s.parse::<f64>().ok()?,
        Some(Value::Number(n)) => n.as_f64()?,
        _ => return None,
    };
    (option.fract() == 0.0 && option > 0.0 && option <= LAST_OPTION).then_some(option)
}

/// The most groups present at one moment, from (start, end, groups) spans (`engine.js`
/// mostAtOnce): ends before starts at the same minute.
fn most_at_once(spans: &[(f64, f64, f64)]) -> f64 {
    let mut changes: Vec<(f64, f64)> = Vec::new();
    for (from, to, n) in spans {
        changes.push((*from, *n));
        changes.push((*to, -n));
    }
    sort_by(&mut changes, |a, b| {
        let by = (a.0 - b.0)
            .partial_cmp(&0.0)
            .unwrap_or(std::cmp::Ordering::Equal);
        by.then_with(|| {
            (a.1 - b.1)
                .partial_cmp(&0.0)
                .unwrap_or(std::cmp::Ordering::Equal)
        })
    });
    let (mut now, mut most) = (0.0_f64, 0.0_f64);
    for (_, change) in changes {
        now += change;
        most = most.max(now);
    }
    most
}

type Others = (JsMap<f64>, JsMap<f64>, JsMap<Vec<Value>>);

/// Other programs' groups per place and per activity on each block: the most there at one moment
/// of the block (ADR 0010 §23), and the names of what they do there, alphabetical
/// (`engine.js` otherPrograms).
fn other_programs(entries: Option<&Value>, days: &[Day]) -> Others {
    let mut place_spans: JsMap<Vec<(f64, f64, f64)>> = JsMap::new();
    let mut activity_spans: JsMap<Vec<(f64, f64, f64)>> = JsMap::new();
    let mut place_names: JsMap<Vec<Value>> = JsMap::new();
    let add = |spans: &mut JsMap<Vec<(f64, f64, f64)>>, k: Value, span| match spans.get_mut(&k) {
        Some(list) => list.push(span),
        None => spans.set(k, vec![span]),
    };
    for entry in list(entries) {
        let (Some(start), Some(end)) = (
            minutes(entry.get("startTime")),
            minutes(entry.get("endTime")),
        ) else {
            continue;
        };
        let n = match entry.get("groups") {
            None | Some(Value::Null) => 1.0,
            Some(v) => to_number(v),
        };
        // `!(n > 0)` is also true of NaN.
        if n.is_nan() || n <= 0.0 || end <= start {
            continue;
        }
        for day in days {
            if entry.get("date") != Some(&day.date) {
                continue;
            }
            for block in &day.blocks {
                let Some(b_start) = block.start else { continue };
                // A block with no end reads as 0 there, as JavaScript compares null.
                let b_end = block.end.unwrap_or(0.0);
                if !(b_start < end && start < b_end) {
                    continue;
                }
                let span = (start.max(b_start), end.min(b_end), n);
                let bid = text(Some(&block.key()));
                if truthy(entry.get("locationId")) {
                    let k = Value::from(format!(
                        "{}|{}|{bid}",
                        text(entry.get("locationId")),
                        day.index
                    ));
                    add(&mut place_spans, k.clone(), span);
                    if !place_names.has(&k) {
                        place_names.set(k.clone(), Vec::new());
                    }
                    if let Some(names) = place_names.get_mut(&k) {
                        for name in list(entry.get("names")) {
                            push_once(names, name.clone());
                        }
                    }
                }
                if truthy(entry.get("activityId")) {
                    let k = Value::from(format!(
                        "{}|{}|{bid}",
                        text(entry.get("activityId")),
                        day.index
                    ));
                    add(&mut activity_spans, k, span);
                }
            }
        }
    }
    let busiest = |spans: JsMap<Vec<(f64, f64, f64)>>| {
        let mut out = JsMap::new();
        for (k, list) in spans.iter() {
            out.set(k.clone(), most_at_once(list));
        }
        out
    };
    let mut names_sorted = JsMap::new();
    for (k, names) in place_names.iter() {
        let mut names = names.clone();
        sort_by(&mut names, |a, b| compare_values(Some(a), Some(b)));
        names_sorted.set(k.clone(), names);
    }
    (busiest(place_spans), busiest(activity_spans), names_sorted)
}

/// Groups in setup order, then any group the grid has that setup doesn't, by id.
fn group_order(groups: &JsMap<Group>, days: &[Day]) -> Vec<Value> {
    let mut in_grid = Vec::new();
    for day in days {
        for id in day.cells.keys() {
            push_once(&mut in_grid, id.clone());
        }
    }
    let mut out: Vec<Value> = groups
        .keys()
        .filter(|id| in_grid.contains(id))
        .cloned()
        .collect();
    let mut unknown: Vec<Value> = in_grid.into_iter().filter(|id| !groups.has(id)).collect();
    sort_by(&mut unknown, |a, b| compare_values(Some(a), Some(b)));
    out.extend(unknown);
    out
}

/// The days sent, each with a date: those to build and those a special day replaces, in the
/// order sent (`engine.js` splitReplaced).
pub fn split_replaced(camp: &Value) -> (Vec<&Value>, Vec<&Value>) {
    let replaced_dates = list(camp.get("replacedDates"));
    let is_replaced = |d: &&Value| {
        d.get("dateValue")
            .is_some_and(|v| replaced_dates.contains(v))
    };
    list(camp.get("days"))
        .iter()
        .filter(|d| d.is_object() && truthy(d.get("dateValue")))
        .partition(|d| !is_replaced(d))
}

/// Step 1: a camp (the rulebook's neutral shape) read into the model, or why it can't be built.
pub fn read_setup(camp: &Value) -> Result<Model, Stop> {
    let week_id = camp
        .get("weekId")
        .filter(|v| truthy(Some(v)))
        .cloned()
        .unwrap_or_default();
    let catalog = read_activities(camp.get("activities"), camp.get("weekExceptions"), &week_id);
    let all_days = list(camp.get("days"));
    let closed_ids = catalog.closed_ids;
    let running = short_week_minimums(catalog.running, camp.get("shortWeek"), all_days.len());
    if running.is_empty() {
        return Err(if catalog.total > 0 {
            Stop::NoneRunning
        } else {
            Stop::NoneSetUp
        });
    }
    let groups = read_groups(camp.get("groups"));
    let (to_build, replaced) = split_replaced(camp);
    let replaced: Vec<Value> = replaced
        .iter()
        .map(|d| d.get("dateValue").cloned().unwrap_or_default())
        .collect();
    let days = read_days(&to_build, &read_parts_of_day(camp.get("timeBlocks")));
    if days.is_empty() {
        return Err(if replaced.is_empty() {
            Stop::NoDays
        } else {
            Stop::EveryDaySpecial
        });
    }
    let option = option_of(camp.get("option")).ok_or(Stop::BadOption)?;
    let places = read_locations(camp.get("locations"));
    let mut setup_blank: Vec<(&'static str, Value, Value)> = running
        .iter()
        .filter(|a| a.at_once_blank)
        .map(|a| ("atOnce", a.id.clone(), a.name.clone()))
        .collect();
    for id in &places.blank {
        if running.iter().any(|a| a.location_id == *id) {
            setup_blank.push((
                "fit",
                id.clone(),
                places.names.get(id).cloned().unwrap_or_default(),
            ));
        }
    }
    let mut locks = Vec::new();
    for l in list(camp.get("locks")) {
        // `${date}|${groupId}|${blockId}`: a missing part reads "undefined", as JavaScript writes it.
        let key = ["date", "groupId", "blockId"]
            .map(|p| text(l.get(p)))
            .join("|");
        if !locks.contains(&key) {
            locks.push(key);
        }
    }
    let (other_place, other_activity, other_place_names) =
        other_programs(camp.get("otherPrograms"), &days);
    let program = if truthy(camp.get("programId")) {
        text(camp.get("programId"))
    } else {
        String::new()
    };
    let week = if truthy(Some(&week_id)) {
        text(Some(&week_id))
    } else {
        String::new()
    };
    let eligibility = read_eligibility(&running, camp.get("eligibilities"), &groups);
    Ok(Model {
        first_day: camp
            .get("firstDay")
            .filter(|v| truthy(Some(v)))
            .cloned()
            .unwrap_or(json!(1)),
        group_ids: group_order(&groups, &days),
        eligibility,
        fit: places.fit,
        areas: places.areas,
        set_time_location: read_set_time_locations(
            camp.get("fixedActivities"),
            camp.get("recurringActivities"),
        ),
        every_activity: every_activity(camp.get("activities")),
        locks,
        elective_places: read_elective_places(
            camp.get("electiveOfferings"),
            camp.get("activities"),
            camp.get("programs"),
            &closed_ids,
        ),
        mode: if camp.get("mode").and_then(Value::as_str) == Some("fillOpen") {
            "fillOpen"
        } else {
            "full"
        },
        seed: format!("{program}|{week}|{}", crate::canonical::js_number(option)),
        other_place,
        other_activity,
        other_place_names,
        setup_blank,
        replaced,
        days,
        groups,
        acts: running,
    })
}

fn pairs<V>(map: &JsMap<V>, f: impl Fn(&V) -> Value) -> Value {
    Value::Array(map.iter().map(|(k, v)| json!([k, f(v)])).collect())
}

fn opt(x: Option<f64>) -> Value {
    x.map_or(Value::Null, num)
}

fn activity(a: &Activity) -> Value {
    json!({
        "id": a.id, "name": a.name, "locationId": a.location_id, "span": num(a.span),
        "min": num(a.min), "fullMin": num(a.full_min), "max": opt(a.max), "atOnce": opt(a.at_once),
        "atOnceBlank": a.at_once_blank, "sameDivision": a.same_division, "sortOrder": a.sort_order,
        "priority": a.priority,
        "early": a.early.map_or(Value::Null, |(c, d)| json!({ "count": num(c), "byDay": d })),
        "off": a.off,
        "leaders": a.leaders.iter().map(|(id, name)| json!({ "id": id, "name": name })).collect::<Vec<_>>(),
    })
}

/// Step 1's state as the rulebook's step cases hold it (`rulebook/js/steps.js` readState).
pub fn state(read: &Result<Model, Stop>) -> Value {
    let m = match read {
        Err(says) => return json!({ "ok": false, "says": says.code() }),
        Ok(m) => m,
    };
    let days: Vec<Value> = m
        .days
        .iter()
        .map(|d| {
            let blocks: Vec<Value> = d
                .blocks
                .iter()
                .map(|b| {
                    let mut o = Map::new();
                    if let Some(id) = &b.id {
                        o.insert("id".into(), id.clone());
                    }
                    if let Some(name) = &b.name {
                        o.insert("name".into(), name.clone());
                    }
                    o.insert("start".into(), opt(b.start));
                    o.insert("end".into(), opt(b.end));
                    o.insert("partOfDay".into(), b.part_of_day.clone());
                    Value::Object(o)
                })
                .collect();
            json!({
                "index": d.index, "date": d.date, "weekday": d.weekday, "blocks": blocks,
                "cells": pairs(&d.cells, |row| {
                    Value::Array(row.iter().map(|c| Value::from(crate::grid::slot(c.as_ref()))).collect())
                }),
            })
        })
        .collect();
    let as_built: Vec<Value> = acts_as_built(m)
        .iter()
        .map(|a| {
            let mut o =
                json!({ "id": a.id, "locationId": a.location_id, "atOnce": opt(a.at_once) });
            if let (Some(area), Some(obj)) = (&a.area, o.as_object_mut()) {
                obj.insert("area".into(), Value::from(area.clone()));
            }
            o
        })
        .collect();
    json!({
        "ok": true,
        "firstDay": m.first_day,
        "mode": m.mode,
        "seed": m.seed,
        "groups": m.groups.values().map(|g| json!({
            "id": g.id, "name": g.name, "division": g.division, "availability": g.availability,
        })).collect::<Vec<_>>(),
        "groupIds": m.group_ids,
        "acts": m.acts.iter().map(activity).collect::<Vec<_>>(),
        "asBuilt": as_built,
        "eligibility": pairs(&m.eligibility, |set| Value::Array(set.clone())),
        "fit": pairs(&m.fit, |n| num(*n)),
        "areas": pairs(&m.areas, |a| Value::from(a.clone())),
        "setTimeLocation": pairs(&m.set_time_location, Clone::clone),
        "everyActivity": pairs(&m.every_activity, Clone::clone),
        "locks": m.locks,
        "electivePlaces": pairs(&m.elective_places, |list| Value::Array(list.iter().map(|p| json!({
            "activityId": p.activity_id,
            "locationId": p.location_id,
            "sessions": m.group_ids.iter().map(|g| json!([g, p.session_of(g)])).collect::<Vec<_>>(),
        })).collect())),
        "otherPlace": pairs(&m.other_place, |n| num(*n)),
        "otherActivity": pairs(&m.other_activity, |n| num(*n)),
        "otherPlaceNames": pairs(&m.other_place_names, |names| Value::Array(names.clone())),
        "days": days,
        "setupBlank": m.setup_blank.iter().map(|(field, id, name)| json!({ "field": field, "id": id, "name": name })).collect::<Vec<_>>(),
        "replaced": m.replaced,
    })
}
