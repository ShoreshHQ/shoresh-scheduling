//! GEN-1.14: the ids a camp's records and a day's frame are told apart by. Every one is there and
//! none is given twice in its list, so each cell of the grid is one cell and a lock names it alone.
//! The door asks this of every camp and week before anything is read, and refuses the ones it can't
//! tell apart: no camp's own records make one, so it is a programmer's mistake, not a camp's.
//!
//! Not asked of what may rightly have no id or none in setup: a day's items (noted by name only),
//! links, an elective set's offerings, programs, other programs' entries.

use std::collections::HashSet;

use serde_json::Value;

use crate::failure::{Failure, Problem};
use crate::setup::list;

/// Setup's lists whose records are found by id.
const RECORDS: [&str; 6] = [
    "groups",
    "timeBlocks",
    "activities",
    "locations",
    "fixedActivities",
    "recurringActivities",
];

fn refused(says: &'static str, field: &'static str) -> Failure {
    Failure::Refused {
        problem: Problem {
            field: Some(field),
            ..Problem::of(says)
        },
    }
}

/// The text `key` of a record; None when it is missing, null or blank.
fn named<'a>(record: &'a Value, key: &str) -> Option<&'a str> {
    let text = record.get(key).and_then(Value::as_str);
    text.filter(|t| !t.is_empty())
}

/// Each record of `owner`'s list `field` has an id, and its own.
fn records_apart(owner: &Value, field: &'static str) -> Result<(), Failure> {
    let mut seen = HashSet::new();
    for record in list(owner.get(field)).iter().filter(|r| r.is_object()) {
        let id = named(record, "id").ok_or_else(|| refused("idMissing", field))?;
        if !seen.insert(id) {
            return Err(refused("idTwice", field));
        }
    }
    Ok(())
}

/// Each day of `owner`'s list `field` has its own date (one with none is no day of the week), and
/// time blocks and groups that can be told apart.
fn days_apart(owner: &Value, field: &'static str) -> Result<(), Failure> {
    let mut dates = HashSet::new();
    for day in list(owner.get(field)) {
        if named(day, "dateValue").is_some_and(|date| !dates.insert(date)) {
            return Err(refused("dateTwice", field));
        }
        records_apart(day, "blocks")?;
        records_apart(day, "groups")?;
    }
    Ok(())
}

/// A camp's setup, its week, and the week imported to compare with.
pub fn camp(camp: &Value) -> Result<(), Failure> {
    RECORDS
        .into_iter()
        .try_for_each(|field| records_apart(camp, field))?;
    days_apart(camp, "days")?;
    days_apart(camp, "imported")
}

/// A finished week's days.
pub fn week(week: &Value) -> Result<(), Failure> {
    days_apart(week, "days")
}
