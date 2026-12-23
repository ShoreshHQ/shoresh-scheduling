//! An offering's seat limit and the seats Assign may fill beside the locks (ELECT-4.1, 4.4;
//! `ElectiveSeatCounts.limitOf`, `ElectiveSeatTally.freeSeats`).

use serde_json::{Value, json};

use crate::failure::Failure;

use super::fields::{missing, opt_int, ticked};

/// `{ offering: { seats, noLimit }, locked }`, read.
struct Ask {
    seats: Option<i64>,
    no_limit: bool,
    locked: i32,
}

fn read(request: &Value) -> Result<Ask, Failure> {
    let offering = request
        .get("offering")
        .filter(|o| o.is_object())
        .ok_or_else(|| missing("offering"))?;
    let seats = opt_int(offering.get("seats"), "offering")?;
    if seats.is_some_and(|s| !(-99_999..=99_999).contains(&s)) {
        return Err(missing("offering"));
    }
    let no_limit = ticked(offering.get("noLimit"), "offering")?;
    let locked = opt_int(request.get("locked"), "locked")?
        .and_then(|l| i32::try_from(l).ok())
        .ok_or_else(|| missing("locked"))?;
    Ok(Ask {
        seats,
        no_limit,
        locked,
    })
}

/// ELECT-4.1: an offering's seats, or None for no limit: no seat limit ticked, or seats blank
/// or 0 (the engine's NO_SEATS_SET).
pub fn limit_of(seats: Option<i64>, no_limit: bool) -> Option<i64> {
    if no_limit || seats.is_none_or(|s| s == 0) {
        None
    } else {
        seats
    }
}

/// ELECT-4.4: the seats Assign may fill beside `locked` locked seats, never below 0; None for no
/// limit (the engine's remainingCapacity). Apex's whole numbers are 32-bit and wrap.
pub fn free_seats(limit: Option<i64>, locked: i32) -> Option<i64> {
    #[allow(clippy::cast_possible_truncation)]
    limit.map(|s| i64::from((s as i32).wrapping_sub(locked).max(0)))
}

/// The door's `seatLimit`: answers `{ limit, free }`.
pub fn seat_limit(request: &Value) -> Result<Value, Failure> {
    let ask = read(request)?;
    let limit = limit_of(ask.seats, ask.no_limit);
    Ok(json!({ "limit": limit, "free": free_seats(limit, ask.locked) }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// ELECT-4.1, 4.4: blank or 0 seats, or no limit ticked, is no limit; locks take seats first
    /// and Assign's free seats never go below 0.
    #[test]
    fn elect_4_1_and_4_4_limits_and_free_seats() {
        assert_eq!(limit_of(Some(0), false), None);
        assert_eq!(limit_of(None, false), None);
        assert_eq!(limit_of(Some(3), true), None);
        assert_eq!(limit_of(Some(3), false), Some(3));
        assert_eq!(free_seats(Some(3), 2), Some(1));
        assert_eq!(free_seats(Some(2), 3), Some(0));
        assert_eq!(free_seats(None, 3), None);
    }
}
