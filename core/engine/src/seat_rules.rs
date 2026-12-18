//! The pure elective seat rules that live in Apex today (electives slice E7; repo ADR 0018
//! choices 30 to 32): an offering's seat limit and the seats Assign may fill beside the locks
//! (ELECT-4.1, 4.4), where an elective set sits on a schedule, its elective times and what each
//! offers (ELECT-4.10, 5.14), and how many campers sit in an offering at each time (ELECT-4.11).
//! Pure rules: the part reads the run's records and saves; these answer from what it read.
//!
//! Ported from Apex (`ElectiveSeatCounts`, `ElectiveSeatTally.freeSeats`, `ElectiveTimes`,
//! `ElectiveOpenness`), with Apex's own rules kept: `==` on text ignores capitals (an item's kind
//! and id against the set's), an id is matched by its text, a map keeps the last row of a key,
//! and a missing id or block is written "null" in a key, as Apex writes it.

use std::cmp::Ordering;
use std::collections::HashMap;

use serde_json::{Map, Value, json};

use crate::camp_words::same_text;
use crate::failure::{Failure, Problem};
use crate::js::compare_text;

fn missing(field: &'static str) -> Failure {
    Failure::Refused {
        problem: Problem {
            field: Some(field),
            ..Problem::of("requestMissing")
        },
    }
}

/// Text, or None for null or left out; anything else refuses the request, naming `field`.
fn opt_text(v: Option<&Value>, field: &'static str) -> Result<Option<String>, Failure> {
    match v {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => Ok(Some(s.clone())),
        Some(_) => Err(missing(field)),
    }
}

fn text(v: Option<&Value>, field: &'static str) -> Result<String, Failure> {
    opt_text(v, field)?.ok_or_else(|| missing(field))
}

/// A whole number (the fields hold no decimals), or None for null or left out.
fn opt_int(v: Option<&Value>, field: &'static str) -> Result<Option<i64>, Failure> {
    match v {
        None | Some(Value::Null) => Ok(None),
        Some(n) => n.as_i64().map(Some).ok_or_else(|| missing(field)),
    }
}

/// Ticked only when true (Apex `== true`); null or left out is not.
fn ticked(v: Option<&Value>, field: &'static str) -> Result<bool, Failure> {
    match v {
        None | Some(Value::Null) => Ok(false),
        Some(Value::Bool(b)) => Ok(*b),
        Some(_) => Err(missing(field)),
    }
}

fn list<'a>(request: &'a Value, field: &'static str) -> Result<&'a Vec<Value>, Failure> {
    request
        .get(field)
        .and_then(Value::as_array)
        .ok_or_else(|| missing(field))
}

/// A day as Apex writes a date, "2027-07-06".
fn day_of(v: Option<&Value>, field: &'static str) -> Result<String, Failure> {
    let day = text(v, field)?;
    let shaped = day.len() == 10
        && day.bytes().enumerate().all(|(i, c)| {
            if i == 4 || i == 7 {
                c == b'-'
            } else {
                c.is_ascii_digit()
            }
        });
    if shaped { Ok(day) } else { Err(missing(field)) }
}

/// How Apex writes a missing value in a key.
fn or_null(v: Option<&str>) -> &str {
    v.unwrap_or("null")
}

/// ELECT-4.1: an offering's seats, or None for no limit: no seat limit ticked, or seats blank
/// or 0 (`ElectiveSeatCounts.limitOf`; the engine's NO_SEATS_SET).
pub fn limit_of(seats: Option<i64>, no_limit: bool) -> Option<i64> {
    if no_limit || seats.is_none_or(|s| s == 0) {
        None
    } else {
        seats
    }
}

/// ELECT-4.4: the seats Assign may fill beside `locked` locked seats, never below 0; None for no
/// limit (`ElectiveSeatTally.freeSeats`, the engine's remainingCapacity). Apex's whole numbers
/// are 32-bit and wrap.
pub fn free_seats(limit: Option<i64>, locked: i32) -> Option<i64> {
    limit.map(|s| i64::from((s as i32).wrapping_sub(locked).max(0)))
}

