//! GEN-9.10 (`sameness.js`): a fresh build never depends on an activity's place in the list or its
//! id. It works through the activities in settings order, and an activity alone at its place is
//! built as having no place, its groups at once lowered to the groups that fit. Between twins
//! (the same settings) the name breaks the tie: the one place a name counts. GEN-3.17 and
//! GEN-4.6: off times and areas join the key only when there are some, so a camp with none gets
//! exactly the week it got before.

use std::collections::BTreeSet;

use serde_json::Value;

use crate::canonical::js_number;
use crate::js::{compare_text, compare_values, text, truthy};
use crate::kept::places_kept_off_week;
use crate::read::Model;
use crate::setup::Activity;

/// Where an activity is, for its settings.
#[derive(Debug, Clone, Copy, PartialEq)]
enum At {
    /// At no place setup has.
    NoPlace,
    /// At a place nothing else uses, where this many groups fit.
    Own(f64),
    /// At a place something else uses too.
    Shared,
}

/// The places used by anything but an activity running this week.
fn used_otherwise(model: &Model) -> Vec<Value> {
    // The place or activity a key of other programs' starts with, up to its first "|".
    let first = |k: &Value| {
        let k = text(Some(k));
        Value::from(k.split('|').next().unwrap_or_default())
    };
    let mut places: Vec<Value> = model.set_time_location.values().cloned().collect();
    places.extend(model.other_place.keys().map(first));
    // Another program doing an activity counts against its groups at once, not its place
    // (seed 198).
    for k in model.other_activity.keys() {
        let act = first(k);
        let act = model.acts.iter().find(|a| a.id == act);
        places.extend(act.map(|a| a.location_id.clone()));
    }
    let electives = model.elective_places.values().flatten();
    places.extend(electives.map(|place| place.location_id.clone()));
    // GEN-2.10: an activity off this week that the build keeps has its place.
    places.extend(places_kept_off_week(model));
    places
}

fn place_of(model: &Model, used_otherwise: &[Value], a: &Activity) -> At {
    let place = &a.location_id;
    let fit = model.fit.get(place).filter(|_| truthy(Some(place)));
    let Some(&fit) = fit else {
        return At::NoPlace;
    };
    let here = model.acts.iter().filter(|x| x.location_id == *place);
    if here.count() > 1 || used_otherwise.contains(place) {
        At::Shared
    } else {
        At::Own(fit)
    }
}

/// An activity as a build works with it: with no place when it has one to itself, its groups at
/// once lowered to the groups that fit there; with its area of camp, by its id (of several
/// activities with one, the last that has an area).
fn as_built(model: &Model, a: &Activity, at: At, areas: bool) -> Activity {
    let mut built = a.clone();
    if let At::Own(fit) = at {
        built.location_id = Value::Null;
        built.at_once = Some(a.at_once.map_or(fit, |n| n.min(fit)));
    }
    if areas {
        let mut named = model.acts.iter().rev().filter(|x| x.id == a.id);
        built.area = named.find_map(|x| model.areas.get(&x.location_id).cloned());
    }
    built
}

/// An activity's settings, as text to order by.
fn settings_key(model: &Model, a: &Activity, at: At) -> String {
    let or_any = |n: Option<f64>| n.map_or_else(|| "any".to_owned(), js_number);
    let set_up_for = model.eligibility.get(&a.id);
    let groups = model.group_ids.iter();
    let groups = groups.filter(|g| set_up_for.is_some_and(|set| set.contains(g)));
    let groups: Vec<String> = groups.map(|g| text(Some(g))).collect();
    let mut parts = vec![
        js_number(a.span),
        js_number(a.min),
        or_any(a.max),
        or_any(a.at_once),
        match at {
            At::Shared => format!("at:{}", text(Some(&a.location_id))),
            At::NoPlace | At::Own(_) => String::new(),
        },
        if a.same_division { "same" } else { "" }.to_owned(),
        a.priority.to_owned(),
        a.early
            .map_or_else(String::new, |(n, by)| format!("{}by{by}", js_number(n))),
        groups.join(","),
    ];
    if !a.off.is_empty() {
        let mut off = a.off.clone();
        off.sort_by(|x, y| compare_text(x, y));
        parts.push(format!("off:{}", off.join(",")));
    }
    if let Some(area) = &a.area {
        parts.push(format!("area:{area}"));
    }
    parts.join("/")
}

/// GEN-9.10: the activities as a build works with them, in the order of their settings; the same
/// settings, by name, then id. Activities sharing an id have the last one's place in the order.
/// Areas count only in a camp whose places are in two or more.
pub fn acts_as_built(model: &Model) -> Vec<Activity> {
    let used_otherwise = used_otherwise(model);
    let areas = model.areas.values().collect::<BTreeSet<_>>().len() > 1;
    let mut built: Vec<(String, Activity)> = Vec::new();
    for a in &model.acts {
        let at = place_of(model, &used_otherwise, a);
        let a = as_built(model, a, at, areas);
        let key = settings_key(model, &a, at);
        for (named, _) in built.iter_mut().filter(|(_, x)| x.id == a.id) {
            named.clone_from(&key);
        }
        built.push((key, a));
    }
    built.sort_by(|(ka, a), (kb, b)| {
        compare_text(ka, kb)
            .then_with(|| compare_values(Some(&a.name), Some(&b.name)))
            .then_with(|| compare_values(Some(&a.id), Some(&b.id)))
    });
    built.into_iter().map(|(_, a)| a).collect()
}
