//! Elective seats (ADR 0016; ELECT-4.1-4.4, 4.6, 5.1, 5.2, 5.4): which camper sits in which offering at each elective
//! time, as `electiveEngine.js` assignSeats answers it, byte for byte (the rulebook's seat
//! cases, `rulebook/README.md` "A seat case").
//!
//! Pure: no clock, no randomness. Every order is a total order over the input's ids, compared by
//! UTF-16 code unit (GEN-1.1), so the same input gives the same seats on every machine.
//!
//! The order of the work, as today's solver does it:
//! 1. Locked seats are taken first, never re-decided.
//! 2. Linked choices (a set of periods taken together, more than one time) are placed as sets,
//!    one matching of campers to sets ([`linked_set_plan`] says which sets and periods).
//! 3. Each time is solved in turn (by date, block order, division order, id): a min-cost
//!    matching ([`crate::min_cost`]) where an unranked seat costs more than any rank and less
//!    than no seat, so everyone is placed if a seat exists.
//! 4. An offering under its minimum is dropped, furthest below first, one per round, and its
//!    campers placed again; one holding a taken seat is never dropped.
//! 5. A seat a camper didn't ask for says why when the time shows it (`notRequestedReason`).
//!
//! What a director is told about a run is worked out by the seats screen, never here.

#[cfg(test)]
mod differential;
#[cfg(test)]
mod reference;

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value};

use crate::failure::{Failure, Problem};
use crate::js::{JsMap, compare_text, num};
use crate::min_cost::min_cost_assign;

/// Above any real rank (a 25-choice form tops out at 25), below no seat at all.
const UNRANKED_COST: f64 = 1000.0;

/// "No limit" as a seat count the solver can subtract from (JavaScript's MAX_SAFE_INTEGER).
const NO_LIMIT: f64 = 9_007_199_254_740_991.0;

const CELL_CHOICE: &str = "cell-choice";
const ORDERED_FALLBACK: &str = "ordered-fallback";

/// A rank kind that shows the sheet gave an order (`rankKind.js` hasOrderingEvidence).
fn has_ordering_evidence(kind: Option<&str>) -> bool {
    matches!(kind, Some(CELL_CHOICE | ORDERED_FALLBACK))
}

// ---- Reading the request ----

fn refused(says: &'static str, field: &'static str) -> Failure {
    Failure::Refused {
        problem: Problem {
            field: Some(field),
            ..Problem::of(says)
        },
    }
}

/// An optional id or name: text, or null or left out for none. Anything else is refused.
fn opt_text(
    record: &Value,
    field: &'static str,
    says: &'static str,
) -> Result<Option<String>, Failure> {
    match record.get(field) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => Ok(Some(s.clone())),
        Some(_) => Err(refused(says, field)),
    }
}

/// An id the record can't do without: text.
fn id(record: &Value, field: &'static str) -> Result<String, Failure> {
    opt_text(record, field, "idNotText")?.ok_or_else(|| refused("requestMissing", field))
}

fn opt_id(record: &Value, field: &'static str) -> Result<Option<String>, Failure> {
    opt_text(record, field, "idNotText")
}

/// An optional number: a number, or null or left out for none.
fn opt_number(record: &Value, field: &'static str) -> Result<Option<f64>, Failure> {
    match record.get(field) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Number(n)) => n
            .as_f64()
            .map(Some)
            .ok_or_else(|| refused("requestMissing", field)),
        Some(_) => Err(refused("requestMissing", field)),
    }
}

/// A list of records: a list, or null or left out for none.
fn records<'a>(input: &'a Value, field: &'static str) -> Result<&'a [Value], Failure> {
    match input.get(field) {
        None | Some(Value::Null) => Ok(&[]),
        Some(Value::Array(items)) if items.iter().all(Value::is_object) => Ok(items),
        Some(_) => Err(refused("requestMissing", field)),
    }
}

struct Time {
    id: String,
    date: String,
    block_order: f64,
    division_order: f64,
}

struct Offering {
    time_id: String,
    activity_id: String,
    offering_id: Option<String>,
    key: Option<String>,
    /// The key as given: a seat repeats it, and leaves it out where the offering had none.
    key_given: Option<Value>,
    seats: Option<f64>,
    no_limit: bool,
    minimum: Option<f64>,
}

struct Choice {
    camper_id: Option<String>,
    key: Option<String>,
    linked_choice_id: Option<String>,
    time_id: Option<String>,
    rank: Option<f64>,
    kind: Option<String>,
}

struct Lock {
    camper_id: String,
    time_id: String,
    activity_id: String,
}

/// A linked choice: `name` as the set's order reads it (`name ?? key ?? id`).
struct Linked {
    id: String,
    key: Option<String>,
    name: String,
}

struct LinkedTime {
    linked_choice_id: String,
    time_id: String,
    activity_id: String,
    offering_id: Option<String>,
}

