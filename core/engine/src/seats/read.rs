//! The edge: the request read once, field by field, into typed rows that borrow its text. A field
//! holding the wrong kind of value refuses the request naming it, and the fields are read in the
//! order the old code read them, so of several wrong ones the same one is named (convention
//! point 3; `error_order.rs`).

use std::collections::HashMap;

use serde_json::Value;

use crate::failure::{Failure, Problem};

/// "No limit" as a count of seats: more than any camp has campers.
const NO_LIMIT: u32 = u32::MAX;

/// What a run is worked out from.
pub struct Request<'a> {
    pub campers: Vec<&'a str>,
    pub times: Vec<Time<'a>>,
    pub offerings: Vec<Offering<'a>>,
    pub choices: Vec<Choice<'a>>,
    /// Each camper's times, or `None` for every camper at every time.
    pub attendance: Option<HashMap<&'a str, Vec<&'a str>>>,
    pub locks: Vec<Lock<'a>>,
    pub linked: Vec<Linked<'a>>,
    pub linked_times: Vec<LinkedTime<'a>>,
}

pub struct Time<'a> {
    pub id: &'a str,
    pub date: &'a str,
    pub block_order: f64,
    pub division_order: f64,
}

/// What a camper's choice names an offering by. A seat says it as it was given.
#[derive(Clone, Copy)]
pub enum Key<'a> {
    LeftOut,
    Null,
    Named(&'a str),
}

impl<'a> Key<'a> {
    pub fn name(self) -> Option<&'a str> {
        match self {
            Key::Named(name) => Some(name),
            Key::LeftOut | Key::Null => None,
        }
    }
}

pub struct Offering<'a> {
    pub time: &'a str,
    pub activity: &'a str,
    /// What a linked choice's period names it by: its own id, else its activity.
    pub named: &'a str,
    pub key: Key<'a>,
    pub seats: u32,
    pub minimum: Option<f64>,
}

pub struct Choice<'a> {
    pub camper: Option<&'a str>,
    pub key: Option<&'a str>,
    pub linked: Option<&'a str>,
    pub time: Option<&'a str>,
    pub rank: Option<f64>,
    pub kind: Option<Kind>,
}

/// How a sheet gave a choice its rank.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// Its first, second, third choice for the week.
    Ordered,
    /// The one choice written for a day and time.
    Cell,
    /// One of several in no order.
    Unordered,
}

impl Kind {
    fn named(name: &str) -> Option<Self> {
        let all = [Kind::Ordered, Kind::Cell, Kind::Unordered];
        all.into_iter().find(|kind| kind.as_str() == name)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Kind::Ordered => "ordered-fallback",
            Kind::Cell => "cell-choice",
            Kind::Unordered => "unordered-set",
        }
    }
}

pub struct Lock<'a> {
    pub camper: &'a str,
    pub time: &'a str,
    pub activity: &'a str,
}

/// A linked choice: periods a camper takes together or not at all.
pub struct Linked<'a> {
    pub id: &'a str,
    pub key: Option<&'a str>,
    /// What orders it among others: its name, else its key, else its id.
    pub name: &'a str,
}

/// One period of a linked choice.
pub struct LinkedTime<'a> {
    pub linked: &'a str,
    pub time: &'a str,
    pub activity: &'a str,
    /// The offering it needs then, as [`Offering::named`] says it.
    pub offering: &'a str,
}

impl<'a> Request<'a> {
    pub fn read(input: &'a Value) -> Result<Self, Failure> {
        if !input.is_object() && !input.is_null() {
            return Err(missing("input"));
        }
        // Fields are read in the order they are written here.
        Ok(Request {
            campers: rows(input, "campers", |c| id(c, "id"))?,
            times: rows(input, "times", |t| {
                Ok(Time {
                    id: id(t, "id")?,
                    date: opt_text(t, "date")?.unwrap_or_default(),
                    block_order: opt_number(t, "blockOrder")?.unwrap_or(0.0),
                    division_order: opt_number(t, "divisionOrder")?.unwrap_or(0.0),
                })
            })?,
            offerings: rows(input, "offerings", offering)?,
            choices: rows(input, "choices", |c| {
                Ok(Choice {
                    camper: opt_id(c, "camperId")?,
                    key: opt_text(c, "key")?,
                    linked: opt_id(c, "linkedChoiceId")?,
                    time: opt_id(c, "timeId")?,
                    rank: opt_number(c, "rank")?,
                    kind: opt_text(c, "rankKind")?.and_then(Kind::named),
                })
            })?,
            attendance: attendance(input)?,
            locks: rows(input, "locks", |l| {
                Ok(Lock {
                    camper: id(l, "camperId")?,
                    time: id(l, "timeId")?,
                    activity: id(l, "activityId")?,
                })
            })?,
            linked: rows(input, "linkedChoices", |c| {
                let id = id(c, "id")?;
                let key = opt_text(c, "key")?;
                let name = opt_text(c, "name")?.or(key).unwrap_or(id);
                Ok(Linked { id, key, name })
            })?,
            // A caller sends each period once: one sent twice gives a camper two seats, counted
            // as one.
            linked_times: rows(input, "linkedChoiceTimes", |m| {
                let linked = id(m, "linkedChoiceId")?;
                let time = id(m, "timeId")?;
                let activity = id(m, "activityId")?;
                let offering = opt_id(m, "offeringId")?.unwrap_or(activity);
                Ok(LinkedTime {
                    linked,
                    time,
                    activity,
                    offering,
                })
            })?,
        })
    }
}

