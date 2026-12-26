//! Convention point 5: the typed seat rules against the old ones ([`super::reference`]), answer
//! for answer. Every recorded seat-rule case as it is, then seeded random requests for each of the
//! eight calls: ids drawn from a small pool so they collide (and differ only by capitals), bad and
//! odd days and clocks, nulls, duplicates, and in about half of them one or two fields broken
//! (a wrong kind, null, or left out) anywhere in the request. Both answer each; the answers (or
//! refusals) must be equal, byte for byte. The test fails unless the random requests reach every
//! rule and every refusal. Then invariants that don't lean on the old code.
//!
//! `DIFF_SEEDS` sets how many random requests per call (2,000 by default), `DIFF_FROM` the first
//! seed.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_precision_loss
)]

use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

use serde_json::{Map, Value, json};

use crate::failure::Failure;
use crate::random::Mulberry32;

use super::reference::{reads, rules};

pub(super) const CALLS: [&str; 8] = [
    "seatLimit",
    "electiveTimes",
    "seatCounts",
    "seatChange",
    "othersAt",
    "placeClashes",
    "clearEarlier",
    "linkedChoiceEdit",
];

fn written(r: Result<Value, Failure>) -> String {
    match r {
        Ok(v) => json!({ "answer": v }).to_string(),
        Err(f) => json!({ "failure": f.to_json() }).to_string(),
    }
}

pub(super) fn old(call: &str, v: &Value) -> String {
    written(match call {
        "seatLimit" => rules::seat_limit(v),
        "electiveTimes" => rules::elective_times(v),
        "seatCounts" => rules::seat_counts(v),
        "seatChange" => reads::seat_change(v),
        "othersAt" => reads::others_at(v),
        "placeClashes" => reads::place_clashes(v),
        "clearEarlier" => reads::clear_earlier(v),
        _ => reads::linked_choice_edit(v),
    })
}

pub(super) fn new(call: &str, v: &Value) -> String {
    written(match call {
        "seatLimit" => super::seat_limit(v),
        "electiveTimes" => super::elective_times(v),
        "seatCounts" => super::seat_counts(v),
        "seatChange" => super::seat_change(v),
        "othersAt" => super::others_at(v),
        "placeClashes" => super::place_clashes(v),
        "clearEarlier" => super::clear_earlier(v),
        _ => super::linked_choice_edit(v),
    })
}

/// Every recorded seat-rule case of the eight calls: (id, call, request).
pub(super) fn recorded() -> Vec<(String, String, Value)> {
    let path =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../rulebook/cases/seatRules/cases.json");
    let doc: Value = serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap();
    doc["cases"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|c| {
            let call = c["ask"]["call"].as_str()?;
            CALLS.contains(&call).then(|| {
                (
                    c["id"].as_str().unwrap_or("").to_owned(),
                    call.to_owned(),
                    c["ask"].clone(),
                )
            })
        })
        .collect()
}

// ---- drawing ----

pub(super) struct Draw(Mulberry32);

impl Draw {
    fn below(&mut self, n: usize) -> usize {
        ((self.0.next_draw() * n as f64) as usize).min(n.saturating_sub(1))
    }
    fn chance(&mut self, p: f64) -> bool {
        self.0.next_draw() < p
    }
    fn of<T: Clone>(&mut self, xs: &[T]) -> T {
        xs[self.below(xs.len())].clone()
    }
    fn count(&mut self, most: usize) -> usize {
        self.below(most + 1)
    }
    /// An id from a small pool: ids collide, and "A" differs from "a" only by capitals.
    fn id(&mut self) -> Value {
        json!(self.of(&["a", "b", "c", "A", "d1", "null"]))
    }
    fn opt_id(&mut self) -> Value {
        if self.chance(0.12) {
            Value::Null
        } else {
            self.id()
        }
    }
    fn day(&mut self) -> Value {
        if self.chance(0.03) {
            json!(self.of(&["2027-7-6", "2027/07/06", "", "x"]))
        } else {
            json!(self.of(&["2027-07-06", "2027-07-07", "2027-07-08"]))
        }
    }
    fn block(&mut self) -> Value {
        if self.chance(0.1) {
            Value::Null
        } else {
            json!(self.of(&["b1", "b2", "B1", "b3", "null"]))
        }
    }
    fn clock(&mut self) -> Value {
        if self.chance(0.08) {
            return json!(self.of(&["9:3", "x", "123:00", "9:30\n", "9:30 AM", "", "09:00:00"]));
        }
        if self.chance(0.04) {
            return Value::Null;
        }
        let m = 8 * 60 + 15 * self.below(16);
        json!(format!("{}:{:02}", m / 60, m % 60))
    }
    fn flag(&mut self) -> Value {
        if self.chance(0.08) {
            Value::Null
        } else {
            json!(self.chance(0.5))
        }
    }
    fn small(&mut self) -> Value {
        if self.chance(0.06) {
            Value::Null
        } else {
            json!(self.below(5))
        }
    }
    fn rows(&mut self, most: usize, f: &mut dyn FnMut(&mut Self) -> Value) -> Value {
        let n = self.count(most);
        Value::Array((0..n).map(|_| f(self)).collect())
    }
}

