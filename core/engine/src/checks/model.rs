//! What the checks read beside the grid (`engine.js` checkModel), read once from step 1's model
//! into typed tables: the activities checked, the places, each group's division and whether it
//! is at camp, the cells locked empty, and what other programs have at each place. This is the
//! checks' edge: past it, nothing reads a camp's raw values except to write them back.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use crate::at_camp::at_camp;
use crate::check_inputs::{ElectivePlace, Places, places_by_id};
use crate::js::{JsMap, text, truthy};
use crate::kept::lock_key;
use crate::read::Model;
use crate::setup::Activity;

/// An activity as the checks read it, with the raw values its lines write back.
#[derive(Debug, Clone)]
pub struct Act<'a> {
    /// The activity as step 1 read it: its id and leaders' ids are written back as read.
    pub raw: &'a Activity,
    /// Its id, as text.
    pub id: String,
    /// Its name, as text.
    pub name: String,
    /// Its place's id, when it has one (text, not blank).
    pub location: Option<&'a str>,
    /// Its sort order, when it is a number.
    pub sort: Option<f64>,
    /// Who leads it: (staff member's id as read, name).
    pub leaders: Vec<(&'a Value, String)>,
}

impl<'a> Act<'a> {
    fn read(a: &'a Activity) -> Self {
        Self {
            raw: a,
            id: text(Some(&a.id)),
            name: text(Some(&a.name)),
            location: place_id(&a.location_id),
            sort: a.sort_order.as_f64().filter(|x| x.is_finite()),
            leaders: a
                .leaders
                .iter()
                .map(|(id, name)| (id, text(Some(name))))
                .collect(),
        }
    }
}

/// A group's division, as the checks compare them: none (blank), an id, or a division held as
/// a whole record (compared as read).
#[derive(Debug, Clone, PartialEq)]
pub enum Division {
    /// No division.
    None,
    /// A division's id.
    Id(String),
    /// A division held whole.
    Record(Value),
}

impl Division {
    fn read(value: &Value) -> Self {
        match value {
            v if !truthy(Some(v)) => Self::None,
            Value::String(id) => Self::Id(id.clone()),
            v => Self::Record(v.clone()),
        }
    }
}

/// One place an elective set takes up, for one group: the offering's activity at its place, and
/// the group's session there (none when the elective isn't open to it).
#[derive(Debug, Clone)]
pub struct SetPlace {
    /// Its place's id, as text.
    pub location: String,
    /// Whether that place is one the camp has set up.
    pub known: bool,
    /// The offering's activity, as text.
    pub activity: String,
    /// The group's session there, as text (ELECT-4.10).
    pub session: Option<String>,
}

/// Which of other programs' counts to read.
#[derive(Debug, Clone, Copy)]
pub enum Others {
    /// Their groups at a place.
    AtPlace,
    /// Their groups doing an activity.
    Doing,
}

/// A place's id from a link, when it names one: text, not blank (a place's own id is text).
fn place_id(value: &Value) -> Option<&str> {
    value.as_str().filter(|s| !s.is_empty())
}

/// What the checks read beside the grid (`engine.js` checkModel).
pub struct CheckModel<'a> {
    model: &'a Model,
    /// The activities checked (those running this week), in settings order.
    pub activities: Vec<Act<'a>>,
    /// Each activity's index in `activities` by id (the last of an id).
    by_id: HashMap<&'a str, usize>,
    /// The places.
    pub places: Places,
    /// Each group's division.
    divisions: HashMap<String, Division>,
    /// Each group's availability, for the groups set up.
    availability: HashMap<String, Option<String>>,
    /// Each time block's part of day.
    parts: HashMap<String, String>,
    /// The cells locked empty (`kept.js` lockKey).
    locked_open: HashSet<String>,
    /// Who each activity isn't set up for, by its id as text.
    not_for: HashMap<String, Vec<String>>,
    /// The placements kept as the director's ("date|groupId|firstBlockId").
    pub locked: HashSet<String>,
    /// WEEK-1.7: in a season that numbers its days, the first day of its week; none when days
    /// are named.
    pub numbered_from: Option<f64>,
}

