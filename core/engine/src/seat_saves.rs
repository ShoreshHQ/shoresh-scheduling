//! The pure rules Assign seats' save checks the seats sent by (electives slices E7, E8; repo ADR
//! 0018 choice 42): a seat sent as part of a linked choice matches it, all of its periods or none
//! (ELECT-4.12); two seats are never sent for one camper at one time; and the difference the save
//! writes, a seat kept, changed in place, inserted or deleted (CORE-6.22). Pure rules: the part
//! reads the run and saves; these answer from what it read.
//!
//! Ported from Apex (`ElectiveLinkedSeats`, `ElectiveSeatDifference` with its `Seen`), with
//! Apex's own rules kept: `==` on text ignores capitals (a linked choice's applies-to), an id is
//! matched by its text (register 110), a map keeps the last row of a key in the place of its
//! first (one linked choice sent twice is refused: Apex holds the run's by Id and can't), and a
//! missing value is written "null" in a key, as Apex writes it.

use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};

use crate::camp_words::same_text;
use crate::failure::{Failure, Problem};
use crate::js::compare_text;
use crate::seat_rules::{day_of, list, missing, opt_text, or_null, text, ticked};

/// Weekday names from Sunday, as `LinkedChoicePlaces.weekdayOf` says them.
const DAY_NAMES: [&str; 7] = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
];

/// Days since 1970-01-01 of a "2027-07-06" day (Howard Hinnant's days_from_civil).
fn days_of(day: &str) -> i64 {
    let part = |from: usize, to: usize| day.get(from..to).and_then(|p| p.parse::<i64>().ok());
    let (y, m, d) = (
        part(0, 4).unwrap_or(0),
        part(5, 7).unwrap_or(1),
        part(8, 10).unwrap_or(1),
    );
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// The day's weekday, "Tuesday" (`LinkedChoicePlaces.weekdayOf`; 1970-01-01 was a Thursday).
pub fn weekday_of(day: &str) -> &'static str {
    let at = usize::try_from((days_of(day) + 4).rem_euclid(7)).unwrap_or(0);
    DAY_NAMES.get(at).copied().unwrap_or("Sunday")
}

/// "Tuesday|<block>": a linked choice's period (`ElectiveLinkedSeats.periodKey`).
fn period_key(weekday: Option<&str>, block_id: Option<&str>) -> String {
    format!("{}|{}", or_null(weekday), or_null(block_id))
}

fn ids(v: Option<&Value>, field: &'static str) -> Result<Vec<Option<String>>, Failure> {
    v.and_then(Value::as_array)
        .ok_or_else(|| missing(field))?
        .iter()
        .map(|id| opt_text(Some(id), field))
        .collect()
}

/// A linked choice as the run holds it: its offering, who it applies to, its periods.
struct Linked {
    id: String,
    offering: Option<String>,
    applies_to: Option<String>,
    divisions: Vec<Option<String>>,
    periods: HashSet<String>,
}

impl Linked {
    fn read(v: &Value) -> Result<Self, Failure> {
        let field = "linkedChoices";
        let mut periods = HashSet::new();
        for t in v
            .get("times")
            .and_then(Value::as_array)
            .ok_or_else(|| missing(field))?
        {
            periods.insert(period_key(
                opt_text(t.get("weekday"), field)?.as_deref(),
                opt_text(t.get("block"), field)?.as_deref(),
            ));
        }
        Ok(Self {
            id: text(v.get("id"), field)?,
            offering: opt_text(v.get("offering"), field)?,
            applies_to: opt_text(v.get("appliesTo"), field)?,
            divisions: ids(v.get("divisions"), field)?,
            periods,
        })
    }

    /// Whether it is for the time's division: All, Only these, All except
    /// (`ElectiveLinkedSeats.appliesTo`; Apex's `==` ignores capitals).
    fn applies_to(&self, division: &Option<String>) -> bool {
        let named = self.divisions.contains(division);
        match self.applies_to.as_deref() {
            Some(a) if same_text(a, "OnlyThese") => named,
            Some(a) if same_text(a, "AllExcept") => !named,

            _ => true,
        }
    }
}

/// An elective time of the run as the linked seats check it: its day, block, division and the
/// offerings it offers.
struct At {
    key: String,
    day: String,
    block_id: Option<String>,
    division_id: Option<String>,
    offering_ids: Vec<Option<String>>,
}