/// Leave a field out now and then.
fn obj(d: &mut Draw, pairs: Vec<(&str, Value)>) -> Value {
    let mut m = Map::new();
    for (k, v) in pairs {
        if !d.chance(0.03) {
            m.insert(k.to_owned(), v);
        }
    }
    Value::Object(m)
}

fn seat_limit(d: &mut Draw) -> Value {
    let seats = match d.below(6) {
        0 => Value::Null,
        1 => json!(0),
        2 => json!(-3),
        3 => json!(d.of(&[100_000, -100_000, 99_999])),
        _ => json!(d.below(15)),
    };
    let locked = match d.below(8) {
        0 => json!(3_000_000_000_i64),
        1 => json!(-2),
        _ => json!(d.below(12)),
    };
    let no_limit = d.flag();
    let offering = obj(d, vec![("seats", seats), ("noLimit", no_limit)]);
    json!({ "offering": offering, "locked": locked })
}

fn groups(d: &mut Draw) -> Value {
    d.rows(6, &mut |d| {
        let pairs = vec![
            ("id", d.id()),
            ("division", d.opt_id()),
            ("noDivision", d.flag()),
            ("divisionOrder", d.small()),
        ];
        obj(d, pairs)
    })
}

fn elective_times(d: &mut Draw) -> Value {
    let groups = groups(d);
    let days = d.rows(3, &mut |d| {
        let grid = if d.chance(0.1) {
            Value::Null
        } else {
            let blocks = d.count(4);
            let rows = d.count(5);
            let pairs =
                vec![
                    (
                        "blocks",
                        Value::Array(
                            (0..blocks)
                                .map(|_| {
                                    let p = vec![
                                        ("id", d.block()),
                                        ("name", json!(d.of(&["P1", "P2", "Swim"]))),
                                        ("startTime", d.clock()),
                                    ];
                                    obj(d, p)
                                })
                                .collect(),
                        ),
                    ),
                    (
                        "groups",
                        Value::Array((0..rows).map(|_| d.opt_id()).collect()),
                    ),
                    (
                        "items",
                        d.rows(3, &mut |d| {
                            let p = vec![
                                ("kind", json!(d.of(&["E", "e", "A", "X"]))),
                                ("id", d.opt_id()),
                            ];
                            obj(d, p)
                        }),
                    ),
                    (
                        "rows",
                        Value::Array(
                            (0..rows)
                                .map(|_| {
                                    let n = d.count(blocks + 1);
                                    Value::Array(
                                        (0..n)
                                            .map(|_| {
                                                json!(d.of(&[
                                                    "1", "2", "3", "^", "", " ", "01", "0", "x"
                                                ]))
                                            })
                                            .collect(),
                                    )
                                })
                                .collect(),
                        ),
                    ),
                ];
            obj(d, pairs)
        };
        let pairs = vec![("day", d.day()), ("grid", grid)];
        obj(d, pairs)
    });
    let offerings = d.rows(4, &mut |d| {
        let p = vec![
            ("id", d.id()),
            ("activity", d.opt_id()),
            ("proposed", d.flag()),
        ];
        obj(d, p)
    });
    let eligibility = d.rows(4, &mut |d| {
        let p = vec![
            ("activity", d.opt_id()),
            ("division", d.opt_id()),
            ("group", d.opt_id()),
        ];
        obj(d, p)
    });
    // Activities closed that week (ELECT-4.13), the same ones the offerings and rows name.
    let closed = d.rows(2, &mut |d| d.opt_id());
    json!({ "electiveSet": d.id(), "groups": groups, "days": days, "offerings": offerings,
            "eligibility": eligibility, "closed": closed })
}