impl<'a> CheckModel<'a> {
    /// The checks' model of a camp (`engine.js` checkModel): its setup as step 1 read it, its
    /// time blocks' parts of day, the placements kept as the director's, and how it says days.
    pub fn new(
        camp: &Value,
        model: &'a Model,
        parts: &JsMap<Value>,
        locked: Vec<String>,
        numbered_from: Option<f64>,
    ) -> Self {
        let activities: Vec<Act<'a>> = model.acts.iter().map(Act::read).collect();
        let mut by_id = HashMap::new();
        for (i, a) in model.acts.iter().enumerate() {
            if let Some(id) = a.id.as_str() {
                by_id.insert(id, i);
            }
        }
        let mut divisions = HashMap::new();
        let mut availability = HashMap::new();
        for (id, g) in model.groups.iter() {
            if let Value::String(id) = id {
                divisions.insert(id.clone(), Division::read(&g.division));
                availability.insert(id.clone(), g.availability.as_str().map(str::to_owned));
            }
        }
        let parts = parts
            .iter()
            .filter_map(|(b, part)| match (b, part) {
                (Value::String(b), Value::String(p)) if !p.is_empty() => {
                    Some((b.clone(), p.clone()))
                }
                _ => None,
            })
            .collect();
        let not_for = crate::why::not_for(model);
        Self {
            model,
            activities,
            by_id,
            places: places_by_id(camp.get("locations")),
            divisions,
            availability,
            parts,
            locked_open: model.locks.iter().cloned().collect(),
            not_for,
            locked: locked.into_iter().collect(),
            numbered_from,
        }
    }

    /// The activity checked with this id.
    pub fn act(&self, id: &str) -> Option<&Act<'a>> {
        self.by_id.get(id).and_then(|&i| self.activities.get(i))
    }

    /// Whether an activity (its id as text) isn't set up for a group.
    pub fn not_for(&self, act: &str, group: &str) -> bool {
        self.not_for
            .get(act)
            .is_some_and(|l| l.iter().any(|g| g == group))
    }

    /// A group's division (none for a group not set up).
    pub fn division(&self, group: &str) -> Division {
        self.divisions.get(group).cloned().unwrap_or(Division::None)
    }

    /// GEN-2.6: whether a group set up for part of the day is away in a time block.
    pub fn is_away(&self, group: &str, block: &str) -> bool {
        self.availability.get(group).is_some_and(|availability| {
            !at_camp(
                availability.as_deref(),
                self.parts.get(block).map(String::as_str),
            )
        })
    }

    /// Whether a cell is locked empty.
    pub fn is_locked_open(&self, group: &str, date: &str, block: &str) -> bool {
        let key = lock_key(&Value::from(date), &Value::from(group), &Value::from(block));
        self.locked_open.contains(&key)
    }

    /// Where an activity is, running this week or not: its place's id (GEN-2.10, GEN-9.12).
    pub fn activity_place(&self, id: &str) -> Option<&str> {
        match self.act(id) {
            Some(a) => a.location,
            None => self
                .model
                .every_activity
                .get(&Value::from(id))
                .and_then(place_id),
        }
    }

    /// Where a fixed or recurring activity is.
    pub fn set_time_place(&self, id: &str) -> Option<&str> {
        self.model
            .set_time_location
            .get(&Value::from(id))
            .and_then(place_id)
    }

    /// GEN-2.2: the places an elective set takes up, for one of its groups, in its offerings'
    /// order.
    pub fn set_places(&self, set: &str, group: &str) -> Vec<SetPlace> {
        let g = Value::from(group);
        self.model
            .elective_places
            .get(&Value::from(set))
            .map_or(&[][..], Vec::as_slice)
            .iter()
            .map(|p: &ElectivePlace| {
                let session = p.session_of(&g);
                SetPlace {
                    location: text(Some(&p.location_id)),
                    known: p
                        .location_id
                        .as_str()
                        .is_some_and(|l| self.places.get(l).is_some()),
                    activity: text(Some(&p.activity_id)),
                    session: (!session.is_null()).then(|| text(Some(&session))),
                }
            })
            .collect()
    }

    /// Other programs' groups at a place, or doing an activity, in a day's time block.
    pub fn others(&self, of: Others, id: &str, d: usize, block: &str) -> f64 {
        let map = match of {
            Others::AtPlace => &self.model.other_place,
            Others::Doing => &self.model.other_activity,
        };
        map.get(&Value::from(format!("{id}|{d}|{block}")))
            .copied()
            .unwrap_or(0.0)
    }

    /// What other programs are doing at a place in a day's time block, by name.
    pub fn other_names(&self, place: &str, d: usize, block: &str) -> Vec<String> {
        self.model
            .other_place_names
            .get(&Value::from(format!("{place}|{d}|{block}")))
            .map(|names| names.iter().map(|n| text(Some(n))).collect())
            .unwrap_or_default()
    }

    /// GEN-1.10: the camp's normal first day of the week, as step 1 read it, for
    /// [`crate::setup::early_dates`].
    pub fn first_day(&self) -> &Value {
        &self.model.first_day
    }
}