impl At {
    fn read(v: &Value) -> Result<Self, Failure> {
        Ok(Self {
            key: text(v.get("key"), "times")?,
            day: day_of(v.get("day"), "times")?,
            block_id: opt_text(v.get("blockId"), "times")?,
            division_id: opt_text(v.get("divisionId"), "times")?,
            offering_ids: ids(v.get("offeringIds"), "times")?,
        })
    }

    fn period(&self) -> String {
        period_key(Some(weekday_of(&self.day)), self.block_id.as_deref())
    }
}

/// A camper and a linked choice they were sent in.
type Whose = (Option<String>, String);

fn dont_match() -> Failure {
    Failure::Refused {
        problem: Problem::of("linkedSeatsDontMatch"),
    }
}

/// The door's `linkedSeats` (`ElectiveLinkedSeats`, ELECT-4.12): `linkedChoices` the run's set
/// has, `times` the run's elective times, `sent` the seats sent (camper, offering, linked choice
/// and the key of the time each takes). Each seat sent as part of a linked choice is in its
/// offering, at one of its periods, at a time whose division it applies to; and a camper placed
/// in one has a seat in every period of it the run can give (the run has it for their division
/// and offers its offering there), all or none. Answers `{ "ok": true }`, or refuses
/// `linkedSeatsDontMatch`.
pub fn linked_seats(request: &Value) -> Result<Value, Failure> {
    let mut by_id: HashMap<String, Linked> = HashMap::new();
    for c in list(request, "linkedChoices")? {
        let choice = Linked::read(c)?;
        // Apex can't hold one linked choice twice (a map of the run's records by Id).
        if by_id.insert(choice.id.clone(), choice).is_some() {
            return Err(missing("linkedChoices"));
        }
    }
    let times = list(request, "times")?
        .iter()
        .map(At::read)
        .collect::<Result<Vec<_>, Failure>>()?;
    // (camper, linked choice) -> the periods sent, and the division of the first time sent.
    let mut sent: Vec<(Whose, HashSet<String>, Option<String>)> = Vec::new();
    for s in list(request, "sent")? {
        let camper = opt_text(s.get("camper"), "sent")?;
        let offering = opt_text(s.get("offering"), "sent")?;
        let linked = opt_text(s.get("linkedChoice"), "sent")?;
        let key = text(s.get("time"), "sent")?;
        let at = times
            .iter()
            .find(|t| t.key == key)
            .ok_or_else(|| missing("sent"))?;
        let Some(linked) = linked else {
            continue;
        };
        let choice = by_id.get(&linked).ok_or_else(dont_match)?;
        if choice.offering != offering {
            return Err(dont_match());
        }
        let period = at.period();
        if !choice.periods.contains(&period) || !choice.applies_to(&at.division_id) {
            return Err(dont_match());
        }
        let whose = (camper, choice.id.clone());
        match sent.iter_mut().find(|(k, _, _)| *k == whose) {
            Some((_, periods, _)) => {
                periods.insert(period);
            }
            None => sent.push((whose, HashSet::from([period]), at.division_id.clone())),
        }
    }
    for ((_, linked), periods, division) in &sent {
        let Some(choice) = by_id.get(linked) else {
            return Err(dont_match());
        };
        let given: HashSet<String> = times
            .iter()
            .filter(|t| t.division_id == *division && t.offering_ids.contains(&choice.offering))
            .map(At::period)
            .filter(|p| choice.periods.contains(p))
            .collect();
        if *periods != given {
            return Err(dont_match());
        }
    }
    Ok(json!({ "ok": true }))
}

/// The door's `seatsSeen` (`ElectiveSeatDifference.Seen`): for each seat sent (camper, day,
/// block), in order, whether it is the first for that camper at that time.
pub fn seats_seen(request: &Value) -> Result<Value, Failure> {
    let mut seen: HashSet<(Option<String>, String)> = HashSet::new();
    let mut added = Vec::new();
    for s in list(request, "seats")? {
        let day = match s.get("day") {
            None | Some(Value::Null) => None,
            given => Some(day_of(given, "seats")?),
        };
        let time = format!(
            "{}|{}",
            or_null(day.as_deref()),
            or_null(opt_text(s.get("blockId"), "seats")?.as_deref())
        );
        added.push(seen.insert((opt_text(s.get("camper"), "seats")?, time)));
    }
    Ok(json!({ "added": added }))
}

/// A seat as the difference reads it: there now (with its id, lock and by-hand mark) or sent.
struct Seat {
    id: Option<String>,
    camper: Option<String>,
    group: Option<String>,
    day: String,
    time_block: Option<String>,
    special_block: Option<String>,
    offering: Option<String>,
    linked_choice: Option<String>,
    locked: bool,
    by_hand: bool,
}