fn seat_counts(d: &mut Draw) -> Value {
    // The times as electiveTimes answers them, when it does, else drawn whole.
    let made = super::elective_times(&elective_times(d))
        .ok()
        .and_then(|a| a["times"].as_array().cloned())
        .unwrap_or_default();
    let mut times: Vec<Value> = made;
    for _ in 0..d.count(3) {
        let pairs = vec![
            ("key", json!(d.of(&["k1", "k2", "2027-07-06|b1|a"]))),
            ("day", d.day()),
            ("blockId", d.block()),
            ("groupIds", d.rows(3, &mut Draw::opt_id)),
            ("offeringIds", d.rows(3, &mut Draw::opt_id)),
        ];
        times.push(obj(d, pairs));
    }
    if times.len() > 1 && d.chance(0.2) {
        let t = times[0].clone();
        times.push(t);
    }
    let keys: Vec<Value> = times.iter().map(|t| t["key"].clone()).collect();
    let time_ref = |d: &mut Draw| {
        if keys.is_empty() || d.chance(0.05) {
            json!("nowhere")
        } else {
            d.of(&keys)
        }
    };
    let seated = d.rows(8, &mut |d| {
        let (day, block, group) = match times.get(d.below(times.len().max(1))) {
            Some(t) if d.chance(0.8) => (
                t["day"].clone(),
                t["blockId"].clone(),
                t["groupIds"]
                    .as_array()
                    .and_then(|g| g.first().cloned())
                    .unwrap_or(Value::Null),
            ),
            _ => (d.day(), d.block(), d.opt_id()),
        };
        let p = vec![
            ("day", day),
            ("blockId", block),
            ("group", if d.chance(0.15) { Value::Null } else { group }),
            ("offering", d.opt_id()),
        ];
        obj(d, p)
    });
    let added = d.rows(4, &mut |d| {
        let p = vec![("time", time_ref(d)), ("offering", d.opt_id())];
        obj(d, p)
    });
    let at = d.rows(4, &mut |d| {
        let p = vec![("time", time_ref(d)), ("offering", d.opt_id())];
        obj(d, p)
    });
    json!({ "times": times, "seated": seated, "added": added, "at": at })
}

fn seat(d: &mut Draw) -> Value {
    let p = vec![
        ("camper", d.opt_id()),
        ("day", d.day()),
        ("timeBlock", d.block()),
        ("specialBlock", d.block()),
        ("offering", d.opt_id()),
        ("locked", d.flag()),
    ];
    obj(d, p)
}

fn seat_change(d: &mut Draw) -> Value {
    let there = d.rows(6, &mut seat);
    let sent = if d.chance(0.5) {
        // Mostly the same seats sent back, some changed.
        let mut s: Vec<Value> = there.as_array().unwrap().clone();
        for v in &mut s {
            if d.chance(0.3) {
                v["offering"] = d.opt_id();
            }
        }
        for _ in 0..d.count(2) {
            s.push(seat(d));
        }
        Value::Array(s)
    } else {
        d.rows(6, &mut seat)
    };
    json!({ "there": there, "sent": sent })
}

fn others_at(d: &mut Draw) -> Value {
    let block = if d.chance(0.05) {
        Value::Null
    } else {
        let p = vec![("start", d.clock()), ("end", d.clock())];
        obj(d, p)
    };
    let here = d.rows(4, &mut |d| {
        let p = vec![("place", d.opt_id()), ("groups", json!(d.below(4)))];
        obj(d, p)
    });
    let entries = d.rows(6, &mut |d| {
        let p = vec![
            ("place", d.opt_id()),
            ("groups", d.small()),
            (
                "names",
                d.rows(2, &mut |d| {
                    json!(d.of(&["Day camp", "Teens", "day camp", "Zoo"]))
                }),
            ),
            ("start", d.clock()),
            ("end", d.clock()),
        ];
        obj(d, p)
    });
    json!({ "block": block, "here": here, "entries": entries })
}