/// The door's `seatLimit`: `{ offering: { seats, noLimit }, locked }` answers `{ limit, free }`.
pub fn seat_limit(request: &Value) -> Result<Value, Failure> {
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
    let limit = limit_of(seats, no_limit);
    Ok(json!({ "limit": limit, "free": free_seats(limit, locked) }))
}

/// One elective time (`ElectivePeriod`): a day, a time block and a division where the set sits,
/// the bunks there, and the offerings it offers.
#[derive(Debug, Clone)]
struct Time {
    key: String,
    day: String,
    block_id: Option<String>,
    block_name: Option<String>,
    start_time: Option<String>,
    block_order: usize,
    division_id: Option<String>,
    division_order: i64,
    group_ids: Vec<Option<String>>,
    offering_ids: Vec<Option<String>>,
}

impl Time {
    fn to_json(&self) -> Value {
        json!({
            "key": self.key,
            "day": self.day,
            "blockId": self.block_id,
            "blockName": self.block_name,
            "startTime": self.start_time,
            "blockOrder": self.block_order,
            "divisionId": self.division_id,
            "divisionOrder": self.division_order,
            "groupIds": self.group_ids,
            "offeringIds": self.offering_ids,
        })
    }
}

/// "2027-07-06|<block>|<division>": an elective time's key (`ElectiveTimes.keyOf`).
pub fn key_of(day: &str, block_id: Option<&str>, division_id: Option<&str>) -> String {
    format!("{day}|{}|{}", or_null(block_id), or_null(division_id))
}

/// "2027-07-06|<block>": a seat's place in the week (`ElectiveTimes.slotOf`).
pub fn slot_of(day: &str, block_id: Option<&str>) -> String {
    format!("{day}|{}", or_null(block_id))
}

struct Group {
    id: String,
    division: Option<String>,
    no_division: bool,
    division_order: Option<i64>,
}

struct Block {
    id: Option<String>,
    name: Option<String>,
    start_time: Option<String>,
}

struct Item {
    kind: Option<String>,
    id: Option<String>,
}

/// The item a cell's number names ("1" is the first), or None (`ScheduleGridCells.itemOf`).
fn item_of<'a>(items: &'a [Item], cell: &str) -> Option<&'a Item> {
    if cell.trim().is_empty() || cell.len() > 9 || !cell.bytes().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let index = cell.parse::<usize>().ok()?.checked_sub(1)?;
    items.get(index)
}

/// The cell at a group's row and block, "" when there is none (`ScheduleGridCells.cellAt`).
fn cell_at(rows: &[Vec<String>], g: usize, b: usize) -> &str {
    rows.get(g)
        .and_then(|r| r.get(b))
        .map_or("", String::as_str)
}

/// The item a cell holds, following carry-ons back (`ScheduleGridCells.itemAt`).
fn item_at<'a>(items: &'a [Item], rows: &[Vec<String>], g: usize, b: usize) -> Option<&'a Item> {
    let mut at = b;
    while at > 0 && cell_at(rows, g, at) == "^" {
        at -= 1;
    }
    item_of(items, cell_at(rows, g, at))
}

/// An eligibility row: the division and the bunk it names.
type Row = (Option<String>, Option<String>);

/// Who can take an activity at a time (`ElectiveOpenness`): its eligibility rows, none meaning
/// everyone; open when a row names the time's division or one of its bunks.
struct Openness {
    rows: HashMap<Option<String>, Vec<Row>>,
}

impl Openness {
    fn read(rows: &[Value]) -> Result<Self, Failure> {
        let mut by_activity: HashMap<_, Vec<_>> = HashMap::new();
        for row in rows {
            by_activity
                .entry(opt_text(row.get("activity"), "eligibility")?)
                .or_default()
                .push((
                    opt_text(row.get("division"), "eligibility")?,
                    opt_text(row.get("group"), "eligibility")?,
                ));
        }
        Ok(Self { rows: by_activity })
    }

