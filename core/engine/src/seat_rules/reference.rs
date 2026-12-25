//! The old seat rules, word for word (`seat_rules.rs` and `seat_reads.rs` before the typed step),
//! kept under `#[cfg(test)]` as the reference the differential compares against (convention point
//! 5). The only edit: `reads` takes its helpers from `rules`, its old home.
#![allow(clippy::all, clippy::pedantic, clippy::iter_over_hash_type, dead_code)]

pub mod rules {
    // The pure elective seat rules that live in Apex today (electives slice E7; repo ADR 0018
    // choices 30 to 32): an offering's seat limit and the seats Assign may fill beside the locks
    // (ELECT-4.1, 4.4), where an elective set sits on a schedule, its elective times and what each
    // offers (ELECT-4.10, 5.14), and how many campers sit in an offering at each time (ELECT-4.11).
    // Pure rules: the part reads the run's records and saves; these answer from what it read.
    //
    // Ported from Apex (`ElectiveSeatCounts`, `ElectiveSeatTally.freeSeats`, `ElectiveTimes`,
    // `ElectiveOpenness`), with Apex's own rules kept: `==` on text ignores capitals (an item's kind
    // and id against the set's), an id is matched by its text, a map keeps the last row of a key,
    // and a missing id or block is written "null" in a key, as Apex writes it.

    use std::cmp::Ordering;
    use std::collections::HashMap;

    use serde_json::{Map, Value, json};

    use crate::camp_words::same_text;
    use crate::failure::{Failure, Problem};
    use crate::js::compare_text;

    pub(crate) fn missing(field: &'static str) -> Failure {
        Failure::Refused {
            problem: Problem {
                field: Some(field),
                ..Problem::of("requestMissing")
            },
        }
    }

    /// Text, or None for null or left out; anything else refuses the request, naming `field`.
    pub(crate) fn opt_text(
        v: Option<&Value>,
        field: &'static str,
    ) -> Result<Option<String>, Failure> {
        match v {
            None | Some(Value::Null) => Ok(None),
            Some(Value::String(s)) => Ok(Some(s.clone())),
            Some(_) => Err(missing(field)),
        }
    }

    pub(crate) fn text(v: Option<&Value>, field: &'static str) -> Result<String, Failure> {
        opt_text(v, field)?.ok_or_else(|| missing(field))
    }

    /// A whole number (the fields hold no decimals), or None for null or left out.
    pub(crate) fn opt_int(v: Option<&Value>, field: &'static str) -> Result<Option<i64>, Failure> {
        match v {
            None | Some(Value::Null) => Ok(None),
            Some(n) => n.as_i64().map(Some).ok_or_else(|| missing(field)),
        }
    }

    /// Ticked only when true (Apex `== true`); null or left out is not.
    pub(crate) fn ticked(v: Option<&Value>, field: &'static str) -> Result<bool, Failure> {
        match v {
            None | Some(Value::Null) => Ok(false),
            Some(Value::Bool(b)) => Ok(*b),
            Some(_) => Err(missing(field)),
        }
    }

