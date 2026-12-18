//! GEN-9.10 (`sameness.js`): a fresh build never depends on an activity's place in the list or its
//! id. It works through the activities in settings order, and an activity alone at its place is
//! built as having no place, its groups at once lowered to the groups that fit. Between twins
//! (the same settings) the name breaks the tie: the one place a name counts. GEN-3.17 and
//! GEN-4.6: off times and areas join the key only when there are some, so a camp with none gets
//! exactly the week it got before.

use serde_json::Value;

use crate::canonical::js_number;
use crate::js::{compare_text, compare_values, push_once, text, truthy};
use crate::kept::places_kept_off_week;
use crate::read::Model;
use crate::setup::Activity;

/// How many activities use each place, and the places something else uses too.
fn shared_places(model: &Model) -> (Vec<(Value, usize)>, Vec<Value>) {
    let mut users: Vec<(Value, usize)> = Vec::new();
    for a in &model.acts {
        if truthy(Some(&a.location_id)) {
            match users.iter_mut().find(|(k, _)| *k == a.location_id) {
                Some(u) => u.1 += 1,
                None => users.push((a.location_id.clone(), 1)),
            }
        }
    }
    let mut outside = Vec::new();
    for id in model.set_time_location.values() {
        if truthy(Some(id)) {
            push_once(&mut outside, id.clone());
        }
    }
    let first = |k: &Value| {
        text(Some(k))
            .split('|')
            .next()
            .unwrap_or_default()
            .to_owned()
    };
    for k in model.other_place.keys() {
        push_once(&mut outside, Value::from(first(k)));
    }
    // Another program doing an activity counts against its groups at once, not its place
    // (seed 198).
    for k in model.other_activity.keys() {
        let act = Value::from(first(k));
        if let Some(a) = model.acts.iter().find(|a| a.id == act) {
            push_once(&mut outside, a.location_id.clone());
        }
    }
    for list in model.elective_places.values() {
        for place in list {
            push_once(&mut outside, place.location_id.clone());
        }
    }
    // GEN-2.10: an activity off this week that the build keeps has its place.
    for id in places_kept_off_week(model) {
        push_once(&mut outside, id);
    }
    (users, outside)
}

fn users_of(users: &[(Value, usize)], loc: &Value) -> usize {
    users.iter().find(|(k, _)| k == loc).map_or(0, |u| u.1)
}

/// Each activity's area of camp, only in a camp whose places are in two or more areas.
fn areas_of(model: &Model) -> Vec<(Value, String)> {
    let mut distinct: Vec<&String> = Vec::new();
    for a in model.areas.values() {
        if !distinct.contains(&a) {
            distinct.push(a);
        }
    }
    if distinct.len() < 2 {
        return Vec::new();
    }
    model
        .acts
        .iter()
        .filter_map(|a| {
            model
                .areas
                .get(&a.location_id)
                .map(|area| (a.id.clone(), area.clone()))
        })
        .collect()
}

fn n(x: f64) -> String {
    js_number(x)
}

/// Each activity's settings key, in the activities' order.
fn settings_keys(
    model: &Model,
    users: &[(Value, usize)],
    outside: &[Value],
    areas: &[(Value, String)],
) -> Vec<String> {
    model
        .acts
        .iter()
        .map(|a| {
            let loc = &a.location_id;
            let fit = if truthy(Some(loc)) {
                model.fit.get(loc).copied()
            } else {
                None
            };
            let shared = fit.is_some() && (users_of(users, loc) > 1 || outside.contains(loc));
            let mut at_once = a.at_once.map_or_else(|| "any".to_owned(), n);
            if let (Some(fit), false) = (fit, shared) {
                at_once = n(a.at_once.map_or(fit, |x| x.min(fit)));
            }
            let groups: Vec<String> = model
                .group_ids
                .iter()
                .filter(|g| {
                    model
                        .eligibility
                        .get(&a.id)
                        .is_some_and(|set| set.contains(g))
                })
                .map(|g| text(Some(g)))
                .collect();
            let mut parts = vec![
                n(a.span),
                n(a.min),
                a.max.map_or_else(|| "any".to_owned(), n),
                at_once,
                if shared {
                    format!("at:{}", text(Some(loc)))
                } else {
                    String::new()
                },
                if a.same_division {
                    "same".into()
                } else {
                    String::new()
                },
                a.priority.to_owned(),
                a.early
                    .map_or_else(String::new, |(c, d)| format!("{}by{d}", n(c))),
                groups.join(","),
            ];
            if !a.off.is_empty() {
                let mut off = a.off.clone();
                off.sort_by(|x, y| compare_text(x, y));
                parts.push(format!("off:{}", off.join(",")));
            }
            // A Map by id: the last activity of an id sets it.
            if let Some((_, area)) = areas.iter().rev().find(|(id, _)| *id == a.id) {
                parts.push(format!("area:{area}"));
            }
            parts.join("/")
        })
        .collect()
}

/// GEN-9.10: the activities as a build works with them: in settings-key order (the same key: by
/// name, then id); an activity alone at its place built as having no place, its groups at once
/// lowered to the groups that fit; each with its area of camp in a camp with two or more.
pub fn acts_as_built(model: &Model) -> Vec<Activity> {
    let (users, outside) = shared_places(model);
    let areas = areas_of(model);
    let keys = settings_keys(model, &users, &outside, &areas);
    // `keys.get(a.id)`: a Map by id, so activities sharing an id share the last one's key.
    let key_of = |a: &Activity| {
        model
            .acts
            .iter()
            .zip(&keys)
            .rev()
            .find(|(x, _)| x.id == a.id)
            .map(|(_, k)| k)
    };
    let mut order: Vec<(&String, &Activity)> = model
        .acts
        .iter()
        .filter_map(|a| key_of(a).map(|k| (k, a)))
        .collect();
    order.sort_by(|(ka, a), (kb, b)| {
        compare_text(ka, kb)
            .then_with(|| compare_values(Some(&a.name), Some(&b.name)))
            .then_with(|| compare_values(Some(&a.id), Some(&b.id)))
    });
    order
        .into_iter()
        .map(|(_, built)| {
            let mut a = built.clone();
            // A Map by id: the last activity of an id sets it.
            if let Some((_, area)) = areas.iter().rev().find(|(id, _)| *id == a.id) {
                a.area = Some(area.clone());
            }
            let loc = a.location_id.clone();
            let fit = model.fit.get(&loc).copied();
            match fit {
                Some(fit)
                    if truthy(Some(&loc))
                        && users_of(&users, &loc) <= 1
                        && !outside.contains(&loc) =>
                {
                    a.location_id = Value::Null;
                    a.at_once = Some(a.at_once.map_or(fit, |x| x.min(fit)));
                    a
                }
                _ => a,
            }
        })
        .collect()
}