    fn open_at(&self, activity: &Option<String>, at: &Time) -> bool {
        let Some(rows) = self.rows.get(activity) else {
            return true;
        };
        rows.iter().any(|(division, group)| {
            (division.is_some() && *division == at.division_id)
                || (group.is_some() && at.group_ids.contains(group))
        })
    }
}

/// The order of the week: by day, then block order, then division order, then division id as
/// Apex writes it, by code unit (`ElectiveTimes.PeriodOrder`; a tie with no division never
/// reaches it, see `elective_times`).
fn week_order(a: &Time, b: &Time) -> Ordering {
    a.day
        .cmp(&b.day)
        .then(a.block_order.cmp(&b.block_order))
        .then(a.division_order.cmp(&b.division_order))
        .then_with(|| {
            compare_text(
                or_null(a.division_id.as_deref()),
                or_null(b.division_id.as_deref()),
            )
        })
}

/// The door's `electiveTimes` (`ElectiveTimes` with `offer`): where the set sits on these days,
/// one time per day, time block and division (bunks in No division sharing one, ELECT-4.10),
/// in the order of the week, each with the confirmed offerings open to it; and every cell
/// holding the set with the time it takes (ELECT-5.14), sorted, as the fingerprint hashes them.
/// A day with no grid (one that could not be read) is left out.
pub fn elective_times(request: &Value) -> Result<Value, Failure> {
    let set_id = text(request.get("electiveSet"), "electiveSet")?;
    let mut groups: HashMap<String, Group> = HashMap::new();
    for g in list(request, "groups")? {
        let id = text(g.get("id"), "groups")?;
        let group = Group {
            id: id.clone(),
            division: opt_text(g.get("division"), "groups")?,
            no_division: ticked(g.get("noDivision"), "groups")?,
            division_order: opt_int(g.get("divisionOrder"), "groups")?,
        };
        groups.insert(id, group);
    }
    let mut times: Vec<Time> = Vec::new();
    let mut by_key: HashMap<String, usize> = HashMap::new();
    let mut cells: Vec<String> = Vec::new();
    for d in list(request, "days")? {
        let day = day_of(d.get("day"), "days")?;
        let grid = match d.get("grid") {
            None | Some(Value::Null) => continue,
            Some(g) if g.is_object() => g,
            Some(_) => return Err(missing("days")),
        };
        let blocks = grid
            .get("blocks")
            .and_then(Value::as_array)
            .ok_or_else(|| missing("days"))?
            .iter()
            .map(|b| {
                Ok(Block {
                    id: opt_text(b.get("id"), "days")?,
                    name: opt_text(b.get("name"), "days")?,
                    start_time: opt_text(b.get("startTime"), "days")?,
                })
            })
            .collect::<Result<Vec<_>, Failure>>();
        let blocks = blocks?;
        let field = |name: &'static str| grid.get(name).and_then(Value::as_array);
        let row_groups = field("groups")
            .ok_or_else(|| missing("days"))?
            .iter()
            .map(|g| opt_text(Some(g), "days"))
            .collect::<Result<Vec<_>, Failure>>()?;
        let items = field("items")
            .ok_or_else(|| missing("days"))?
            .iter()
            .map(|i| {
                Ok(Item {
                    kind: opt_text(i.get("kind"), "days")?,
                    id: opt_text(i.get("id"), "days")?,
                })
            })
            .collect::<Result<Vec<_>, Failure>>()?;
        let rows = field("rows")
            .ok_or_else(|| missing("days"))?
            .iter()
            .map(|r| {
                r.as_array()
                    .ok_or_else(|| missing("days"))?
                    .iter()
                    .map(|c| text(Some(c), "days"))
                    .collect::<Result<Vec<_>, Failure>>()
            })
            .collect::<Result<Vec<_>, Failure>>()?;
        for (g, group_id) in row_groups.iter().enumerate() {
            let Some(group) = group_id.as_ref().and_then(|id| groups.get(id)) else {
                continue;
            };
            for (b, block) in blocks.iter().enumerate() {
                let holds_set = item_at(&items, &rows, g, b).is_some_and(|item| {
                    item.kind.as_deref().is_some_and(|k| same_text(k, "E"))
                        && item.id.as_deref().is_some_and(|id| same_text(id, &set_id))
                });
                if !holds_set {
                    continue;
                }
                // ELECT-4.10: bunks in No division share one session, with no division.
                let shared = group.division.is_some() && group.no_division;
                let division_id = if shared { None } else { group.division.clone() };
                let key = key_of(&day, block.id.as_deref(), division_id.as_deref());
                let at = *by_key.entry(key.clone()).or_insert_with(|| {
                    times.push(Time {
                        key: key.clone(),
                        day: day.clone(),
                        block_id: block.id.clone(),
                        block_name: block.name.clone(),
                        start_time: block.start_time.clone(),
                        block_order: b,
                        division_id,
                        division_order: if shared || group.division.is_none() {
                            0
                        } else {
                            group.division_order.unwrap_or(0)
                        },
                        group_ids: Vec::new(),
                        offering_ids: Vec::new(),
                    });
                    times.len() - 1
                });
                if let Some(time) = times.get_mut(at) {
                    time.group_ids.push(Some(group.id.clone()));
                }
                cells.push(format!("{key}|{}", group.id));
            }
        }
    }
    // Today's Apex fails putting a time with no division beside one that ties with it on day,
    // block and division order: it compares the missing division's id, which it can't
    // (`ElectiveTimes.PeriodOrder`; register 111).
    let ties_without_division = times.iter().enumerate().any(|(i, a)| {
        times.iter().skip(i + 1).any(|b| {
            (a.division_id.is_none() || b.division_id.is_none())
                && a.day == b.day
                && a.block_order == b.block_order
                && a.division_order == b.division_order
        })
    });
    if ties_without_division {
        return Err(Failure::Unexplained);
    }
    times.sort_by(week_order);
    cells.sort_by(|a, b| compare_text(a, b));
    let openness = Openness::read(list(request, "eligibility")?)?;
    let mut offerings = Vec::new();
    for o in list(request, "offerings")? {
        offerings.push((
            text(o.get("id"), "offerings")?,
            opt_text(o.get("activity"), "offerings")?,
            ticked(o.get("proposed"), "offerings")?,
        ));
    }
    for at in &mut times {
        for (id, activity, proposed) in &offerings {
            if !proposed && openness.open_at(activity, at) {
                at.offering_ids.push(Some(id.clone()));
            }
        }
    }
    Ok(json!({
        "times": times.iter().map(Time::to_json).collect::<Vec<_>>(),
        "cells": cells,
    }))
}

