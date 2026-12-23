//! The seat rules' benchmark (convention point 7): each of the eight door calls the seat rules
//! answer (`seatLimit`, `electiveTimes`, `seatCounts`, `seatChange`, `othersAt`, `placeClashes`,
//! `clearEarlier`, `linkedChoiceEdit`) on a small, a medium and a large synthetic request, cold (the
//! first call in the process) and warm (the median of later ones), each as a ratio to a yardstick
//! timed in the same run. The request is parsed once, outside the timing; the timing is the rule
//! reading it and answering. Not run by `cargo test`; run it on its own, in release:
//!
//! ```sh
//! cargo test -j 2 --release -p engine --test seat_rules_bench -- --ignored --nocapture
//! ```
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss
)]

use std::time::Instant;

use engine::random::Mulberry32;
use engine::seat_rules as rules;
use serde_json::{Value, json};

type Call = fn(&Value) -> usize;

/// A call's answer written out, as the door writes it (0 for a refusal).
macro_rules! call {
    ($f:path) => {
        (|v: &Value| $f(v).map_or(0, |a| a.to_string().len())) as Call
    };
}

/// A deterministic draw below `n`.
fn pick(r: &mut Mulberry32, n: usize) -> usize {
    (r.next_draw() * n as f64) as usize
}

fn day(i: usize) -> String {
    format!("2027-07-{:02}", 1 + i % 28)
}

/// The eight calls, each with a request of about `n` rows.
fn requests(n: usize) -> Vec<(&'static str, Call, Value)> {
    let mut r = Mulberry32::new(n as u32);
    let ids = |p: &str, k: usize| format!("{p}{k}");
    // seatLimit: nothing grows with n; it is the floor.
    let limit = json!({ "offering": { "seats": 12, "noLimit": false }, "locked": 3 });
    // electiveTimes: n bunks across 5 days of 6 blocks.
    let groups: Vec<Value> = (0..n)
        .map(|g| {
            json!({ "id": ids("g", g), "division": ids("d", g % 4), "noDivision": g % 9 == 0,
                    "divisionOrder": g % 4 })
        })
        .collect();
    let days: Vec<Value> = (0..5)
        .map(|d| {
            let rows: Vec<Value> = (0..n)
                .map(|_| {
                    json!((0..6)
                        .map(|_| ["1", "^", "2", ""][pick(&mut r, 4)])
                        .collect::<Vec<_>>())
                })
                .collect();
            json!({ "day": day(d), "grid": {
                "blocks": (0..6).map(|b| json!({ "id": ids("b", b), "name": ids("P", b), "startTime": "09:00" })).collect::<Vec<_>>(),
                "groups": (0..n).map(|g| ids("g", g)).collect::<Vec<_>>(),
                "items": [{ "kind": "E", "id": "s1" }, { "kind": "A", "id": "a1" }],
                "rows": rows } })
        })
        .collect();
    let offerings: Vec<Value> = (0..20)
        .map(|o| json!({ "id": ids("o", o), "activity": ids("a", o), "proposed": o % 7 == 0 }))
        .collect();
    let eligibility: Vec<Value> = (0..10)
        .map(|e| json!({ "activity": ids("a", e), "division": ids("d", e % 4), "group": null }))
        .collect();
    let times_req = json!({ "electiveSet": "s1", "groups": groups, "days": days,
                            "offerings": offerings, "eligibility": eligibility });
    let times = rules::elective_times(&times_req).unwrap()["times"].clone();
    // seatCounts: n campers seated in the times just found, then n more asked about.
    let tlist = times.as_array().unwrap().clone();
    let seated: Vec<Value> = (0..n)
        .map(|_| {
            let t = &tlist[pick(&mut r, tlist.len().max(1))];
            let g = &t["groupIds"][0];
            json!({ "group": g, "day": t["day"], "blockId": t["blockId"],
                    "offering": ids("o", pick(&mut r, 20)) })
        })
        .collect();
    let asked: Vec<Value> = (0..n)
        .map(|_| {
            let t = &tlist[pick(&mut r, tlist.len().max(1))];
            json!({ "time": t["key"], "offering": ids("o", pick(&mut r, 20)) })
        })
        .collect();
    let counts = json!({ "times": times, "seated": seated, "added": asked.clone(), "at": asked });
    // seatChange: n seats there, n sent.
    let seat = |r: &mut Mulberry32| {
        json!({ "camper": ids("c", pick(r, n)), "day": day(pick(r, 5)),
                "timeBlock": ids("b", pick(r, 6)), "offering": ids("o", pick(r, 20)),
                "locked": pick(r, 10) == 0 })
    };
    let there: Vec<Value> = (0..n).map(|_| seat(&mut r)).collect();
    let sent: Vec<Value> = (0..n).map(|_| seat(&mut r)).collect();
    let change = json!({ "there": there, "sent": sent });
    // othersAt: n/4 places, n entries.
    let places = (n / 4).max(1);
    let here: Vec<Value> = (0..places)
        .map(|p| json!({ "place": ids("p", p), "groups": pick(&mut r, 3) }))
        .collect();
    let entries: Vec<Value> = (0..n)
        .map(|_| {
            let s = 8 * 60 + pick(&mut r, 120);
            let e = s + 15 + pick(&mut r, 60);
            json!({ "place": ids("p", pick(&mut r, places)), "groups": 1 + pick(&mut r, 2),
                    "start": format!("{}:{:02}", s / 60, s % 60),
                    "end": format!("{}:{:02}", e / 60, e % 60),
                    "names": [ids("Prog", pick(&mut r, 5))] })
        })
        .collect();
    let others = json!({ "block": { "start": "09:00", "end": "10:00" }, "here": here,
                         "entries": entries });
    // placeClashes: n groups placed over 30 periods.
    let periods: Vec<Value> = (0..30)
        .map(|p| json!({ "day": day(p / 6), "block": ids("b", p % 6) }))
        .collect();
    let cgroups: Vec<Value> = (0..n)
        .map(|_| {
            json!({ "day": day(pick(&mut r, 5)), "block": ids("b", pick(&mut r, 6)),
                    "place": ids("p", pick(&mut r, places)) })
        })
        .collect();
    let cplaces: Vec<Value> = (0..places)
        .map(|p| json!({ "id": ids("p", p), "name": ids("Place ", p), "fit": 1 + pick(&mut r, 3) }))
        .collect();
    let clashes = json!({ "periods": periods, "groups": cgroups, "places": cplaces });
    // clearEarlier: n runs over n/4 weeks and 3 programs.
    let schedules: Vec<Value> = (0..places)
        .map(|w| {
            json!({ "week": ids("w", w), "program": ids("pr", w % 3),
                    "hasDraft": pick(&mut r, 2) == 0, "hasPublished": pick(&mut r, 2) == 0 })
        })
        .collect();
    let runs: Vec<Value> = (0..n)
        .map(|i| {
            json!({ "name": ids("Run ", i), "week": ids("w", pick(&mut r, places)),
                    "program": ids("pr", pick(&mut r, 3)), "finalized": pick(&mut r, 3) > 0,
                    "earlier": pick(&mut r, 3) > 0 })
        })
        .collect();
    let earlier = json!({ "schedules": schedules,
        "programs": (0..3).map(|p| json!({ "id": ids("pr", p), "name": ids("Program ", p) })).collect::<Vec<_>>(),
        "runs": runs });
    // linkedChoiceEdit: n cells where the set sits, n/4 divisions ticked on.
    let weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
    let cells: Vec<Value> = (0..n)
        .map(|i| {
            json!({ "weekday": weekdays[i % 5], "block": ids("b", i % 6),
                    "divisions": [ids("d", i % places)] })
        })
        .collect();
    let divisions: Vec<Value> = (0..places)
        .map(|d| json!({ "id": ids("d", d), "season": "s", "noDivision": false }))
        .collect();
    let linked = json!({ "name": "Swim or art", "appliesTo": "Some",
        "choice": { "appliesTo": "Some", "periods": [], "divisions": [] },
        "periodsOn": (0..places.min(30)).map(|i| json!({ "weekday": weekdays[i % 5], "block": ids("b", i % 6) })).collect::<Vec<_>>(),
        "divisionsOn": (0..places).map(|d| ids("d", d)).collect::<Vec<_>>(),
        "placed": { "cells": cells, "complete": true },
        "set": { "season": "s" }, "divisions": divisions });
    vec![
        ("seatLimit", call!(rules::seat_limit), limit),
        ("electiveTimes", call!(rules::elective_times), times_req),
        ("seatCounts", call!(rules::seat_counts), counts),
        ("seatChange", call!(rules::seat_change), change),
        ("othersAt", call!(rules::others_at), others),
        ("placeClashes", call!(rules::place_clashes), clashes),
        ("clearEarlier", call!(rules::clear_earlier), earlier),
        ("linkedChoiceEdit", call!(rules::linked_choice_edit), linked),
    ]
}