fn place_clashes(d: &mut Draw) -> Value {
    let periods = d.rows(4, &mut |d| {
        let p = vec![("day", d.day()), ("block", d.block())];
        obj(d, p)
    });
    let at: Vec<Value> = periods.as_array().unwrap().clone();
    let groups = d.rows(14, &mut |d| {
        // Mostly at one of the periods, so places fill.
        let (day, block) = match at.get(d.below(at.len().max(1))) {
            Some(p) if d.chance(0.8) => (p["day"].clone(), p["block"].clone()),
            _ => (d.day(), d.block()),
        };
        let p = vec![("day", day), ("block", block), ("place", d.opt_id())];
        obj(d, p)
    });
    let places = d.rows(4, &mut |d| {
        let fit = match d.below(6) {
            0 => Value::Null,
            1 => json!(0.5),
            2 => json!(2.7),
            _ => json!(d.below(3)),
        };
        // Names hold no "|": a name and id that write the same key tie, and the old code broke
        // that tie by hash order (see the PR's old bugs).
        let p = vec![
            ("id", d.id()),
            ("name", json!(d.of(&["Pool", "Field", "pool"]))),
            ("fit", fit),
        ];
        obj(d, p)
    });
    json!({ "periods": periods, "groups": groups, "places": places })
}

fn clear_earlier(d: &mut Draw) -> Value {
    let schedules = d.rows(4, &mut |d| {
        let p = vec![
            ("week", d.opt_id()),
            ("program", d.opt_id()),
            ("hasDraft", d.flag()),
            ("hasPublished", d.flag()),
        ];
        obj(d, p)
    });
    let programs = d.rows(3, &mut |d| {
        let p = vec![
            ("id", d.opt_id()),
            ("name", json!(d.of(&["Day camp", "Teens"]))),
        ];
        obj(d, p)
    });
    let runs = d.rows(6, &mut |d| {
        let p = vec![
            ("name", json!(d.of(&["Run 1", "Run 2", "Run 3"]))),
            ("week", d.opt_id()),
            ("program", d.opt_id()),
            ("stillWorkedOn", d.flag()),
            ("earlier", d.flag()),
        ];
        obj(d, p)
    });
    json!({ "schedules": schedules, "programs": programs, "runs": runs })
}

fn period(d: &mut Draw) -> Value {
    let p = vec![
        ("weekday", json!(d.of(&["Monday", "Tuesday", "monday"]))),
        ("block", d.block()),
    ];
    obj(d, p)
}

fn linked_choice_edit(d: &mut Draw) -> Value {
    let name = match d.below(10) {
        0 => json!("a".repeat(81)),
        1 => json!(format!(" {} ", "é".repeat(80))),
        2 => Value::Null,
        _ => json!("Swim or art"),
    };
    let applies = |d: &mut Draw| {
        if d.chance(0.3) {
            Value::Null
        } else {
            json!(d.of(&["All", "all", "Some", "Divisions"]))
        }
    };
    let choice = if d.chance(0.35) {
        Value::Null
    } else {
        let p = vec![
            ("appliesTo", applies(d)),
            ("periods", d.rows(2, &mut period)),
            ("divisions", d.rows(2, &mut Draw::opt_id)),
        ];
        obj(d, p)
    };
    let cells = d.rows(4, &mut |d| {
        let mut c = period(d);
        if let Value::Object(m) = &mut c {
            m.insert("divisions".into(), d.rows(2, &mut Draw::opt_id));
        }
        c
    });
    let placed = {
        let p = vec![("cells", cells), ("complete", d.flag())];
        obj(d, p)
    };
    let divisions = d.rows(4, &mut |d| {
        let p = vec![
            ("id", d.id()),
            ("season", json!(d.of(&["s1", "s1", "s2"]))),
            ("noDivision", d.flag()),
        ];
        obj(d, p)
    });
    let set = json!({ "season": d.of(&["s1", "s1", "s2"]) });
    let p = vec![
        ("name", name),
        ("appliesTo", applies(d)),
        ("choice", choice),
        ("periodsOn", d.rows(2, &mut period)),
        ("seenPeriods", d.rows(2, &mut period)),
        ("divisionsOn", d.rows(2, &mut Draw::opt_id)),
        ("divisionsOff", d.rows(1, &mut Draw::opt_id)),
        ("placed", placed),
        ("set", set),
        ("divisions", divisions),
    ];
    obj(d, p)
}

