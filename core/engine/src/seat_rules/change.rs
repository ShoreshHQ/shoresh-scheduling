//! The door's `seatChange` (`AssignSeatsChange.hold` and `counted`; API-1.106, CORE-6.22): what
//! Assign of the seats sent would do to the run's seats there now.

use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};

use crate::failure::Failure;

use super::fields::{day_str, list, opt_str, or_null, ticked};

/// A seat there now: locked, or its offering.
enum There<'a> {
    Locked,
    Unlocked(Option<&'a str>),
}

/// A seat sent. Its offering is read only when an unlocked seat is there to compare it with, so
/// a bad one refuses the request only then, as before.
struct Sent<'a> {
    key: String,
    offering: Result<Option<&'a str>, Failure>,
}

struct Ask<'a> {
    there: Vec<(String, There<'a>)>,
    sent: Vec<Sent<'a>>,
}

/// "camper|2027-07-06|block": a seat's camper, day and time (`ElectiveSeatChecks.seatKey`, a
/// time block, else a special day's own).
fn seat_key(v: &Value, field: &'static str) -> Result<String, Failure> {
    let time_block = opt_str(v.get("timeBlock"), field)?;
    let block = time_block.or(opt_str(v.get("specialBlock"), field)?);
    Ok(format!(
        "{}|{}|{}",
        or_null(opt_str(v.get("camper"), field)?),
        day_str(v.get("day"), field)?,
        or_null(block)
    ))
}

fn read(request: &Value) -> Result<Ask<'_>, Failure> {
    let there = list(request, "there")?
        .iter()
        .map(|t| {
            let key = seat_key(t, "there")?;
            let seat = if ticked(t.get("locked"), "there")? {
                There::Locked
            } else {
                There::Unlocked(opt_str(t.get("offering"), "there")?)
            };
            Ok((key, seat))
        })
        .collect::<Result<_, Failure>>()?;
    let sent = list(request, "sent")?
        .iter()
        .map(|s| {
            Ok(Sent {
                key: seat_key(s, "sent")?,
                offering: opt_str(s.get("offering"), "sent"),
            })
        })
        .collect::<Result<_, Failure>>()?;
    Ok(Ask { there, sent })
}

/// A locked seat stays (each camper, day and time counted once); a seat sent where a locked one
/// is stays with it; else it is placed, stays (the same offering) or moves to another; an
/// unlocked seat nothing was sent for is taken out. Answers `{ placed, moved, takenOut, same,
/// locked }`.
pub fn seat_change(request: &Value) -> Result<Value, Failure> {
    let ask = read(request)?;
    let mut unlocked: HashMap<&str, Option<&str>> = HashMap::new();
    let mut locked: HashSet<&str> = HashSet::new();
    for (key, seat) in &ask.there {
        match seat {
            There::Locked => {
                locked.insert(key);
            }
            There::Unlocked(offering) => {
                unlocked.insert(key, *offering);
            }
        }
    }
    let locked_count = locked.len();
    let (mut placed, mut moved, mut same) = (0, 0, 0);
    for s in &ask.sent {
        if locked.remove(s.key.as_str()) {
            continue;
        }
        match unlocked.remove(s.key.as_str()) {
            None => placed += 1,
            Some(there) if there == s.offering.clone()? => same += 1,
            Some(_) => moved += 1,
        }
    }
    Ok(json!({
        "placed": placed,
        "moved": moved,
        "takenOut": unlocked.len(),
        "same": same,
        "locked": locked_count,
    }))
}