struct Input {
    campers: Vec<String>,
    times: Vec<Time>,
    offerings: Vec<Offering>,
    choices: Vec<Choice>,
    /// Each camper's times, or `None` for every camper at every time.
    attendance: Option<HashMap<String, Vec<String>>>,
    locks: Vec<Lock>,
    linked: Vec<Linked>,
    linked_times: Vec<LinkedTime>,
}

fn read(input: &Value) -> Result<Input, Failure> {
    let campers = records(input, "campers")?
        .iter()
        .map(|c| id(c, "id"))
        .collect::<Result<_, _>>()?;
    let times = records(input, "times")?
        .iter()
        .map(|t| {
            Ok(Time {
                id: id(t, "id")?,
                date: opt_text(t, "date", "requestMissing")?.unwrap_or_default(),
                block_order: opt_number(t, "blockOrder")?.unwrap_or(0.0),
                division_order: opt_number(t, "divisionOrder")?.unwrap_or(0.0),
            })
        })
        .collect::<Result<_, Failure>>()?;
    let offerings = records(input, "offerings")?
        .iter()
        .map(|o| {
            let key = opt_text(o, "key", "requestMissing")?;
            Ok(Offering {
                time_id: id(o, "timeId")?,
                activity_id: id(o, "activityId")?,
                offering_id: opt_id(o, "offeringId")?,
                key_given: o.get("key").cloned(),
                key,
                seats: opt_number(o, "seats")?,
                no_limit: crate::js::truthy(o.get("noLimit")),
                minimum: opt_number(o, "minimum")?,
            })
        })
        .collect::<Result<_, Failure>>()?;
    let choices = records(input, "choices")?
        .iter()
        .map(|p| {
            Ok(Choice {
                camper_id: opt_id(p, "camperId")?,
                key: opt_text(p, "key", "requestMissing")?,
                linked_choice_id: opt_id(p, "linkedChoiceId")?,
                time_id: opt_id(p, "timeId")?,
                rank: opt_number(p, "rank")?,
                kind: opt_text(p, "rankKind", "requestMissing")?,
            })
        })
        .collect::<Result<_, Failure>>()?;
    let attendance = match input.get("attendance") {
        None | Some(Value::Null) => None,
        Some(Value::Object(by_camper)) => {
            let mut out = HashMap::new();
            for (camper, times) in by_camper {
                let list = match times {
                    Value::Null => Vec::new(),
                    Value::Array(items) => items
                        .iter()
                        .map(|t| match t {
                            Value::String(s) => Ok(s.clone()),
                            _ => Err(refused("idNotText", "attendance")),
                        })
                        .collect::<Result<_, _>>()?,
                    _ => return Err(refused("requestMissing", "attendance")),
                };
                out.insert(camper.clone(), list);
            }
            Some(out)
        }
        Some(_) => return Err(refused("requestMissing", "attendance")),
    };
    let locks = records(input, "locks")?
        .iter()
        .map(|l| {
            Ok(Lock {
                camper_id: id(l, "camperId")?,
                time_id: id(l, "timeId")?,
                activity_id: id(l, "activityId")?,
            })
        })
        .collect::<Result<_, Failure>>()?;
    let linked = records(input, "linkedChoices")?
        .iter()
        .map(|c| {
            let id = id(c, "id")?;
            let key = opt_text(c, "key", "requestMissing")?;
            let name = opt_text(c, "name", "requestMissing")?;
            Ok(Linked {
                name: name.or_else(|| key.clone()).unwrap_or_else(|| id.clone()),
                id,
                key,
            })
        })
        .collect::<Result<_, Failure>>()?;
    let linked_times = records(input, "linkedChoiceTimes")?
        .iter()
        .map(|m| {
            Ok(LinkedTime {
                linked_choice_id: id(m, "linkedChoiceId")?,
                time_id: id(m, "timeId")?,
                activity_id: id(m, "activityId")?,
                offering_id: opt_id(m, "offeringId")?,
            })
        })
        .collect::<Result<_, Failure>>()?;
    Ok(Input {
        campers,
        times,
        offerings,
        choices,
        attendance,
        locks,
        linked,
        linked_times,
    })
}

// ---- Ranks ----

/// The best rank held, with its kind (`None` where two rows of one rank disagree on an order).
#[derive(Clone)]
struct Held {
    rank: f64,
    kind: Option<String>,
}

/// Keeps the best (lowest) rank. On a tie the kind survives only when both rows agree on
/// whether there was an order.
fn better(held: Option<Held>, rank: Option<f64>, kind: Option<&str>) -> Option<Held> {
    let Some(rank) = rank else {
        return held;
    };
    let Some(h) = held else {
        return Some(Held {
            rank,
            kind: kind.map(str::to_owned),
        });
    };
    if rank < h.rank {
        return Some(Held {
            rank,
            kind: kind.map(str::to_owned),
        });
    }
    if rank == h.rank {
        if h.kind.as_deref() == kind {
            return Some(Held {
                rank,
                kind: kind.map(str::to_owned),
            });
        }
        let kind = if has_ordering_evidence(h.kind.as_deref()) == has_ordering_evidence(kind) {
            h.kind
        } else {
            None
        };
        return Some(Held { rank, kind });
    }
    Some(h)
}