fn median(mut xs: Vec<f64>) -> f64 {
    xs.sort_by(f64::total_cmp);
    xs[xs.len() / 2]
}

/// Fixed plain Rust work: numbers drawn, sorted, counted (about 10 ms in release).
fn yardstick() -> usize {
    let mut r = Mulberry32::new(12345);
    let mut xs: Vec<f64> = (0..200_000).map(|_| r.next_draw()).collect();
    xs.sort_by(f64::total_cmp);
    let mut seen = std::collections::HashMap::new();
    for x in &xs {
        let k = (x * 5000.0) as u32;
        *seen.entry(k).or_insert(0usize) += 1;
    }
    seen.len()
}

fn ms(f: &mut dyn FnMut() -> usize) -> f64 {
    let t = Instant::now();
    std::hint::black_box(f());
    t.elapsed().as_secs_f64() * 1000.0
}

#[test]
#[ignore = "a benchmark: run on its own, in release"]
fn seat_rules_benchmark() {
    let stick = median((0..9).map(|_| ms(&mut yardstick)).collect());
    println!("yardstick {stick:.3} ms");
    for (size, n) in [("small", 20), ("medium", 400), ("large", 4000)] {
        let mut total_warm = 0.0;
        for (name, call, request) in requests(n) {
            let mut run = || call(&request);
            let cold = ms(&mut run);
            let warm = median((0..41).map(|_| ms(&mut run)).collect());
            total_warm += warm;
            println!(
                "{size} {name}: cold {cold:.4} ms, warm {warm:.4} ms ({:.5} yardsticks)",
                warm / stick
            );
        }
        println!(
            "{size} ALL: warm {total_warm:.4} ms ({:.5} yardsticks)",
            total_warm / stick
        );
    }
}