fn generate(call: &str, d: &mut Draw) -> Value {
    match call {
        "seatLimit" => seat_limit(d),
        "electiveTimes" => elective_times(d),
        "seatCounts" => seat_counts(d),
        "seatChange" => seat_change(d),
        "othersAt" => others_at(d),
        "placeClashes" => place_clashes(d),
        "clearEarlier" => clear_earlier(d),
        _ => linked_choice_edit(d),
    }
}

/// Every place in a request (as a JSON pointer).
fn pointers(v: &Value, at: String, out: &mut Vec<String>) {
    match v {
        Value::Object(m) => {
            for (k, x) in m {
                let p = format!("{at}/{k}");
                out.push(p.clone());
                pointers(x, p, out);
            }
        }
        Value::Array(a) => {
            for (i, x) in a.iter().enumerate() {
                let p = format!("{at}/{i}");
                out.push(p.clone());
                pointers(x, p, out);
            }
        }
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => {}
    }
}

/// One field broken: a wrong kind, null, or (in an object) left out.
pub(super) fn break_one(d: &mut Draw, v: &mut Value) {
    let mut all = Vec::new();
    pointers(v, String::new(), &mut all);
    if all.is_empty() {
        return;
    }
    let at = d.of(&all);
    let (parent, key) = at.rsplit_once('/').unwrap();
    let replacement = d.of(&[
        Value::Null,
        json!(7),
        json!(2.5),
        json!("x"),
        json!(true),
        json!([]),
        json!({}),
        json!(["x"]),
    ]);
    let Some(p) = v.pointer_mut(parent) else {
        return;
    };
    match p {
        Value::Object(m) if d.chance(0.3) => {
            m.remove(key);
        }
        Value::Object(m) => {
            m.insert(key.to_owned(), replacement);
        }
        Value::Array(a) => {
            if let Ok(i) = key.parse::<usize>() {
                a[i] = replacement;
            }
        }
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => {}
    }
}

/// The request for a seed: drawn for its call, and in about half, one or two fields broken.
pub(super) fn request(call: &str, seed: u32) -> Value {
    let mut d = Draw(Mulberry32::new(seed ^ crate::random::hash(call)));
    let mut v = generate(call, &mut d);
    let breaks = match d.below(10) {
        0..=4 => 0,
        5..=8 => 1,
        _ => 2,
    };
    for _ in 0..breaks {
        break_one(&mut d, &mut v);
    }
    v
}

// ---- what a request reached ----

/// The rule or refusal an answer shows.
fn reached(call: &str, written: &str) -> Vec<String> {
    let v: Value = serde_json::from_str(written).unwrap();
    let mut out = Vec::new();
    let mut say = |s: &str| out.push(format!("{call}: {s}"));
    if let Some(p) = v.pointer("/failure/problem") {
        let says = p["says"].as_str().unwrap();
        say(&format!("refused {}", p["field"].as_str().unwrap_or(says)));
        return out;
    }
    let a = &v["answer"];
    match call {
        "seatLimit" => {
            if a["limit"].is_null() {
                say("no limit");
            } else if a["free"] == json!(0) {
                say("no free seats");
            } else {
                say("free seats");
            }
        }
        "electiveTimes" => {
            for t in a["times"].as_array().unwrap() {
                say("a time");
                if t["divisionId"].is_null() {
                    say("a time of no division");
                }
                if t["offeringIds"].as_array().unwrap().is_empty() {
                    say("a time offering nothing");
                } else {
                    say("a time offering something");
                }
                if t["groupIds"].as_array().unwrap().len() > 1 {
                    say("a time of two bunks");
                }
            }
        }
        "seatCounts" => {
            if !a["counted"].as_array().unwrap().is_empty() {
                say("counted");
            }
            for n in a["at"].as_array().unwrap() {
                say(if *n == json!(0) {
                    "asked none"
                } else {
                    "asked some"
                });
            }
        }
        "seatChange" => {
            for k in ["placed", "moved", "takenOut", "same", "locked"] {
                if a[k] != json!(0) {
                    say(k);
                }
            }
        }
        "othersAt" => {
            for p in a["places"].as_array().unwrap() {
                if !p["inUseBy"].as_array().unwrap().is_empty() {
                    say("in use by others");
                }
            }
        }
        "placeClashes" => {
            if a["over"].as_array().unwrap().len() > 1 {
                say("two over");
            } else if !a["over"].as_array().unwrap().is_empty() {
                say("over");
            }
        }
        "clearEarlier" => {
            for e in a["earlier"].as_array().unwrap() {
                say(if e["program"].is_null() {
                    "no program named"
                } else {
                    "program named"
                });
                say(if e["build"] == json!(true) {
                    "build first"
                } else {
                    "built"
                });
                if e["unpublish"] == json!(true) {
                    say("unpublish first");
                }
            }
        }
        _ => say("ok"),
    }
    out
}