impl Seat {
    fn read(v: &Value, field: &'static str) -> Result<Self, Failure> {
        Ok(Self {
            id: opt_text(v.get("id"), field)?,
            camper: opt_text(v.get("camper"), field)?,
            group: opt_text(v.get("group"), field)?,
            day: day_of(v.get("day"), field)?,
            time_block: opt_text(v.get("timeBlock"), field)?,
            special_block: opt_text(v.get("specialBlock"), field)?,
            offering: opt_text(v.get("offering"), field)?,
            linked_choice: opt_text(v.get("linkedChoice"), field)?,
            locked: ticked(v.get("locked"), field)?,
            by_hand: ticked(v.get("byHand"), field)?,
        })
    }

    /// "camper|2027-07-06|block": its camper, day and time (`ElectiveSeatChecks.seatKey` of
    /// `blockOf`: a time block, else a special day's own).
    fn key(&self) -> String {
        let block = self.time_block.as_deref().or(self.special_block.as_deref());
        format!(
            "{}|{}|{}",
            or_null(self.camper.as_deref()),
            self.day,
            or_null(block)
        )
    }
}

/// The door's `seatDifference` (`ElectiveSeatDifference`, CORE-6.22): `there`, the run's seats
/// now; `sent`, the new seats checked, in order. A seat already at a camper's day and time is
/// kept, or changed in place when its offering, bunk or linked choice differs or it was moved by
/// hand; the rest inserted; and the unlocked seats nothing was sent for deleted, in id order (the
/// same seats are deleted in any order). Answers
/// `{ inserts, updates, deletes }`.
pub fn seat_difference(request: &Value) -> Result<Value, Failure> {
    // The unlocked seats there now, by key; a later one of a key takes the first's place.
    let mut unlocked: Vec<Option<Seat>> = Vec::new();
    let mut by_key: HashMap<String, usize> = HashMap::new();
    for t in list(request, "there")? {
        let seat = Seat::read(t, "there")?;
        if seat.locked {
            continue;
        }
        let key = seat.key();
        match by_key.get(&key) {
            Some(&at) => {
                if let Some(slot) = unlocked.get_mut(at) {
                    *slot = Some(seat);
                }
            }
            None => {
                by_key.insert(key, unlocked.len());
                unlocked.push(Some(seat));
            }
        }
    }
    let mut inserts = Vec::new();
    let mut updates = Vec::new();
    for s in list(request, "sent")? {
        let seat = Seat::read(s, "sent")?;
        let held = by_key
            .remove(&seat.key())
            .and_then(|at| unlocked.get_mut(at))
            .and_then(Option::take);
        match held {
            None => inserts.push(json!({
                "camper": seat.camper,
                "group": seat.group,
                "day": seat.day,
                "timeBlock": seat.time_block,
                "specialBlock": seat.special_block,
                "offering": seat.offering,
                "linkedChoice": seat.linked_choice,
            })),
            Some(held) => {
                if held.offering != seat.offering
                    || held.group != seat.group
                    || held.linked_choice != seat.linked_choice
                    || held.by_hand
                {
                    updates.push(json!({
                        "id": held.id,
                        "offering": seat.offering,
                        "group": seat.group,
                        "linkedChoice": seat.linked_choice,
                    }));
                }
            }
        }
    }
    // In id order: the same seats are deleted either way (at once, or in parts on a large camp), so the order changes nothing.
    let mut deletes: Vec<Option<String>> = unlocked.into_iter().flatten().map(|s| s.id).collect();
    deletes.sort_by(|a, b| match (a, b) {
        (Some(x), Some(y)) => compare_text(x, y),
        (x, y) => x.is_some().cmp(&y.is_some()),
    });
    Ok(json!({ "inserts": inserts, "updates": updates, "deletes": deletes }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_linked_choice_sent_twice_is_refused() {
        let c = json!({"id":"lc1","offering":"o1","appliesTo":"All","divisions":[],"times":[]});
        let r = linked_seats(&json!({"linkedChoices":[c, c],"times":[],"sent":[]}));
        assert_eq!(r, Err(missing("linkedChoices")));
    }

    #[test]
    fn weekdays_as_apex_says_them() {
        assert_eq!(weekday_of("2027-07-06"), "Tuesday");
        assert_eq!(weekday_of("1900-01-07"), "Sunday");
        assert_eq!(weekday_of("2028-02-29"), "Tuesday");
        assert_eq!(weekday_of("2026-12-19"), "Saturday");
    }
}
