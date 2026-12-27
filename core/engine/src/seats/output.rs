//! The answer: the seats and what didn't run, as typed values, and written as JSON.

use serde_json::{Map, Value, json};

use crate::js::num;

use super::camp::Camper;
use super::choices::Held;
use super::read::Key;

pub struct Seat<'a> {
    pub camper: Camper<'a>,
    pub activity: &'a str,
    pub how: How<'a>,
}

/// How a camper came to a seat.
pub enum How<'a> {
    /// Locked by hand (ELECT-5.2).
    Locked {
        key: Option<&'a str>,
        rank: Option<f64>,
    },
    /// Taken with a linked choice's other periods.
    Linked {
        set_id: &'a str,
        key: &'a str,
        held: Held,
    },
    /// Placed at this time: what they gave it, or why they sit in something they didn't ask for,
    /// where the time shows it.
    Placed {
        key: Key<'a>,
        asked: Result<Held, Option<Reason>>,
    },
}

#[derive(Clone, Copy)]
pub enum Reason {
    NoChoiceOffered,
    DidNotRun,
    Full,
    FullOrDidNotRun,
}

impl Reason {
    fn as_str(self) -> &'static str {
        match self {
            Reason::NoChoiceOffered => "NO_CHOICE_OFFERED",
            Reason::DidNotRun => "CHOICES_DID_NOT_RUN",
            Reason::Full => "CHOICES_FULL",
            Reason::FullOrDidNotRun => "CHOICES_FULL_OR_DID_NOT_RUN",
        }
    }
}

/// An offering that didn't run, with how many it had.
pub struct Dropped<'a> {
    pub activity: &'a str,
    pub enrolled: u32,
    pub minimum: Option<f64>,
}

impl Dropped<'_> {
    pub fn to_json(&self, time: &str) -> Value {
        json!({
            "timeId": time,
            "activityId": self.activity,
            "enrolled": num(f64::from(self.enrolled)),
            "minimum": self.minimum.map(num),
        })
    }
}

/// Why a camper can't take a linked choice whole.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum NotWhole {
    /// It was set aside for another sharing its seats.
    Shared,
    /// They miss one of its times.
    Absent,
    /// They hold a locked seat at one.
    Locked,
}

/// A linked choice set aside for another (`kept`) holding the same seats at a time.
pub struct SetAside<'a> {
    pub id: &'a str,
    pub kept: &'a str,
    pub time: &'a str,
}

/// A camper given their linked choice one period at a time.
pub struct Split<'a> {
    pub camper: &'a str,
    pub id: &'a str,
    pub why: NotWhole,
    /// Set aside: for which, and where they meet.
    pub aside: Option<&'a SetAside<'a>>,
}

impl SetAside<'_> {
    pub fn to_json(&self) -> Value {
        let mut row = Map::new();
        self.write(&mut row);
        row.insert("id".into(), self.id.into());
        Value::Object(row)
    }

    fn write(&self, row: &mut Map<String, Value>) {
        row.insert("keptId".into(), self.kept.into());
        row.insert("timeId".into(), self.time.into());
    }
}

impl Split<'_> {
    pub fn to_json(&self) -> Value {
        let reason = match self.why {
            NotWhole::Shared => "shared",
            NotWhole::Absent => "absent",
            NotWhole::Locked => "locked",
        };
        let mut row = Map::new();
        if let Some(aside) = self.aside {
            aside.write(&mut row);
        }
        row.insert("camperId".into(), self.camper.into());
        row.insert("id".into(), self.id.into());
        row.insert("reason".into(), reason.into());
        Value::Object(row)
    }
}

fn flags(held: Held) -> Value {
    if held.not_top_choice() {
        json!(["NOT_TOP_CHOICE"])
    } else {
        json!([])
    }
}

impl Seat<'_> {
    pub fn to_json(&self, time: &str) -> Value {
        let mut row = Map::new();
        let mut put = |field: &str, value: Value| {
            row.insert(field.into(), value);
        };
        put("camperId", self.camper.id.into());
        put("timeId", time.into());
        put("activityId", self.activity.into());
        match &self.how {
            How::Locked { key, rank } => {
                put("key", (*key).into());
                put("rank", rank.map_or(Value::Null, num));
                put("flags", json!([]));
                put("locked", true.into());
            }
            How::Linked { set_id, key, held } => {
                put("key", (*key).into());
                put("rank", num(held.rank));
                put("flags", flags(*held));
                put("linkedChoiceId", (*set_id).into());
            }
            How::Placed { key, asked } => {
                match key {
                    Key::LeftOut => {}
                    Key::Null => put("key", Value::Null),
                    Key::Named(name) => put("key", (*name).into()),
                }
                match asked {
                    Ok(held) => {
                        put("rank", num(held.rank));
                        put("flags", flags(*held));
                    }
                    Err(reason) => {
                        put("rank", Value::Null);
                        put("flags", json!(["NOT_REQUESTED"]));
                        if let Some(reason) = reason {
                            put("notRequestedReason", reason.as_str().into());
                        }
                    }
                }
            }
        }
        Value::Object(row)
    }
}