/// What the random requests must reach.
fn required() -> Vec<String> {
    let mut r: Vec<String> = Vec::new();
    let mut add = |call: &str, xs: &[&str]| {
        r.extend(xs.iter().map(|x| format!("{call}: {x}")));
    };
    add(
        "seatLimit",
        &[
            "no limit",
            "no free seats",
            "free seats",
            "refused offering",
            "refused locked",
        ],
    );
    add(
        "electiveTimes",
        &[
            "a time",
            "a time of no division",
            "a time offering nothing",
            "a time offering something",
            "a time of two bunks",
            "refused electiveSet",
            "refused groups",
            "refused days",
            "refused eligibility",
            "refused offerings",
        ],
    );
    add(
        "seatCounts",
        &[
            "counted",
            "asked none",
            "asked some",
            "refused times",
            "refused seated",
            "refused added",
            "refused at",
        ],
    );
    add(
        "seatChange",
        &[
            "placed",
            "moved",
            "takenOut",
            "same",
            "locked",
            "refused there",
            "refused sent",
        ],
    );
    add(
        "othersAt",
        &[
            "in use by others",
            "refused block",
            "refused here",
            "refused entries",
        ],
    );
    add(
        "placeClashes",
        &[
            "over",
            "two over",
            "refused groups",
            "refused places",
            "refused periods",
        ],
    );
    add(
        "clearEarlier",
        &[
            "no program named",
            "program named",
            "build first",
            "built",
            "unpublish first",
            "refused schedules",
            "refused programs",
            "refused runs",
        ],
    );
    add(
        "linkedChoiceEdit",
        &[
            "ok",
            "refused nameTooLong",
            "refused divisionsWhileAll",
            "refused periodNotThere",
            "refused divisionNotThere",
            "refused name",
            "refused appliesTo",
            "refused choice",
            "refused divisionsOn",
            "refused divisionsOff",
            "refused placed",
            "refused seenPeriods",
            "refused periodsOn",
            "refused set",
            "refused divisions",
        ],
    );
    r
}

fn env_num(name: &str, default: u32) -> u32 {
    std::env::var(name)
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(default)
}

#[test]
fn recorded_cases_answer_as_before() {
    let cases = recorded();
    assert!(cases.len() > 90, "{} cases", cases.len());
    for (id, call, ask) in cases {
        assert_eq!(new(&call, &ask), old(&call, &ask), "{id}");
    }
}

#[test]
fn random_requests_answer_as_before_and_reach_every_rule() {
    let seeds = env_num("DIFF_SEEDS", 2000);
    let from = env_num("DIFF_FROM", 1);
    let mut seen: BTreeSet<String> = BTreeSet::new();
    for call in CALLS {
        for seed in from..from + seeds {
            let v = request(call, seed);
            let (a, b) = (new(call, &v), old(call, &v));
            assert_eq!(a, b, "{call} seed {seed}: {v}");
            seen.extend(reached(call, &a));
        }
    }
    let missed: Vec<String> = required()
        .into_iter()
        .filter(|r| !seen.contains(r))
        .collect();
    assert!(missed.is_empty(), "never reached: {missed:?}");
}

// ---- invariants that don't lean on the old code ----

fn answer(call: &str, v: &Value) -> Option<Value> {
    let w: Value = serde_json::from_str(&new(call, v)).unwrap();
    w.get("answer").cloned()
}

#[test]
fn the_same_request_gives_the_same_answer() {
    for call in CALLS {
        for seed in 1..300 {
            let v = request(call, seed);
            assert_eq!(new(call, &v), new(call, &v.clone()), "{call} {seed}");
        }
    }
}

