//! What the checks and a build read of a season beyond its activities and places
//! (`checkInputs.js`): where every activity is, the places, and where each elective set
//! takes place (GEN-2.2, ELECT-4.10).

use std::collections::HashMap;

use serde_json::Value;

use crate::js::{JsMap, or_null, text, truthy};
use crate::setup::{child_rows, list, read_locations};

/// A place as the checks read it: its name, how many groups fit, and its area of camp.
#[derive(Debug, Clone, PartialEq)]
pub struct Place {
    /// Its name, as the lines say it (`""` when blank).
    pub name: String,
    /// How many groups fit at once, at least 1.
    pub fit: f64,
    /// Its area of camp, as compared.
    pub area: Option<String>,
}

/// The camp's places, read once (`checkInputs.js` readLocations): every place, and those whose
/// id is text by that id. A place with no id keeps its area (walks look at every place's area)
/// but nothing finds it by id, as no placement names it.
#[derive(Debug, Clone, Default)]
pub struct Places {
    every: Vec<Place>,
    by_id: HashMap<String, usize>,
}

impl Places {
    /// The place with this id.
    pub fn get(&self, id: &str) -> Option<&Place> {
        self.by_id.get(id).and_then(|&i| self.every.get(i))
    }

    /// Whether any place has an area of camp.
    pub fn any_area(&self) -> bool {
        self.every.iter().any(|p| p.area.is_some())
    }
}

/// Each place by id (`checkInputs.js` readLocations), read by step 1's reader.
pub fn places_by_id(records: Option<&Value>) -> Places {
    let p = read_locations(records);
    let mut out = Places::default();
    for (id, fit) in p.fit.iter() {
        if let Value::String(id) = id {
            out.by_id.insert(id.clone(), out.every.len());
        }
        out.every.push(Place {
            // Every place read has a name (`""` when blank); one missing would read as null.
            name: p
                .names
                .get(id)
                .map_or_else(|| "null".into(), |n| text(Some(n))),
            fit: *fit,
            area: p.areas.get(id).cloned(),
        });
    }
    out
}

/// GEN-2.10, GEN-9.12: where every activity is, whether or not it runs this week, by id: its
/// place's id or null. In the records' own order, unsorted.
pub fn every_activity(records: Option<&Value>) -> JsMap<Value> {
    let mut out = JsMap::new();
    for r in list(records) {
        out.set(
            r.get("id").cloned().unwrap_or_default(),
            or_null(r.get("location")),
        );
    }
    out
}

/// A group's division in the season's programs, and whether it is in No division (DIV-1.1).
#[derive(Debug, Clone, PartialEq)]
struct InDivision {
    division: Value,
    none: bool,
}

fn division_of_groups(programs: Option<&Value>) -> JsMap<InDivision> {
    let mut groups = JsMap::new();
    for entry in list(programs) {
        for d in list(entry.get("divisions")) {
            let division = d.get("division");
            for g in list(d.get("groups")) {
                groups.set(
                    g.get("id").cloned().unwrap_or_default(),
                    InDivision {
                        division: division
                            .and_then(|x| x.get("id"))
                            .cloned()
                            .unwrap_or_default(),
                        none: truthy(division.and_then(|x| x.get("noDivision"))),
                    },
                );
            }
        }
    }
    groups
}

/// One place an elective set takes up: an offering's activity at its place, and who is in one
/// session there.
#[derive(Debug, Clone, PartialEq)]
pub struct ElectivePlace {
    /// The offering's activity.
    pub activity_id: Value,
    /// Its place.
    pub location_id: Value,
    /// Who can do the activity (its eligibility rows); none means everyone.
    who: Vec<Value>,
    /// The season's groups by division.
    groups: JsMap<InDivision>,
}

impl ElectivePlace {
    /// ELECT-4.10, GEN-2.2: which session a group is in at this place: the groups of one division
    /// (its id), or all those in No division ("none"), are one session; a group the elective
    /// isn't open to is in none (null); a group not in the programs is on its own (its id).
    pub fn session_of(&self, group_id: &Value) -> Value {
        let Some(grp) = self.groups.get(group_id) else {
            return group_id.clone();
        };
        let open = self.who.is_empty()
            || self.who.iter().any(|row| {
                row.get("group") == Some(group_id) || row.get("division") == Some(&grp.division)
            });
        if !open {
            Value::Null
        } else if grp.none {
            Value::from("none")
        } else {
            grp.division.clone()
        }
    }
}