/// A camper's ranks for one key or linked choice: per time with its own row, and whole-week.
#[derive(Default)]
struct Entry {
    by_time: HashMap<String, Option<Held>>,
    fallback: Option<Held>,
}

impl Entry {
    fn record(&mut self, time_id: Option<&str>, rank: Option<f64>, kind: Option<&str>) {
        match time_id {
            Some(t) => {
                let held = self.by_time.get(t).cloned().flatten();
                self.by_time.insert(t.to_owned(), better(held, rank, kind));
            }
            None => self.fallback = better(self.fallback.take(), rank, kind),
        }
    }
}

type Ranks = HashMap<String, HashMap<String, Entry>>;

fn entry_for<'a>(ranks: &'a mut Ranks, camper: &str, key: &str) -> &'a mut Entry {
    ranks
        .entry(camper.to_owned())
        .or_default()
        .entry(key.to_owned())
        .or_default()
}

/// What a camper gave a key at a time: its own row there, else the whole-week one.
fn best_at(rank_of: &Ranks, camper: &str, time_id: &str, key: Option<&str>) -> Option<Held> {
    let entry = rank_of.get(camper)?.get(key?)?;
    match entry.by_time.get(time_id) {
        Some(held) => held.clone(),
        None => entry.fallback.clone(),
    }
}

/// A linked choice's rank: the best the camper gave at any of its own times, or whole-week. A
/// time they didn't rank is silent, not a vote against.
fn linked_best(by_linked: &Ranks, camper: &str, linked_id: &str, times: &[String]) -> Option<Held> {
    let entry = by_linked.get(camper)?.get(linked_id)?;
    let mut best = entry.fallback.clone();
    for t in times {
        if let Some(held) = entry.by_time.get(t) {
            best = better(
                best,
                held.as_ref().map(|h| h.rank),
                held.as_ref().and_then(|h| h.kind.as_deref()),
            );
        }
    }
    best
}

// ---- Seats ----

fn seat_limit(o: &Offering) -> f64 {
    let unset = !o.no_limit && o.seats.is_none_or(|s| s == 0.0);
    match o.seats {
        Some(s) if !unset && !o.no_limit => s,
        _ => NO_LIMIT,
    }
}

/// A seat taken before its time is solved.
enum Taken {
    Lock,
    Linked {
        linked_id: String,
        key: Value,
        rank: Option<f64>,
        kind: Option<String>,
    },
}

/// The seats taken before each time is solved, by time, in the order they were taken.
type TakenSeats = JsMap<Vec<PrePlaced>, String>;

fn pre_place(pre: &mut TakenSeats, time: &str, p: PrePlaced) {
    if let Some(list) = pre.get_mut(time) {
        list.push(p);
    } else {
        pre.set(time.to_owned(), vec![p]);
    }
}

struct PrePlaced {
    camper_id: String,
    activity_id: String,
    taken: Taken,
}

fn rank_value(rank: Option<f64>) -> Value {
    rank.map_or(Value::Null, num)
}

fn flags(rank: Option<f64>, kind: Option<&str>) -> Value {
    let mut out = Vec::new();
    match rank {
        None => out.push(Value::from("NOT_REQUESTED")),
        Some(r) if r > 1.0 && has_ordering_evidence(kind) => {
            out.push(Value::from("NOT_TOP_CHOICE"))
        }
        Some(_) => {}
    }
    Value::Array(out)
}

/// One seat as the solver answers it.
struct Seat {
    time_id: String,
    camper_id: String,
    row: Map<String, Value>,
}

/// `assignSeats(input)`: `{ ok: true, seats, dropped }`, or a refusal for a request it can't read.
pub fn assign_seats(input: &Value) -> Result<Value, Failure> {
    if !input.is_object() && !input.is_null() {
        return Err(refused("requestMissing", "input"));
    }
    let input = read(input)?;
    let (seats, dropped) = solve(&input);
    let mut out = Map::new();
    out.insert("ok".into(), Value::Bool(true));
    out.insert(
        "seats".into(),
        Value::Array(seats.into_iter().map(|s| Value::Object(s.row)).collect()),
    );
    out.insert("dropped".into(), Value::Array(dropped));
    Ok(Value::Object(out))
}