/// A time as `seatCounts` is given it: its key, day, block, bunks and offerings.
fn read_time(t: &Value) -> Result<Time, Failure> {
    let ids = |name: &'static str| -> Result<Vec<Option<String>>, Failure> {
        t.get(name)
            .and_then(Value::as_array)
            .ok_or_else(|| missing("times"))?
            .iter()
            .map(|v| opt_text(Some(v), "times"))
            .collect()
    };
    Ok(Time {
        key: text(t.get("key"), "times")?,
        day: day_of(t.get("day"), "times")?,
        block_id: opt_text(t.get("blockId"), "times")?,
        block_name: None,
        start_time: None,
        block_order: 0,
        division_id: None,
        division_order: 0,
        group_ids: ids("groupIds")?,
        offering_ids: ids("offeringIds")?,
    })
}

/// Campers per offering per elective time (`ElectiveSeatCounts`, ELECT-4.11).
struct Counts<'a> {
    times: &'a [Time],
    by_slot: HashMap<String, Vec<usize>>,
    counts: HashMap<String, usize>,
    // (time key, offering, count), in the order first counted.
    order: Vec<(String, Option<String>, i64)>,
}

impl<'a> Counts<'a> {
    fn new(times: &'a [Time]) -> Self {
        let mut by_slot: HashMap<String, Vec<usize>> = HashMap::new();
        for (i, t) in times.iter().enumerate() {
            by_slot
                .entry(slot_of(&t.day, t.block_id.as_deref()))
                .or_default()
                .push(i);
        }
        Self {
            times,
            by_slot,
            counts: HashMap::new(),
            order: Vec::new(),
        }
    }

