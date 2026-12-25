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

/// Where an activity is. `used_otherwise`: the places anything else uses.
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
    // Every setting by name, so a new one can't be left out unnoticed.
    let Activity {
        id,
        location_id,
        span,
        min,
        max,
        at_once,
        same_division,
        priority,
        early,
        off,
        area,
        // Left out on purpose: the name only breaks a tie between twins, a short week's minimum is
        // the one built with, a blank count is built as 1, and the build reads neither the sort
        // order nor who leads it.
        name: _,
        full_min: _,
        at_once_blank: _,
        sort_order: _,
        leaders: _,
    } = a;
    let or_any = |n: &Option<f64>| n.map_or_else(|| "any".to_owned(), js_number);
    let set_up_for = model.eligibility.get(id);
    let groups = model.group_ids.iter();
    let groups = groups.filter(|g| set_up_for.is_some_and(|set| set.contains(g)));
    let groups: Vec<String> = groups.map(|g| text(Some(g))).collect();
    let mut parts = vec![
        js_number(*span),
        js_number(*min),
        or_any(max),
        or_any(at_once),
        match at {
            At::Shared => format!("at:{}", text(Some(location_id))),
            At::NoPlace | At::Own(_) => String::new(),
        },
        if *same_division { "same" } else { "" }.to_owned(),
        (*priority).to_owned(),
        early.map_or_else(String::new, |(n, by)| format!("{}by{by}", js_number(n))),
        groups.join(","),
    ];
    if !off.is_empty() {
        let mut off = off.clone();
        off.sort_by(|x, y| compare_text(x, y));
        parts.push(format!("off:{}", off.join(",")));
    }
    if let Some(area) = area {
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

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::read::read_setup;

    /// The activities as built, each "name@place xGroups at once".
    fn built(activities: Value, more: Value) -> Vec<String> {
        let mut camp = json!({ "groups": [{ "id": "g" }], "activities": activities,
            "locations": [{ "id": "lake", "groupsThatFit": 2, "area": "Shore" },
                          { "id": "hall", "groupsThatFit": 1, "area": "Main" }],
            "timeBlocks": [{ "id": "b0" }],
            "days": [{ "dateValue": "2026-07-06", "blocks": [{ "id": "b0" }],
                       "groups": [{ "id": "g" }], "items": [], "rows": [""] }] });
        for (k, v) in more.as_object().unwrap() {
            camp[k] = v.clone();
        }
        let acts = acts_as_built(&read_setup(&camp).unwrap());
        let said = acts.iter().map(|a| {
            let place = a.location_id.as_str().unwrap_or("-");
            let at_once = a.at_once.map_or("any".to_owned(), js_number);
            format!("{}@{place} x{at_once}", text(Some(&a.name)))
        });
        said.collect()
    }

    /// GEN-9.10: a place an activity has to itself is folded into its groups at once, the lower of
    /// the two; a place two activities use is not. The order is the settings', not the list's or
    /// the ids', and between twins the name's.
    #[test]
    fn gen_9_10_a_place_of_its_own_is_folded_in() {
        let act = |id: &str, name: &str, place: &str, at_once: u32| json!({ "id": id, "name": name, "location": place, "groupsAtOnce": at_once });
        let (swim, arts) = (act("1", "Swim", "lake", 5), act("2", "Arts", "hall", 1));
        let (boat, golf) = (act("3", "Boat", "lake", 5), act("0", "Golf", "", 1));
        let alone = ["Arts@- x1", "Golf@- x1", "Swim@- x2"];
        let list = json!([swim, golf, arts]);
        assert_eq!(
            built(
                list,
                json!({ "locations": [{ "id": "lake", "groupsThatFit": 2 },
            { "id": "hall", "groupsThatFit": 1 }] })
            ),
            alone
        );
        let list = json!([arts, swim, golf]);
        assert_eq!(
            built(
                list,
                json!({ "locations": [{ "id": "lake", "groupsThatFit": 2 },
            { "id": "hall", "groupsThatFit": 1 }] })
            ),
            alone
        );
        let shared = built(json!([swim, boat]), json!({}));
        assert_eq!(shared, ["Boat@lake x5", "Swim@lake x5"]);
    }

    /// GEN-9.10, 4.6: areas of camp join the settings only when the places are in two or more.
    #[test]
    fn gen_4_6_areas_order_twins_only_when_there_are_two() {
        let twins = json!([{ "id": "a", "name": "Zumba", "location": "hall", "groupsAtOnce": 1 },
                           { "id": "b", "name": "Arts", "location": "lake", "groupsAtOnce": 1 }]);
        // Main before Shore.
        assert_eq!(built(twins.clone(), json!({})), ["Zumba@- x1", "Arts@- x1"]);
        let one = json!({ "locations": [{ "id": "lake", "groupsThatFit": 2, "area": "Main" },
                                        { "id": "hall", "groupsThatFit": 1, "area": "Main" }] });
        assert_eq!(built(twins, one), ["Arts@- x1", "Zumba@- x1"]);
    }
    /// GEN-2.10: an activity off this week that the build keeps still uses its place, so it isn't
    /// another's own.
    #[test]
    fn gen_2_10_a_kept_activity_off_this_week_uses_its_place() {
        let list = json!([{ "id": "s", "name": "Swim", "location": "lake", "groupsAtOnce": 5 },
                          { "id": "b", "name": "Boat", "location": "lake" }]);
        let week = |rows: Value| {
            json!({ "mode": "fillOpen", "weekId": "w",
                "weekExceptions": [{ "id": "x", "week": "w", "activity": "b" }],
                "days": [{ "dateValue": "2026-07-06", "blocks": [{ "id": "b0" }],
                           "groups": [{ "id": "g" }], "items": [{ "kind": "A", "id": "b" }],
                           "rows": rows }] })
        };
        assert_eq!(built(list.clone(), week(json!([""]))), ["Swim@- x2"]);
        assert_eq!(built(list, week(json!(["1"]))), ["Swim@lake x5"]);
    }

    /// GEN-3.17, 9.10: the order off times are read in is no setting.
    #[test]
    fn gen_3_17_off_times_in_any_order() {
        let act = |id: &str, name: &str, days: [&str; 2]| {
            let off = |i: usize| json!({ "id": format!("o{i}"), "activity": id, "timeBlock": "b0", "day": days[i] });
            json!({ "id": id, "name": name, "offTimes": [off(0), off(1)] })
        };
        let twins = [["Monday", "Tuesday"], ["Tuesday", "Monday"]];
        for [zumba, arts] in [twins, [twins[1], twins[0]]] {
            let list = json!([act("a", "Zumba", zumba), act("b", "Arts", arts)]);
            assert_eq!(built(list, json!({})), ["Arts@- x1", "Zumba@- x1"]);
        }
    }
}