#[allow(clippy::too_many_lines)]
fn solve(input: &Input) -> (Vec<Seat>, Vec<Value>) {
    let mut seats: Vec<Seat> = Vec::new();
    let mut dropped: Vec<Value> = Vec::new();

    let mut camper_ids: Vec<String> = Vec::new();
    let mut seen_campers = HashSet::new();
    for c in &input.campers {
        if seen_campers.insert(c.clone()) {
            camper_ids.push(c.clone());
        }
    }
    camper_ids.sort_by(|a, b| compare_text(a, b));

    // Sorted first, so a time listed twice keeps the same place whichever copy came first.
    let mut sorted_times: Vec<&Time> = input.times.iter().collect();
    sorted_times.sort_by(|a, b| {
        compare_text(&a.date, &b.date)
            .then_with(|| number_order(a.block_order - b.block_order))
            .then_with(|| number_order(a.division_order - b.division_order))
            .then_with(|| compare_text(&a.id, &b.id))
    });
    let mut time_ids: Vec<String> = Vec::new();
    let mut time_id_set = HashSet::new();
    for t in sorted_times {
        if time_id_set.insert(t.id.clone()) {
            time_ids.push(t.id.clone());
        }
    }

    // A Map: the last linked choice of an id wins.
    let mut linked_by_id: HashMap<&str, &Linked> = HashMap::new();
    for c in &input.linked {
        linked_by_id.insert(&c.id, c);
    }
    let mut all_linked_by_key: HashMap<&str, Vec<&Linked>> = HashMap::new();
    for c in &input.linked {
        if let Some(k) = &c.key {
            all_linked_by_key.entry(k).or_default().push(c);
        }
    }

    let mut rank_of: Ranks = HashMap::new();
    let mut by_linked: Ranks = HashMap::new();
    for p in &input.choices {
        let linked = p
            .linked_choice_id
            .as_deref()
            .and_then(|l| linked_by_id.get(l).copied());
        let key = p.key.as_deref().or(linked.and_then(|l| l.key.as_deref()));
        let kind = p.kind.as_deref();
        let time = p.time_id.as_deref();
        // A choice with no camper is kept under none, and no camper ever reads it.
        let Some(camper) = p.camper_id.as_deref() else {
            continue;
        };
        if let Some(key) = key {
            entry_for(&mut rank_of, camper, key).record(time, p.rank, kind);
        }
        // A choice naming a linked choice this run knows reaches exactly that one. Otherwise a
        // choice by key reaches every linked choice with that key.
        if let Some(l) = linked {
            entry_for(&mut by_linked, camper, &l.id).record(time, p.rank, kind);
        } else if let Some(k) = p.key.as_deref() {
            for c in all_linked_by_key.get(k).map_or(&[][..], Vec::as_slice) {
                entry_for(&mut by_linked, camper, &c.id).record(time, p.rank, kind);
            }
        }
    }
    let rank_at =
        |camper: &str, time: &str, key: Option<&str>| best_at(&rank_of, camper, time, key);
    let attends = |camper: &str, time: &str| match &input.attendance {
        None => true,
        Some(a) => a.get(camper).is_some_and(|ts| ts.iter().any(|t| t == time)),
    };

    // Seats taken before a time is solved: locks, then linked choices.
    let mut pre_placed: TakenSeats = JsMap::new();

    let mut locks: Vec<&Lock> = input.locks.iter().collect();
    locks.sort_by(|a, b| {
        compare_text(&a.time_id, &b.time_id)
            .then_with(|| compare_text(&a.camper_id, &b.camper_id))
            .then_with(|| compare_text(&a.activity_id, &b.activity_id))
    });
    for l in locks {
        pre_place(
            &mut pre_placed,
            &l.time_id,
            PrePlaced {
                camper_id: l.camper_id.clone(),
                activity_id: l.activity_id.clone(),
                taken: Taken::Lock,
            },
        );
    }

    place_linked_choices(
        input,
        &camper_ids,
        &time_ids,
        &time_id_set,
        &linked_by_id,
        &by_linked,
        &attends,
        &mut pre_placed,
    );

    for time_id in &time_ids {
        let mut here: Vec<&Offering> = input
            .offerings
            .iter()
            .filter(|o| &o.time_id == time_id)
            .collect();
        here.sort_by(|a, b| {
            compare_text(
                a.key.as_deref().unwrap_or(""),
                b.key.as_deref().unwrap_or(""),
            )
            .then_with(|| compare_text(&a.activity_id, &b.activity_id))
        });
        let empty = Vec::new();
        let pre_here = pre_placed.get(time_id.as_str()).unwrap_or(&empty);
        let pre_campers: HashSet<&str> = pre_here.iter().map(|e| e.camper_id.as_str()).collect();
        // "No camper" is answered from who attends, not who is left.
        let eligible: Vec<&String> = camper_ids.iter().filter(|c| attends(c, time_id)).collect();
        let who: Vec<&String> = eligible
            .iter()
            .copied()
            .filter(|c| !pre_campers.contains(c.as_str()))
            .collect();

        // Taken seats are returned as they are, even where the time has lost its offerings.
        for e in pre_here {
            let mut row = Map::new();
            row.insert("camperId".into(), Value::from(e.camper_id.clone()));
            row.insert("timeId".into(), Value::from(time_id.clone()));
            row.insert("activityId".into(), Value::from(e.activity_id.clone()));
            match &e.taken {
                Taken::Lock => {
                    let o = here.iter().find(|x| x.activity_id == e.activity_id);
                    let (key, rank) = match o {
                        Some(o) => (
                            o.key.clone().map_or(Value::Null, Value::from),
                            rank_at(&e.camper_id, time_id, o.key.as_deref()).map(|h| h.rank),
                        ),
                        None => (Value::Null, None),
                    };
                    row.insert("key".into(), key);
                    row.insert("rank".into(), rank_value(rank));
                    row.insert("flags".into(), Value::Array(Vec::new()));
                    row.insert("locked".into(), Value::Bool(true));
                }
                Taken::Linked {
                    linked_id,
                    key,
                    rank,
                    kind,
                } => {
                    row.insert("key".into(), key.clone());
                    row.insert("rank".into(), rank_value(*rank));
                    let f = match rank {
                        Some(r) if *r > 1.0 && has_ordering_evidence(kind.as_deref()) => {
                            vec![Value::from("NOT_TOP_CHOICE")]
                        }
                        _ => Vec::new(),
                    };
                    row.insert("flags".into(), Value::Array(f));
                    row.insert("linkedChoiceId".into(), Value::from(linked_id.clone()));
                }
            }
            seats.push(Seat {
                time_id: time_id.clone(),
                camper_id: e.camper_id.clone(),
                row,
            });
        }

        if here.is_empty() || eligible.is_empty() {
            continue;
        }

        let capacity: Vec<f64> = here.iter().map(|o| seat_limit(o).max(0.0)).collect();
        let pre_at: Vec<f64> = here
            .iter()
            .map(|o| {
                #[allow(clippy::cast_precision_loss)]
                let n = pre_here
                    .iter()
                    .filter(|e| e.activity_id == o.activity_id)
                    .count() as f64;
                n
            })
            .collect();
        let mut cancelled: HashSet<usize> = HashSet::new();
        let mut seat: JsMap<usize, String> = JsMap::new();

        let seated_at = |seat: &JsMap<usize, String>, j: usize| -> f64 {
            #[allow(clippy::cast_precision_loss)]
            let n = seat.values().filter(|x| **x == j).count() as f64;
            n
        };
        let remaining_capacity = |seat: &JsMap<usize, String>| -> Vec<f64> {
            (0..here.len())
                .map(|j| (at(&capacity, j) - at(&pre_at, j) - seated_at(seat, j)).max(0.0))
                .collect()
        };
        let solve_into = |seat: &mut JsMap<usize, String>,
                          cancelled: &HashSet<usize>,
                          rows: &[&String],
                          remaining: &[f64]| {
            let cost: Vec<Vec<Option<f64>>> = rows
                .iter()
                .map(|c| {
                    here.iter()
                        .enumerate()
                        .map(|(j, o)| {
                            if cancelled.contains(&j) {
                                None
                            } else {
                                Some(
                                    rank_at(c, time_id, o.key.as_deref())
                                        .map_or(UNRANKED_COST, |h| h.rank),
                                )
                            }
                        })
                        .collect()
                })
                .collect();
            let placed = min_cost_assign(&flat(&cost), &whole(remaining));
            for (c, j) in rows.iter().zip(placed) {
                if let Some(j) = j {
                    seat.set((*c).clone(), j);
                }
            }
        };

        let remaining = remaining_capacity(&seat);
        solve_into(&mut seat, &cancelled, &who, &remaining);

        // One offering dropped per round, the one furthest below its minimum first.
        loop {
            let mut cancellable: Vec<(usize, f64, f64, f64)> = Vec::new();
            for (j, o) in here.iter().enumerate() {
                if cancelled.contains(&j) || at(&pre_at, j) > 0.0 {
                    continue;
                }
                let Some(minimum) = o.minimum else {
                    continue;
                };
                let enrolled = at(&pre_at, j) + seated_at(&seat, j);
                if enrolled < minimum {
                    cancellable.push((j, enrolled, minimum, minimum - enrolled));
                }
            }
            cancellable.sort_by(|a, b| {
                number_order(b.3 - a.3).then_with(|| {
                    compare_text(
                        here.get(a.0).map_or("", |o| &o.activity_id),
                        here.get(b.0).map_or("", |o| &o.activity_id),
                    )
                })
            });
            let Some(&(worst, enrolled, minimum, _)) = cancellable.first() else {
                break;
            };
            cancelled.insert(worst);
            let mut d = Map::new();
            d.insert("timeId".into(), Value::from(time_id.clone()));
            d.insert(
                "activityId".into(),
                Value::from(
                    here.get(worst)
                        .map_or(String::new(), |o| o.activity_id.clone()),
                ),
            );
            d.insert("enrolled".into(), num(enrolled));
            d.insert("minimum".into(), num(minimum));
            dropped.push(Value::Object(d));

            let mut displaced: Vec<String> = seat
                .iter()
                .filter(|(_, j)| **j == worst)
                .map(|(c, _)| c.clone())
                .collect();
            displaced.sort_by(|a, b| compare_text(a, b));
            for c in &displaced {
                seat.delete(c.as_str());
            }
            let rows: Vec<&String> = displaced.iter().collect();
            let remaining = remaining_capacity(&seat);
            solve_into(&mut seat, &cancelled, &rows, &remaining);
        }

        // Why a camper sits in something they didn't ask for, read off the settled time.
        let not_requested_reason = |camper: &str| -> Option<&'static str> {
            let requested: Vec<usize> = (0..here.len())
                .filter(|j| {
                    here.get(*j)
                        .is_some_and(|o| rank_at(camper, time_id, o.key.as_deref()).is_some())
                })
                .collect();
            if requested.is_empty() {
                return Some("NO_CHOICE_OFFERED");
            }
            let remaining = remaining_capacity(&seat);
            let (mut did_not_run, mut full) = (0, 0);
            for j in &requested {
                if cancelled.contains(j) {
                    did_not_run += 1;
                } else if at(&remaining, *j) <= 0.0 {
                    full += 1;
                }
            }
            if did_not_run + full < requested.len() {
                None
            } else if full == 0 {
                Some("CHOICES_DID_NOT_RUN")
            } else if did_not_run == 0 {
                Some("CHOICES_FULL")
            } else {
                Some("CHOICES_FULL_OR_DID_NOT_RUN")
            }
        };

        for camper in &who {
            // Unplaced: the seats screen counts who couldn't be placed.
            let Some(o) = seat.get(camper.as_str()).and_then(|j| here.get(*j)) else {
                continue;
            };
            let held = rank_at(camper, time_id, o.key.as_deref());
            let rank = held.as_ref().map(|h| h.rank);
            let kind = held.as_ref().and_then(|h| h.kind.as_deref());
            let mut row = Map::new();
            row.insert("camperId".into(), Value::from((*camper).clone()));
            row.insert("timeId".into(), Value::from(time_id.clone()));
            row.insert("activityId".into(), Value::from(o.activity_id.clone()));
            if let Some(k) = &o.key_given {
                row.insert("key".into(), k.clone());
            }
            row.insert("rank".into(), rank_value(rank));
            row.insert("flags".into(), flags(rank, kind));
            if rank.is_none()
                && let Some(reason) = not_requested_reason(camper)
            {
                row.insert("notRequestedReason".into(), Value::from(reason));
            }
            seats.push(Seat {
                time_id: time_id.clone(),
                camper_id: (*camper).clone(),
                row,
            });
        }
    }

    seats.sort_by(|a, b| {
        compare_text(&a.time_id, &b.time_id).then_with(|| compare_text(&a.camper_id, &b.camper_id))
    });
    (seats, dropped)
}