    /// A seat counted at the time the camper's bunk takes at its day and block (no bunk: the
    /// first time there), when that time offers its offering; else not at all.
    fn seat(&mut self, group: &Option<String>, slot: &str, offering: &Option<String>) {
        let at = self.by_slot.get(slot).and_then(|here| match group {
            None => here.first().copied(),
            Some(_) => here.iter().copied().find(|&i| {
                self.times
                    .get(i)
                    .is_some_and(|t| t.group_ids.contains(group))
            }),
        });
        if let Some(at) = at {
            self.add(at, offering);
        }
    }

    /// A seat at a time already found, when that time offers its offering.
    fn add(&mut self, at: usize, offering: &Option<String>) {
        let Some(time) = self.times.get(at) else {
            return;
        };
        if !time.offering_ids.contains(offering) {
            return;
        }
        let key = format!("{}|{}", time.key, or_null(offering.as_deref()));
        let next = self.order.len();
        let i = *self.counts.entry(key).or_insert(next);
        if i == next {
            self.order.push((time.key.clone(), offering.clone(), 0));
        }
        if let Some(entry) = self.order.get_mut(i) {
            entry.2 += 1;
        }
    }

    /// The campers in the offering at that time (0 when none).
    fn at(&self, at: usize, offering: &Option<String>) -> i64 {
        let Some(time) = self.times.get(at) else {
            return 0;
        };
        let key = format!("{}|{}", time.key, or_null(offering.as_deref()));
        self.counts
            .get(&key)
            .and_then(|&i| self.order.get(i))
            .map_or(0, |entry| entry.2)
    }
}

/// The door's `seatCounts` (`ElectiveSeatCounts`): `times` as `electiveTimes` answers them
/// (in division order within a day and block); `seated` seats by their camper's bunk, day and
/// block; `added` seats at a time already found, by its key; `at` asks the count of an offering
/// at a time. Answers `{ counted: [{ time, offering, count }], at: [count] }`, counted in the
/// order first counted.
pub fn seat_counts(request: &Value) -> Result<Value, Failure> {
    let times = list(request, "times")?
        .iter()
        .map(read_time)
        .collect::<Result<Vec<_>, Failure>>()?;
    let time_of = |v: &Value, field: &'static str| -> Result<(usize, Option<String>), Failure> {
        let key = text(v.get("time"), field)?;
        let at = times
            .iter()
            .position(|t| t.key == key)
            .ok_or_else(|| missing(field))?;
        Ok((at, opt_text(v.get("offering"), field)?))
    };
    let mut counts = Counts::new(&times);
    for s in list(request, "seated")? {
        let slot = slot_of(
            &day_of(s.get("day"), "seated")?,
            opt_text(s.get("blockId"), "seated")?.as_deref(),
        );
        counts.seat(
            &opt_text(s.get("group"), "seated")?,
            &slot,
            &opt_text(s.get("offering"), "seated")?,
        );
    }
    for a in list(request, "added")? {
        let (at, offering) = time_of(a, "added")?;
        counts.add(at, &offering);
    }
    let mut asked = Vec::new();
    for a in list(request, "at")? {
        let (at, offering) = time_of(a, "at")?;
        asked.push(counts.at(at, &offering));
    }
    let counted: Vec<Value> = counts
        .order
        .iter()
        .map(|(at, offering, count)| {
            let mut c = Map::new();
            c.insert("time".into(), Value::from(at.clone()));
            c.insert("offering".into(), json!(offering));
            c.insert("count".into(), Value::from(*count));
            Value::Object(c)
        })
        .collect();
    Ok(json!({ "counted": counted, "at": asked }))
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

    #[test]
    fn a_cell_number_names_an_item_from_1() {
        let items = [Item {
            kind: Some("E".into()),
            id: Some("s".into()),
        }];
        assert!(item_of(&items, "1").is_some());
        for cell in ["0", "2", "", " ", "+1", "1234567890", "x"] {
            assert!(item_of(&items, cell).is_none(), "{cell}");
        }
    }
}