    pub(crate) fn list<'a>(
        request: &'a Value,
        field: &'static str,
    ) -> Result<&'a Vec<Value>, Failure> {
        request
            .get(field)
            .and_then(Value::as_array)
            .ok_or_else(|| missing(field))
    }

    /// A day as Apex writes a date, "2027-07-06".
    pub(crate) fn day_of(v: Option<&Value>, field: &'static str) -> Result<String, Failure> {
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
    pub(crate) fn or_null(v: Option<&str>) -> &str {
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
    fn item_at<'a>(
        items: &'a [Item],
        rows: &[Vec<String>],
        g: usize,
        b: usize,
    ) -> Option<&'a Item> {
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
        /// Activities closed in the run's week (ELECT-4.13): offered at no time.
        closed: Vec<Option<String>>,
    }

    impl Openness {
        fn read(rows: &[Value], closed: Vec<Option<String>>) -> Result<Self, Failure> {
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
            Ok(Self {
                rows: by_activity,
                closed,
            })
        }

        fn open_at(&self, activity: &Option<String>, at: &Time) -> bool {
            if self.closed.contains(activity) {
                return false;
            }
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
    /// Apex writes it, by code unit; a time with no division after the divisions it ties with
    /// (`ElectiveTimes.PeriodOrder`; register 111).
    fn week_order(a: &Time, b: &Time) -> Ordering {
        a.day
            .cmp(&b.day)
            .then(a.block_order.cmp(&b.block_order))
            .then(a.division_order.cmp(&b.division_order))
            .then_with(
                || match (a.division_id.as_deref(), b.division_id.as_deref()) {
                    (Some(x), Some(y)) => compare_text(x, y),
                    (x, y) => x.is_none().cmp(&y.is_none()),
                },
            )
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
        times.sort_by(week_order);
        cells.sort_by(|a, b| compare_text(a, b));
        let closed = match request.get("closed") {
            None | Some(Value::Null) => Vec::new(),
            Some(Value::Array(a)) => a
                .iter()
                .map(|id| opt_text(Some(id), "closed"))
                .collect::<Result<Vec<_>, Failure>>()?,
            Some(_) => return Err(missing("closed")),
        };
        let openness = Openness::read(list(request, "eligibility")?, closed)?;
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
        let time_of =
            |v: &Value, field: &'static str| -> Result<(usize, Option<String>), Failure> {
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
}

pub mod reads {
    // The seat rules that read records in Apex today (electives slices E7, E8; repo ADR 0018): what
    // Assign seats' preview counts (API-1.106, CORE-6.22), the places Finalize finds double-booked
    // (ELECT-5.15) with other programs' groups there (ELECT-5.13), what Clear says of seats left on
    // an earlier published schedule (ELECT-2.12), and what one gesture on a linked choice may change
    // (ELECT-4.12). Pure rules: the part reads the records; these answer from what it read.
    //
    // Ported from Apex (`AssignSeatsChange.hold` and `counted`, `ElectivePlaceClashes.overOf`,
    // `ElectivePlaceOthers.addAt`, `ElectiveClearEarlier.earlierOf`, `LinkedChoiceChecks` with
    // `LinkedChoiceDivisionChecks`), with Apex's own rules kept: `==` on text ignores capitals (who
    // a linked choice applies to), a set or map's key doesn't, an id is matched by its
    // text, a map keeps the last row of a key, and a missing value is written "null" in a key.

    use std::collections::{HashMap, HashSet};

    use serde_json::{Value, json};

    use super::rules::{day_of, list, missing, opt_int, opt_text, or_null, text, ticked};
    use crate::camp_words::same_text;
    use crate::failure::{Failure, Problem};
    use crate::js::compare_text;

    /// Ids as a part sends them; null kept (Apex lists hold it).
    fn ids(v: Option<&Value>, field: &'static str) -> Result<Vec<Option<String>>, Failure> {
        match v {
            None | Some(Value::Null) => Ok(Vec::new()),
            Some(Value::Array(a)) => a.iter().map(|id| opt_text(Some(id), field)).collect(),
            Some(_) => Err(missing(field)),
        }
    }

    fn rows<'a>(v: Option<&'a Value>, field: &'static str) -> Result<&'a [Value], Failure> {
        match v {
            None | Some(Value::Null) => Ok(&[]),
            Some(Value::Array(a)) => Ok(a),
            Some(_) => Err(missing(field)),
        }
    }

    fn refused(problem: &'static str) -> Failure {
        Failure::Refused {
            problem: Problem::of(problem),
        }
    }

    /// Ids in Apex's `List<Id>.sort()` order, by their text.
    fn by_text(a: &Option<String>, b: &Option<String>) -> std::cmp::Ordering {
        compare_text(or_null(a.as_deref()), or_null(b.as_deref()))
    }

    /// "camper|2027-07-06|block": a seat's camper, day and time (`ElectiveSeatChecks.seatKey`, a
    /// time block, else a special day's own).
    fn seat_key(v: &Value, field: &'static str) -> Result<String, Failure> {
        let block =
            opt_text(v.get("timeBlock"), field)?.or(opt_text(v.get("specialBlock"), field)?);
        Ok(format!(
            "{}|{}|{}",
            or_null(opt_text(v.get("camper"), field)?.as_deref()),
            day_of(v.get("day"), field)?,
            or_null(block.as_deref())
        ))
    }

    /// The door's `seatChange` (`AssignSeatsChange.hold` and `counted`; API-1.106, CORE-6.22): what
    /// Assign of the seats `sent` would do to the run's seats `there` now. A locked seat stays (each
    /// camper, day and time counted once); a seat sent where a locked one is stays with it; else it
    /// is placed, stays (the same offering) or moves to another; an unlocked seat nothing was sent
    /// for is taken out. Answers `{ placed, moved, takenOut, same, locked }`.
    pub fn seat_change(request: &Value) -> Result<Value, Failure> {
        let mut unlocked: HashMap<String, Option<String>> = HashMap::new();
        let mut locked: HashSet<String> = HashSet::new();
        for t in list(request, "there")? {
            let key = seat_key(t, "there")?;
            if ticked(t.get("locked"), "there")? {
                locked.insert(key);
            } else {
                unlocked.insert(key, opt_text(t.get("offering"), "there")?);
            }
        }
        let locked_count = locked.len();
        let (mut placed, mut moved, mut same) = (0, 0, 0);
        for s in list(request, "sent")? {
            let key = seat_key(s, "sent")?;
            if locked.remove(&key) {
                continue;
            }
            match unlocked.remove(&key) {
                None => placed += 1,
                Some(there) if there == opt_text(s.get("offering"), "sent")? => same += 1,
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

    /// Minutes after midnight of "09:00" (`ElectivePlaceOthers.minutesOf`): one or two digits, a
    /// colon, two digits, then anything but a line's end; None when it isn't a time.
    fn minutes_of(clock: Option<&str>) -> Option<i64> {
        let clock = clock?;
        let (hours, rest) = clock.split_once(':')?;
        let digits = |s: &str| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit());
        let minutes = rest.get(..2)?;
        let after = rest.get(2..)?;
        let line_end = |c: char| matches!(c, '\n' | '\r' | '\u{85}' | '\u{2028}' | '\u{2029}');
        if hours.len() > 2 || !digits(hours) || !digits(minutes) || after.chars().any(line_end) {
            return None;
        }
        Some(hours.parse::<i64>().ok()? * 60 + minutes.parse::<i64>().ok()?)
    }

    /// The door's `othersAt` (`ElectivePlaceOthers.addAt`, ELECT-5.13): `block` the set's time block
    /// (`start`, `end`), `here` the groups at each place the run's bunks use then, `entries` other
    /// programs' (`start`, `end`, `groups`, `place`, `names`). Each place gains the most other groups
    /// there at any one moment of the block, with what they do there by name; nothing when the block
    /// has no times. Answers `{ places: [{ place, groups, inUseBy }] }` by place.
    pub fn others_at(request: &Value) -> Result<Value, Failure> {
        let block = request.get("block").ok_or_else(|| missing("block"))?;
        let start = minutes_of(opt_text(block.get("start"), "block")?.as_deref());
        let finish = minutes_of(opt_text(block.get("end"), "block")?.as_deref());
        let block = match (start, finish) {
            (Some(s), Some(f)) if f > s => Some((s, f)),
            _ => None,
        };
        let mut here: Vec<(Option<String>, i64)> = Vec::new();
        for h in list(request, "here")? {
            let place = opt_text(h.get("place"), "here")?;
            let groups = opt_int(h.get("groups"), "here")?.ok_or_else(|| missing("here"))?;
            match here.iter_mut().find(|(p, _)| *p == place) {
                Some(at) => at.1 = groups,
                None => here.push((place, groups)),
            }
        }
        // place -> [from, to, groups] spans inside the block, and the names there.
        let mut spans: HashMap<Option<String>, Vec<(i64, i64, i64)>> = HashMap::new();
        let mut named: HashMap<Option<String>, Vec<String>> = HashMap::new();
        for e in list(request, "entries")? {
            let place = opt_text(e.get("place"), "entries")?;
            let groups = opt_int(e.get("groups"), "entries")?.unwrap_or(0);
            let mut names = Vec::new();
            for n in rows(e.get("names"), "entries")? {
                names.push(or_null(opt_text(Some(n), "entries")?.as_deref()).to_string());
            }
            let begins = minutes_of(opt_text(e.get("start"), "entries")?.as_deref());
            let ends = minutes_of(opt_text(e.get("end"), "entries")?.as_deref());
            let Some((b0, b1)) = block else { continue };
            let (Some(begins), Some(ends)) = (begins, ends) else {
                continue;
            };
            // A place of no id isn't one the run's bunks use (Apex's map holds no null key there).
            if !(begins < b1 && b0 < ends)
                || place.is_none()
                || !here.iter().any(|(p, _)| *p == place)
            {
                continue;
            }
            spans
                .entry(place.clone())
                .or_default()
                .push((begins.max(b0), ends.min(b1), groups));
            let these = named.entry(place).or_default();
            for n in names {
                if !these.contains(&n) {
                    these.push(n);
                }
            }
        }
        let mut places: Vec<Value> = Vec::new();
        here.sort_by(|a, b| by_text(&a.0, &b.0));
        for (place, groups) in here {
            let most = spans.get(&place).map_or(0, |s| most_at_once(s));
            let mut names = named.remove(&place).unwrap_or_default();
            names.sort_by(|a, b| compare_text(a, b));
            places.push(json!({ "place": place, "groups": groups + most, "inUseBy": names }));
        }
        Ok(json!({ "places": places }))
    }

    /// The most groups there at any one moment: some span's start is always such a moment.
    fn most_at_once(spans: &[(i64, i64, i64)]) -> i64 {
        spans
            .iter()
            .map(|at| {
                spans
                    .iter()
                    .filter(|s| s.0 <= at.0 && at.0 < s.1)
                    .map(|s| s.2)
                    .sum::<i64>()
            })
            .fold(0, i64::max)
    }

    /// "2027-07-06|tb1" (`ElectiveTimes.slotOf`).
    fn slot_of(
        v: &Value,
        field: &'static str,
    ) -> Result<(String, String, Option<String>), Failure> {
        let day = day_of(v.get("day"), field)?;
        let block = opt_text(v.get("block"), field)?;
        Ok((format!("{day}|{}", or_null(block.as_deref())), day, block))
    }

    /// The door's `placeClashes` (`ElectivePlaceClashes.overOf` with `addOne` and `fitOf`,
    /// ELECT-5.15): `periods` the run's set's times in the order of the week, `groups` each group at
    /// a place then (one each; a group of no place counts nowhere), `places` each place's name and
    /// groups that fit (at least 1, a fraction dropped). Each place holding more than fit, at each
    /// time once (its first period), by name then id. Answers `{ over: [{ day, block, place }] }`.
    pub fn place_clashes(request: &Value) -> Result<Value, Failure> {
        let mut counts: HashMap<String, HashMap<String, i64>> = HashMap::new();
        for g in list(request, "groups")? {
            let (slot, _, _) = slot_of(g, "groups")?;
            let here = counts.entry(slot).or_default();
            if let Some(place) = opt_text(g.get("place"), "groups")? {
                *here.entry(place).or_insert(0) += 1;
            }
        }
        let mut fits: HashMap<String, (Option<String>, i64)> = HashMap::new();
        for p in list(request, "places")? {
            let fit = match p.get("fit") {
                None | Some(Value::Null) => 1.0,
                Some(n) => n.as_f64().ok_or_else(|| missing("places"))?,
            };
            // A place's groups that fit: below 1 is 1; else its whole part (Apex Decimal.intValue).
            #[allow(clippy::cast_possible_truncation)]
            let fit = if fit < 1.0 { 1 } else { fit.trunc() as i64 };
            fits.insert(
                text(p.get("id"), "places")?,
                (opt_text(p.get("name"), "places")?, fit),
            );
        }
        let mut over = Vec::new();
        for at in list(request, "periods")? {
            let (slot, day, block) = slot_of(at, "periods")?;
            let Some(here) = counts.remove(&slot) else {
                continue;
            };
            let mut found: Vec<(String, &String)> = Vec::new();
            for (place, groups) in &here {
                if let Some((name, fit)) = fits.get(place)
                    && groups > fit
                {
                    found.push((format!("{}|{place}", or_null(name.as_deref())), place));
                }
            }
            found.sort_by(|a, b| compare_text(&a.0, &b.0));
            for (_, place) in found {
                over.push(json!({ "day": day, "block": block, "place": place }));
            }
        }
        Ok(json!({ "over": over }))
    }

    /// "week:program:" (`ElectiveClearEarlier.placeOf`).
    fn place_of(week: Option<&str>, program: Option<&str>) -> String {
        format!("{}:{}:", or_null(week), or_null(program))
    }

    /// The door's `clearEarlier` (`ElectiveClearEarlier.earlierOf`, `statusesOf`, `namedOf`;
    /// ELECT-2.12): `runs` the season's (name, week, program, whether it is `stillWorkedOn` and whether
    /// it is on an `earlier` published schedule), `schedules` each week and program's (whether it
    /// `hasDraft` and `hasPublished`), `programs` the season's. The runs still worked on, on an earlier
    /// published schedule, by week and program in the order of their first run, each with its
    /// program's name (none in a season of one program), whether the week is built first (no draft)
    /// and unpublished first (one is published). Answers
    /// `{ earlier: [{ week, program, runs, build, unpublish }] }`.
    pub fn clear_earlier(request: &Value) -> Result<Value, Failure> {
        let mut has: HashMap<String, (bool, bool)> = HashMap::new();
        for s in list(request, "schedules")? {
            let place = place_of(
                opt_text(s.get("week"), "schedules")?.as_deref(),
                opt_text(s.get("program"), "schedules")?.as_deref(),
            );
            let (draft, published) = has.entry(place).or_default();
            *draft |= ticked(s.get("hasDraft"), "schedules")?;
            *published |= ticked(s.get("hasPublished"), "schedules")?;
        }
        let mut named: HashMap<Option<String>, Option<String>> = HashMap::new();
        for p in list(request, "programs")? {
            named.insert(
                opt_text(p.get("id"), "programs")?,
                opt_text(p.get("name"), "programs")?,
            );
        }
        if named.len() <= 1 {
            named.clear();
        }
        let mut places: Vec<String> = Vec::new();
        let mut earlier: Vec<Value> = Vec::new();
        for r in list(request, "runs")? {
            if !(ticked(r.get("stillWorkedOn"), "runs")? && ticked(r.get("earlier"), "runs")?) {
                continue;
            }
            let week = opt_text(r.get("week"), "runs")?;
            let program = opt_text(r.get("program"), "runs")?;
            let place = place_of(week.as_deref(), program.as_deref());
            let name = opt_text(r.get("name"), "runs")?;
            let at = match places.iter().position(|p| *p == place) {
                Some(at) => at,
                None => {
                    let (draft, published) = has.get(&place).copied().unwrap_or_default();
                    places.push(place);
                    earlier.push(json!({
                        "week": week,
                        "program": named.get(&program).cloned().flatten(),
                        "runs": [],
                        "build": !draft,
                        "unpublish": published,
                    }));
                    places.len() - 1
                }
            };
            if let Some(Value::Array(runs)) = earlier.get_mut(at).and_then(|e| e.get_mut("runs")) {
                runs.push(json!(name));
            }
        }
        Ok(json!({ "earlier": earlier }))
    }

    /// "Tuesday|<block>": a period (`LinkedChoiceChecks`).
    fn periods(v: Option<&Value>, field: &'static str) -> Result<Vec<String>, Failure> {
        rows(v, field)?
            .iter()
            .map(|p| {
                Ok(format!(
                    "{}|{}",
                    or_null(opt_text(p.get("weekday"), field)?.as_deref()),
                    or_null(opt_text(p.get("block"), field)?.as_deref())
                ))
            })
            .collect()
    }

    /// Apex's `name.trim().length() > 80`: characters at or below a space off both ends, counted in
    /// UTF-16 units (`LinkedChoiceChecks.LONGEST_NAME`, what the field holds).
    fn too_long(name: Option<&str>) -> bool {
        name.is_some_and(|n| n.trim_matches(|c| c <= ' ').encode_utf16().count() > 80)
    }

    /// The door's `linkedChoiceEdit` (`LinkedChoiceChecks.refuseLongName` and `refuse`, with
    /// `LinkedChoiceDivisionChecks`; ELECT-4.12): one gesture on a linked choice (`name`,
    /// `appliesTo`, `periodsOn`, `seenPeriods`, `divisionsOn`, `divisionsOff`), on `choice` as held
    /// (null for a new one), where its `set` (its `season`) sits (`placed` cells, with their
    /// divisions), with the `divisions` ticked as read. Refused, in this order: a name longer than 80
    /// (`nameTooLong`); a division ticked or unticked while it applies to All
    /// (`divisionsWhileAll`); a period ticked that it doesn't hold, wasn't seen holding and the set
    /// doesn't sit at (`periodNotThere`); a division ticked it doesn't name that isn't one of the
    /// season's, is a holding record, or isn't where the set sits (`divisionNotThere`). The last two
    /// name the `period` or `division` and whether every schedule was read (`complete`), as today's
    /// sentence does. Unticking is never refused. Answers `{ "ok": true }`.
    pub fn linked_choice_edit(request: &Value) -> Result<Value, Failure> {
        if too_long(opt_text(request.get("name"), "name")?.as_deref()) {
            return Err(refused("nameTooLong"));
        }
        let choice = match request.get("choice") {
            None | Some(Value::Null) => None,
            Some(c) => Some(c),
        };
        let applies_to = match opt_text(request.get("appliesTo"), "appliesTo")? {
            Some(a) => Some(a),
            None => match choice {
                None => Some("All".to_string()),
                Some(c) => opt_text(c.get("appliesTo"), "choice")?,
            },
        };
        let on = ids(request.get("divisionsOn"), "divisionsOn")?;
        let off = ids(request.get("divisionsOff"), "divisionsOff")?;
        if applies_to.is_some_and(|a| same_text(&a, "All")) && !(on.is_empty() && off.is_empty()) {
            return Err(refused("divisionsWhileAll"));
        }
        let placed = request.get("placed").ok_or_else(|| missing("placed"))?;
        let cells = rows(placed.get("cells"), "placed")?;
        let mut held: HashSet<String> = HashSet::new();
        if let Some(c) = choice {
            held.extend(periods(c.get("periods"), "choice")?);
            held.extend(periods(request.get("seenPeriods"), "seenPeriods")?);
        }
        let sits: HashSet<String> = periods(Some(&Value::Array(cells.to_vec())), "placed")?
            .into_iter()
            .collect();
        // Every schedule was read unless the part says otherwise (Apex's Places starts complete).
        let complete = match placed.get("complete") {
            None | Some(Value::Null) => true,
            given => ticked(given, "placed")?,
        };
        let on_periods = rows(request.get("periodsOn"), "periodsOn")?;
        for (key, period) in periods(request.get("periodsOn"), "periodsOn")?
            .into_iter()
            .zip(on_periods)
        {
            if !held.contains(&key) && !sits.contains(&key) {
                // What today's sentence names: the period, and whether every schedule was read.
                let about = json!({
                    "weekday": opt_text(period.get("weekday"), "periodsOn")?,
                    "block": opt_text(period.get("block"), "periodsOn")?,
                });
                return Err(Failure::Refused {
                    problem: Problem::of("periodNotThere")
                        .with("period", about)
                        .with("complete", json!(complete)),
                });
            }
        }
        let mut asked: Vec<String> = on.into_iter().flatten().collect();
        if let Some(c) = choice {
            let named = ids(c.get("divisions"), "choice")?;
            asked.retain(|d| !named.contains(&Some(d.clone())));
        }
        if asked.is_empty() {
            return Ok(json!({ "ok": true }));
        }
        let mut there: HashSet<Option<String>> = HashSet::new();
        for cell in cells {
            there.extend(ids(cell.get("divisions"), "placed")?);
        }
        let set = request.get("set").ok_or_else(|| missing("set"))?;
        let season = opt_text(set.get("season"), "set")?;
        let mut found: HashMap<String, &Value> = HashMap::new();
        for d in list(request, "divisions")? {
            found.insert(text(d.get("id"), "divisions")?, d);
        }
        for d in &asked {
            let offered = match found.get(d) {
                None => false,
                Some(division) => {
                    opt_text(division.get("season"), "divisions")? == season
                        // DIV-1.1: a holding record is no division.
                        && !ticked(division.get("noDivision"), "divisions")?
                        && (there.is_empty() || there.contains(&Some(d.clone())))
                }
            };
            if !offered {
                return Err(Failure::Refused {
                    problem: Problem::of("divisionNotThere")
                        .with("division", json!(d))
                        .with("complete", json!(complete)),
                });
            }
        }
        Ok(json!({ "ok": true }))
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn times_as_apex_reads_them() {
            assert_eq!(minutes_of(Some("09:00")), Some(540));
            assert_eq!(minutes_of(Some("9:30 AM")), Some(570));
            assert_eq!(minutes_of(Some("123:00")), None);
            assert_eq!(minutes_of(Some("9:3")), None);
            assert_eq!(minutes_of(Some("9:30\n")), None);
            assert_eq!(minutes_of(None), None);
        }

        #[test]
        fn names_counted_as_apex_counts_them() {
            assert!(!too_long(Some(&format!("  {}  ", "a".repeat(80)))));
            assert!(too_long(Some(&"a".repeat(81))));
            assert!(!too_long(None));
        }
    }
}