fn flat(cost: &[Vec<Option<f64>>]) -> Vec<f64> {
    let all = cost.iter().flatten();
    all.map(|c| c.unwrap_or(crate::min_cost::FORBIDDEN))
        .collect()
}

fn whole(room: &[f64]) -> Vec<u32> {
    room.iter().map(|r| r.ceil() as u32).collect()
}

fn at(v: &[f64], i: usize) -> f64 {
    v.get(i).copied().unwrap_or(0.0)
}

/// A JavaScript comparator's number as an order: its sign, NaN and 0 as equal.
fn number_order(d: f64) -> std::cmp::Ordering {
    if d < 0.0 {
        std::cmp::Ordering::Less
    } else if d > 0.0 {
        std::cmp::Ordering::Greater
    } else {
        std::cmp::Ordering::Equal
    }
}

/// Linked choices, placed before any time is solved, as one matching of campers to linked
/// choices. A set's seats are the fewest left (after locks) at any of its periods; each
/// placement becomes one taken seat per period.
#[allow(clippy::too_many_arguments)]
fn place_linked_choices(
    input: &Input,
    camper_ids: &[String],
    time_ids: &[String],
    time_id_set: &HashSet<String>,
    linked_by_id: &HashMap<&str, &Linked>,
    by_linked: &Ranks,
    attends: &dyn Fn(&str, &str) -> bool,
    pre_placed: &mut TakenSeats,
) {
    let plan = linked_set_plan(input, time_ids);
    if plan.sets.is_empty() {
        return;
    }
    let columns: Vec<&(String, Vec<&LinkedTime>)> = plan
        .sets
        .iter()
        .filter(|(id, members)| !plan.aside.contains(id) && !members.is_empty())
        .collect();
    if columns.is_empty() {
        return;
    }
    let times_of = |members: &[&LinkedTime]| -> Vec<String> {
        let mut out: Vec<String> = Vec::new();
        for m in members {
            if !out.contains(&m.time_id) {
                out.push(m.time_id.clone());
            }
        }
        out
    };
    let linked_rank =
        |camper: &str, id: &str, times: &[String]| linked_best(by_linked, camper, id, times);

    // A camper who can't take the set as a set: they miss one of its times, or already hold a
    // locked seat at one (the lock stands). They are placed one period at a time.
    let holds_seat_at = |camper: &str, time: &str| {
        pre_placed
            .get(time)
            .is_some_and(|list| list.iter().any(|e| e.camper_id == camper))
    };
    let mut excluded: HashMap<&str, HashSet<&str>> = HashMap::new();
    for (id, members) in &columns {
        let ts = times_of(members);
        let wanted: Vec<&String> = camper_ids
            .iter()
            .filter(|c| linked_rank(c, id, &ts).is_some())
            .collect();
        let absent: Vec<&String> = wanted
            .iter()
            .copied()
            .filter(|c| !ts.iter().all(|t| attends(c, t)))
            .collect();
        let held: Vec<&String> = wanted
            .iter()
            .copied()
            .filter(|c| !absent.contains(c) && ts.iter().any(|t| holds_seat_at(c, t)))
            .collect();
        let set = excluded.entry(id.as_str()).or_default();
        for c in absent.into_iter().chain(held) {
            set.insert(c.as_str());
        }
    }
    let wants = |camper: &str, id: &str, members: &[&LinkedTime]| -> Option<f64> {
        if excluded.get(id).is_some_and(|s| s.contains(camper)) {
            return None;
        }
        linked_rank(camper, id, &times_of(members)).map(|h| h.rank)
    };
    let rows: Vec<&String> = camper_ids
        .iter()
        .filter(|c| columns.iter().any(|(id, m)| wants(c, id, m).is_some()))
        .collect();
    if rows.is_empty() {
        return;
    }
    // An unranked linked choice is forbidden, not costed.
    let cost: Vec<Vec<Option<f64>>> = rows
        .iter()
        .map(|c| columns.iter().map(|(id, m)| wants(c, id, m)).collect())
        .collect();

    // Seats left after locks, never the offering's full count.
    let slot = |time: &str, activity: &str| format!("{time}\u{0}{activity}");
    let mut seats_left: HashMap<String, f64> = HashMap::new();
    for o in &input.offerings {
        if time_id_set.contains(&o.time_id) {
            seats_left.insert(slot(&o.time_id, &o.activity_id), seat_limit(o).max(0.0));
        }
    }
    for (time, entries) in pre_placed.iter() {
        for e in entries {
            if let Some(left) = seats_left.get_mut(&slot(time, &e.activity_id)) {
                *left = (*left - 1.0).max(0.0);
            }
        }
    }
    let capacity: Vec<f64> = columns
        .iter()
        .map(|(_, members)| {
            members
                .iter()
                .map(|m| {
                    seats_left
                        .get(&slot(&m.time_id, &m.activity_id))
                        .copied()
                        .unwrap_or(0.0)
                })
                .fold(f64::INFINITY, f64::min)
        })
        .collect();

    let placed = min_cost_assign(&flat(&cost), &whole(&capacity));
    for (camper, j) in rows.iter().zip(placed) {
        let Some((id, members)) = j.and_then(|j| columns.get(j)).copied() else {
            continue;
        };
        let held = linked_rank(camper, id, &times_of(members));
        let key = linked_by_id
            .get(id.as_str())
            .and_then(|l| l.key.clone())
            .unwrap_or_else(|| id.clone());
        for m in members {
            pre_place(
                pre_placed,
                &m.time_id,
                PrePlaced {
                    camper_id: (*camper).clone(),
                    activity_id: m.activity_id.clone(),
                    taken: Taken::Linked {
                        linked_id: id.clone(),
                        key: Value::from(key.clone()),
                        rank: held.as_ref().map(|h| h.rank),
                        kind: held.as_ref().and_then(|h| h.kind.clone()),
                    },
                },
            );
        }
    }
}