/// GEN-2.2: where each elective set takes place: its confirmed offerings' activities' places, in
/// the offerings' order, by set id.
pub fn read_elective_places(
    offerings: Option<&Value>,
    activities: Option<&Value>,
    programs: Option<&Value>,
    closed: &[Value],
) -> JsMap<Vec<ElectivePlace>> {
    let place_of = every_activity(activities);
    let mut who_of: JsMap<Vec<Value>> = JsMap::new();
    for r in list(activities) {
        who_of.set(
            r.get("id").cloned().unwrap_or_default(),
            child_rows(r, "eligibilities").to_vec(),
        );
    }
    let groups = division_of_groups(programs);
    let mut places: JsMap<Vec<ElectivePlace>> = JsMap::new();
    for offering in list(offerings) {
        let activity_id = offering.get("activity").cloned().unwrap_or_default();
        let location_id = place_of.get(&activity_id).cloned().unwrap_or_default();
        // A closed elective takes no room at its place (ELECT-4.13): its activity or its place.
        if !truthy(Some(&location_id))
            || truthy(offering.get("proposed"))
            || closed.contains(&activity_id)
            || closed.contains(&location_id)
        {
            continue;
        }
        let set_id = offering.get("electiveSet").cloned().unwrap_or_default();
        let place = ElectivePlace {
            who: who_of.get(&activity_id).cloned().unwrap_or_default(),
            activity_id,
            location_id,
            groups: groups.clone(),
        };
        match places.get_mut(&set_id) {
            Some(list) => list.push(place),
            None => places.set(set_id, vec![place]),
        }
    }
    places
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// GEN-2.2, ELECT-4.10: one session per division, one for No division, none where closed.
    #[test]
    fn gen_2_2_an_elective_is_one_group_per_division() {
        let activities = json!([
            { "id": "arch", "location": "range", "eligibilities": [{ "id": "e", "division": "jr" }] }
        ]);
        let offerings = json!([
            { "id": "o1", "electiveSet": "set", "activity": "arch", "proposed": false },
            { "id": "o2", "electiveSet": "set", "activity": "arch", "proposed": true }
        ]);
        let programs = json!([{ "divisions": [
            { "division": { "id": "jr", "noDivision": false }, "groups": [{ "id": "g1" }] },
            { "division": { "id": "sr", "noDivision": false }, "groups": [{ "id": "g2" }] }
        ] }]);
        let places =
            read_elective_places(Some(&offerings), Some(&activities), Some(&programs), &[]);
        let list = places.get(&json!("set")).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].session_of(&json!("g1")), json!("jr"));
        assert_eq!(list[0].session_of(&json!("g2")), Value::Null);
        assert_eq!(list[0].session_of(&json!("g9")), json!("g9"));
    }

    /// ELECT-4.13: a closed elective takes no room at its place, whether its activity or its place is
    /// closed. Both are needed: closing a place does not put the activities there in the closed
    /// activities, and a built week can still hold an activity placed there by hand.
    #[test]
    fn elect_4_13_a_closed_activity_or_place_takes_no_room() {
        let activities = json!([
            { "id": "arch", "location": "range" },
            { "id": "pot", "location": "studio" }
        ]);
        let offerings = json!([
            { "id": "o1", "electiveSet": "set", "activity": "arch", "proposed": false },
            { "id": "o2", "electiveSet": "set", "activity": "pot", "proposed": false }
        ]);
        let places_with = |closed: &[Value]| {
            read_elective_places(Some(&offerings), Some(&activities), None, closed)
                .get(&json!("set"))
                .map(|list| {
                    list.iter()
                        .map(|p| p.location_id.clone())
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default()
        };
        assert_eq!(places_with(&[]), vec![json!("range"), json!("studio")]);
        assert_eq!(places_with(&[json!("arch")]), vec![json!("studio")]);
        assert_eq!(places_with(&[json!("range")]), vec![json!("studio")]);
        assert!(places_with(&[json!("arch"), json!("studio")]).is_empty());
    }
}