fn offering(o: &Value) -> Result<Offering<'_>, Failure> {
    let key = match opt_text(o, "key")? {
        Some(name) => Key::Named(name),
        None if o.get("key").is_some() => Key::Null,
        None => Key::LeftOut,
    };
    let time = id(o, "timeId")?;
    let activity = id(o, "activityId")?;
    let named = opt_id(o, "offeringId")?.unwrap_or(activity);
    let seats = opt_number(o, "seats")?;
    Ok(Offering {
        time,
        activity,
        named,
        key,
        seats: seat_limit(seats, crate::js::truthy(o.get("noLimit"))),
        minimum: opt_number(o, "minimum")?,
    })
}

/// ELECT-4.1: no limit ticked, or seats blank or 0, is no limit. Seats below 0 take no one, and
/// part of a seat takes one camper, as a count above 0 always did.
fn seat_limit(seats: Option<f64>, no_limit: bool) -> u32 {
    match seats {
        Some(seats) if seats != 0.0 && !no_limit => seats.ceil() as u32,
        _ => NO_LIMIT,
    }
}

fn attendance(input: &Value) -> Result<Option<HashMap<&str, Vec<&str>>>, Failure> {
    let by_camper = match input.get("attendance") {
        None | Some(Value::Null) => return Ok(None),
        Some(by_camper) => by_camper.as_object().ok_or_else(|| missing("attendance"))?,
    };
    let mut out = HashMap::new();
    for (camper, times) in by_camper {
        let times = match times {
            Value::Null => &[][..],
            Value::Array(times) => times,
            Value::Bool(_) | Value::Number(_) | Value::String(_) | Value::Object(_) => {
                return Err(missing("attendance"));
            }
        };
        let times = times
            .iter()
            .map(|t| t.as_str().ok_or_else(|| refused("idNotText", "attendance")))
            .collect::<Result<_, _>>()?;
        out.insert(camper.as_str(), times);
    }
    Ok(Some(out))
}

// ---- One field ----

fn refused(says: &'static str, field: &'static str) -> Failure {
    Failure::Refused {
        problem: Problem {
            field: Some(field),
            ..Problem::of(says)
        },
    }
}

pub(super) fn missing(field: &'static str) -> Failure {
    refused("requestMissing", field)
}

/// A list of records, each read by `read`; null or left out for none.
pub(super) fn rows<'a, T>(
    input: &'a Value,
    field: &'static str,
    read: impl Fn(&'a Value) -> Result<T, Failure>,
) -> Result<Vec<T>, Failure> {
    match input.get(field) {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(rows)) if rows.iter().all(Value::is_object) => {
            rows.iter().map(read).collect()
        }
        Some(_) => Err(missing(field)),
    }
}

/// Text, or null or left out for none; anything else is refused as `says`.
fn text_or<'a>(
    row: &'a Value,
    field: &'static str,
    says: &'static str,
) -> Result<Option<&'a str>, Failure> {
    match row.get(field) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(text)) => Ok(Some(text)),
        Some(_) => Err(refused(says, field)),
    }
}

pub(super) fn opt_text<'a>(
    row: &'a Value,
    field: &'static str,
) -> Result<Option<&'a str>, Failure> {
    text_or(row, field, "requestMissing")
}

/// GEN-1.13: an id arrives as text.
pub(super) fn opt_id<'a>(row: &'a Value, field: &'static str) -> Result<Option<&'a str>, Failure> {
    text_or(row, field, "idNotText")
}

/// An id the row can't do without.
pub(super) fn id<'a>(row: &'a Value, field: &'static str) -> Result<&'a str, Failure> {
    opt_id(row, field)?.ok_or_else(|| missing(field))
}

fn opt_number(row: &Value, field: &'static str) -> Result<Option<f64>, Failure> {
    match row.get(field) {
        None | Some(Value::Null) => Ok(None),
        Some(number) => number.as_f64().map(Some).ok_or_else(|| missing(field)),
    }
}
