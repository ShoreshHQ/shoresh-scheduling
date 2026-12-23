//! The door's `seatCounts` (`ElectiveSeatCounts`, ELECT-4.11): how many campers sit in an
//! offering at each elective time.

use std::collections::HashMap;

use serde_json::{Value, json};

use crate::failure::Failure;

use super::fields::{day_str, list, missing, opt_str, or_null, slot_of, str_of};

/// A time as `electiveTimes` answers it, with what counting needs.
struct Time<'a> {
    key: &'a str,
    slot: String,
    group_ids: Vec<Option<&'a str>>,
    offering_ids: Vec<Option<&'a str>>,
}

/// A seat by its camper's bunk, day and block.
struct Seated<'a> {
    slot: String,
    group: Option<&'a str>,
    offering: Option<&'a str>,
}

/// The request, read: `added` and `at` name their time by its place in `times`.
struct Ask<'a> {
    times: Vec<Time<'a>>,
    seated: Vec<Seated<'a>>,
    added: Vec<(usize, Option<&'a str>)>,
    at: Vec<(usize, Option<&'a str>)>,
}

fn read(request: &Value) -> Result<Ask<'_>, Failure> {
    let times = list(request, "times")?
        .iter()
        .map(read_time)
        .collect::<Result<Vec<_>, Failure>>()?;
    let seated = list(request, "seated")?
        .iter()
        .map(|s| {
            let slot = slot_of(
                day_str(s.get("day"), "seated")?,
                opt_str(s.get("blockId"), "seated")?,
            );
            Ok(Seated {
                slot,
                group: opt_str(s.get("group"), "seated")?,
                offering: opt_str(s.get("offering"), "seated")?,
            })
        })
        .collect::<Result<_, Failure>>()?;
    let added = list(request, "added")?
        .iter()
        .map(|a| time_of(&times, a, "added"))
        .collect::<Result<_, Failure>>()?;
    let at = list(request, "at")?
        .iter()
        .map(|a| time_of(&times, a, "at"))
        .collect::<Result<_, Failure>>()?;
    Ok(Ask {
        times,
        seated,
        added,
        at,
    })
}

/// A time named by its key: the first time of that key, else the request can't be read.
fn time_of<'a>(
    times: &[Time],
    v: &'a Value,
    field: &'static str,
) -> Result<(usize, Option<&'a str>), Failure> {
    let key = str_of(v.get("time"), field)?;
    let at = times
        .iter()
        .position(|t| t.key == key)
        .ok_or_else(|| missing(field))?;
    Ok((at, opt_str(v.get("offering"), field)?))
}

fn read_time(t: &Value) -> Result<Time<'_>, Failure> {
    let ids = |name: &'static str| -> Result<Vec<Option<&str>>, Failure> {
        t.get(name)
            .and_then(Value::as_array)
            .ok_or_else(|| missing("times"))?
            .iter()
            .map(|v| opt_str(Some(v), "times"))
            .collect()
    };
    let key = str_of(t.get("key"), "times")?;
    let slot = slot_of(
        day_str(t.get("day"), "times")?,
        opt_str(t.get("blockId"), "times")?,
    );
    Ok(Time {
        key,
        slot,
        group_ids: ids("groupIds")?,
        offering_ids: ids("offeringIds")?,
    })
}

/// Campers per offering per time, counted under "<time key>|<offering>" as Apex keys them (two
/// times of one key count together).
struct Counts<'a> {
    times: &'a [Time<'a>],
    by_slot: HashMap<&'a str, Vec<usize>>,
    index: HashMap<String, usize>,
    /// (time key, offering, count), in the order first counted.
    order: Vec<(&'a str, Option<&'a str>, i64)>,
}

impl<'a> Counts<'a> {
    fn new(times: &'a [Time<'a>]) -> Self {
        let mut by_slot: HashMap<&str, Vec<usize>> = HashMap::new();
        for (i, t) in times.iter().enumerate() {
            by_slot.entry(&t.slot).or_default().push(i);
        }
        Self {
            times,
            by_slot,
            index: HashMap::new(),
            order: Vec::new(),
        }
    }

    /// A seat counted at the time the camper's bunk takes at its day and block (no bunk: the
    /// first time there), when that time offers its offering; else not at all.
    fn seat(&mut self, seat: &Seated<'a>) {
        let at = self
            .by_slot
            .get(seat.slot.as_str())
            .and_then(|here| match seat.group {
                None => here.first().copied(),
                Some(_) => here.iter().copied().find(|&i| {
                    self.times
                        .get(i)
                        .is_some_and(|t| t.group_ids.contains(&seat.group))
                }),
            });
        if let Some(at) = at {
            self.add(at, seat.offering);
        }
    }

    /// A seat at a time already found, when that time offers its offering.
    fn add(&mut self, at: usize, offering: Option<&'a str>) {
        let Some(time) = self.times.get(at) else {
            return;
        };
        if !time.offering_ids.contains(&offering) {
            return;
        }
        let next = self.order.len();
        let i = *self.index.entry(key(time, offering)).or_insert(next);
        if i == next {
            self.order.push((time.key, offering, 0));
        }
        if let Some(entry) = self.order.get_mut(i) {
            entry.2 += 1;
        }
    }

    /// The campers in the offering at that time (0 when none).
    fn at(&self, at: usize, offering: Option<&str>) -> i64 {
        self.times
            .get(at)
            .and_then(|time| self.index.get(&key(time, offering)))
            .and_then(|&i| self.order.get(i))
            .map_or(0, |entry| entry.2)
    }
}

fn key(time: &Time, offering: Option<&str>) -> String {
    format!("{}|{}", time.key, or_null(offering))
}

/// The door's `seatCounts`: `seated` seats by bunk, day and block, `added` seats at a time
/// already found, `at` the counts asked for. Answers `{ counted: [{ time, offering, count }],
/// at: [count] }`, counted in the order first counted.
pub fn seat_counts(request: &Value) -> Result<Value, Failure> {
    let ask = read(request)?;
    let mut counts = Counts::new(&ask.times);
    for s in &ask.seated {
        counts.seat(s);
    }
    for &(at, offering) in &ask.added {
        counts.add(at, offering);
    }
    let asked: Vec<i64> = ask.at.iter().map(|&(at, o)| counts.at(at, o)).collect();
    let counted: Vec<Value> = counts
        .order
        .iter()
        .map(
            |(time, offering, count)| json!({ "time": time, "offering": offering, "count": count }),
        )
        .collect();
    Ok(json!({ "counted": counted, "at": asked }))
}