/// Which linked choices are placed as sets, and over which periods (`linkedSetPlan`): sets in id
/// order with the periods this run can give each, and the ids set aside for another set holding
/// the same offering's seats in a period (the first by name, then id, keeps them).
struct Plan<'a> {
    sets: Vec<(String, Vec<&'a LinkedTime>)>,
    aside: HashSet<String>,
}

fn linked_set_plan<'a>(input: &'a Input, time_ids: &[String]) -> Plan<'a> {
    let in_run: HashSet<&str> = time_ids.iter().map(String::as_str).collect();
    let offered: HashSet<String> = input
        .offerings
        .iter()
        .map(|o| {
            format!(
                "{}\u{0}{}",
                o.time_id,
                o.offering_id.as_deref().unwrap_or(&o.activity_id)
            )
        })
        .collect();
    // A Map: the last linked choice of an id gives its name.
    let mut name_by_id: HashMap<&str, &str> = HashMap::new();
    for c in &input.linked {
        name_by_id.insert(&c.id, &c.name);
    }
    let mut by_id: HashMap<&str, Vec<&LinkedTime>> = HashMap::new();
    for m in &input.linked_times {
        if name_by_id.contains_key(m.linked_choice_id.as_str()) {
            by_id.entry(&m.linked_choice_id).or_default().push(m);
        }
    }
    let mut ids: Vec<&str> = by_id.keys().copied().collect();
    ids.sort_by(|a, b| compare_text(a, b));
    let mut sets: Vec<(String, Vec<&LinkedTime>)> = Vec::new();
    for id in ids {
        let mut all: Vec<&LinkedTime> = by_id.get(id).cloned().unwrap_or_default();
        all.sort_by(|a, b| {
            compare_text(&a.time_id, &b.time_id)
                .then_with(|| compare_text(&a.activity_id, &b.activity_id))
        });
        let distinct: HashSet<&str> = all.iter().map(|m| m.time_id.as_str()).collect();
        if distinct.len() < 2 {
            continue;
        }
        let members = all
            .into_iter()
            .filter(|m| {
                in_run.contains(m.time_id.as_str())
                    && offered.contains(&format!(
                        "{}\u{0}{}",
                        m.time_id,
                        m.offering_id.as_deref().unwrap_or(&m.activity_id)
                    ))
            })
            .collect();
        sets.push((id.to_owned(), members));
    }
    let mut order: Vec<&(String, Vec<&LinkedTime>)> = sets.iter().collect();
    let name = |id: &str| name_by_id.get(id).copied().unwrap_or("");
    order.sort_by(|a, b| {
        compare_text(name(&a.0), name(&b.0)).then_with(|| compare_text(&a.0, &b.0))
    });
    let mut holder: HashSet<String> = HashSet::new();
    let mut aside = HashSet::new();
    for (id, members) in order {
        let key = |m: &LinkedTime| format!("{}\u{0}{}", m.time_id, m.activity_id);
        if members.iter().any(|m| holder.contains(&key(m))) {
            aside.insert(id.clone());
            continue;
        }
        for m in members {
            holder.insert(key(m));
        }
    }
    Plan { sets, aside }
}