#[test]
fn seat_change_counts_add_up() {
    for seed in 1..2000 {
        let v = request("seatChange", seed);
        let Some(a) = answer("seatChange", &v) else {
            continue;
        };
        let n = |k: &str| a[k].as_u64().unwrap();
        let sent = v["sent"].as_array().unwrap().len() as u64;
        let there = v["there"].as_array().unwrap().len() as u64;
        assert!(n("placed") + n("same") + n("moved") <= sent, "{seed}");
        assert!(
            n("takenOut") + n("same") + n("moved") + n("locked") <= there,
            "{seed}"
        );
    }
}

#[test]
fn seat_counts_count_only_seats_given() {
    for seed in 1..2000 {
        let v = request("seatCounts", seed);
        let Some(a) = answer("seatCounts", &v) else {
            continue;
        };
        let total: u64 = a["counted"]
            .as_array()
            .unwrap()
            .iter()
            .map(|c| c["count"].as_u64().unwrap())
            .sum();
        let given = v["seated"].as_array().unwrap().len() + v["added"].as_array().unwrap().len();
        assert!(total <= given as u64, "{seed}");
        assert_eq!(
            a["at"].as_array().unwrap().len(),
            v["at"].as_array().unwrap().len()
        );
    }
}

#[test]
fn elective_times_come_in_the_order_of_the_week_with_every_cell() {
    for seed in 1..2000 {
        let v = request("electiveTimes", seed);
        let Some(a) = answer("electiveTimes", &v) else {
            continue;
        };
        let times = a["times"].as_array().unwrap();
        let days: Vec<&str> = times.iter().map(|t| t["day"].as_str().unwrap()).collect();
        assert!(days.windows(2).all(|w| w[0] <= w[1]), "{seed}");
        let bunks: usize = times
            .iter()
            .map(|t| t["groupIds"].as_array().unwrap().len())
            .sum();
        assert_eq!(bunks, a["cells"].as_array().unwrap().len(), "{seed}");
    }
}

#[test]
fn place_clashes_name_each_place_once_a_time() {
    for seed in 1..2000 {
        let v = request("placeClashes", seed);
        let Some(a) = answer("placeClashes", &v) else {
            continue;
        };
        let over = a["over"].as_array().unwrap();
        let distinct: BTreeSet<String> = over.iter().map(Value::to_string).collect();
        assert_eq!(distinct.len(), over.len(), "{seed}");
    }
}

#[test]
fn others_never_take_groups_away() {
    for seed in 1..2000 {
        let v = request("othersAt", seed);
        let Some(a) = answer("othersAt", &v) else {
            continue;
        };
        let places = a["places"].as_array().unwrap();
        let here = v["here"].as_array().unwrap();
        for p in places {
            let given = here
                .iter()
                .filter(|h| h["place"] == p["place"])
                .filter_map(|h| h["groups"].as_i64())
                .next_back()
                .unwrap();
            assert!(p["groups"].as_i64().unwrap() >= given, "{seed}");
        }
    }
}

#[test]
fn clear_earlier_names_each_kept_run_once() {
    for seed in 1..2000 {
        let v = request("clearEarlier", seed);
        let Some(a) = answer("clearEarlier", &v) else {
            continue;
        };
        let named: usize = a["earlier"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| e["runs"].as_array().unwrap().len())
            .sum();
        let kept = v["runs"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|r| r["stillWorkedOn"] == json!(true) && r["earlier"] == json!(true))
            .count();
        assert_eq!(named, kept, "{seed}");
    }
}

/// ELECT-4.12: unticking is never refused.
#[test]
fn unticking_a_linked_choice_is_never_refused() {
    let mut tried = 0;
    for seed in 1..2000 {
        let mut v = request("linkedChoiceEdit", seed);
        v["name"] = json!("Swim or art");
        v["appliesTo"] = json!("Some");
        v["periodsOn"] = json!([]);
        v["divisionsOn"] = json!([]);
        // A request that can't be read is refused as such; no rule refuses any other.
        if new("linkedChoiceEdit", &v).contains("requestMissing") {
            continue;
        }
        assert_eq!(
            answer("linkedChoiceEdit", &v),
            Some(json!({ "ok": true })),
            "{seed}"
        );
        tried += 1;
    }
    assert!(tried > 100);
}