#[cfg(test)]
mod tests {
    use crate::answer;

    fn ask(input: &str) -> String {
        answer(&format!(r#"{{"call":"assignSeats","input":{input}}}"#))
    }

    fn refused(says: &str, field: &str) -> String {
        format!(
            r#"{{"failure":{{"kind":"refused","problem":{{"field":"{field}","says":"{says}"}}}}}}"#
        )
    }

    /// GEN-1.13, held for seats too: every id arrives as text, or the request is refused.
    #[test]
    fn every_id_arrives_as_text() {
        assert_eq!(ask(r#"{"campers":[{"id":1}]}"#), refused("idNotText", "id"));
        assert_eq!(
            ask(r#"{"choices":[{"camperId":"c1","timeId":2}]}"#),
            refused("idNotText", "timeId")
        );
        assert_eq!(
            ask(r#"{"attendance":{"c1":[3]}}"#),
            refused("idNotText", "attendance")
        );
        assert_eq!(
            ask(r#"{"locks":[{"camperId":"c1","timeId":"t1"}]}"#),
            refused("requestMissing", "activityId")
        );
        assert_eq!(
            ask(r#"{"offerings":[{"timeId":"t1","activityId":"a1","seats":"5"}]}"#),
            refused("requestMissing", "seats")
        );
    }

    #[test]
    fn nothing_given_seats_nobody() {
        assert_eq!(
            ask("{}"),
            r#"{"answer":{"dropped":[],"ok":true,"seats":[]}}"#
        );
        assert_eq!(
            answer(r#"{"call":"assignSeats"}"#),
            r#"{"answer":{"dropped":[],"ok":true,"seats":[]}}"#
        );
    }

    /// ELECT-5.4, and ADR 0016 (`docs/adr/0016-elective-seat-engine.md`, "costs more than any rank
    /// and less than no seat"): an unranked seat costs more than any rank, so the camper who asked
    /// takes the last seat, and the other is left for the seats screen to say.
    #[test]
    fn the_camper_who_asked_takes_the_last_seat() {
        let got = ask(
            r#"{"campers":[{"id":"c1"},{"id":"c2"}],"times":[{"id":"t1"}],
               "offerings":[{"timeId":"t1","activityId":"a1","key":"a1","seats":1}],
               "choices":[{"camperId":"c2","key":"a1","rank":3,"rankKind":"cell-choice"}]}"#,
        );
        assert_eq!(
            got,
            r#"{"answer":{"dropped":[],"ok":true,"seats":[{"activityId":"a1","camperId":"c2","flags":["NOT_TOP_CHOICE"],"key":"a1","rank":3,"timeId":"t1"}]}}"#
        );
    }
}
