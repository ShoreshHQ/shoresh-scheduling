//! Convention point 3: when a request has several problems, the same one is reported first as
//! before. For each call, its error sources in the order the old code met them; for each pair of
//! neighbours, a request broken at both answers as the earlier alone does, and as the old code.
#![allow(clippy::unwrap_used, clippy::indexing_slicing)]

use serde_json::{Value, json};

use super::differential::{new, old};

/// A break: set the pointer to the value, or (None) leave the field out.
type Break = (&'static str, &'static str, Option<Value>);

fn broken(base: &Value, breaks: &[&Break]) -> Value {
    let mut v = base.clone();
    for (_, at, to) in breaks {
        let (parent, key) = at.rsplit_once('/').unwrap();
        let p = v.pointer_mut(parent).unwrap();
        match (p, to) {
            (Value::Object(m), Some(to)) => {
                m.insert(key.into(), to.clone());
            }
            (Value::Object(m), None) => {
                m.remove(key);
            }
            (Value::Array(a), Some(to)) => a[key.parse::<usize>().unwrap()] = to.clone(),
            _ => panic!("{at}"),
        }
    }
    v
}

fn check(call: &str, base: &Value, order: &[Break]) {
    assert!(
        new(call, base).contains("answer"),
        "{call}: {}",
        new(call, base)
    );
    for b in order {
        let alone = new(call, &broken(base, &[b]));
        assert!(alone.contains("failure"), "{call} {}: {alone}", b.0);
    }
    for pair in order.windows(2) {
        let (a, b) = (&pair[0], &pair[1]);
        let both = broken(base, &[a, b]);
        let first = new(call, &broken(base, &[a]));
        assert_ne!(
            first,
            new(call, &broken(base, &[b])),
            "{call}: {} vs {}",
            a.0,
            b.0
        );
        assert_eq!(new(call, &both), first, "{call}: {} before {}", a.0, b.0);
        assert_eq!(
            new(call, &both),
            old(call, &both),
            "{call}: {} and {}",
            a.0,
            b.0
        );
    }
}

fn bad() -> Option<Value> {
    Some(json!(7))
}

#[test]
fn seat_limit_errors_in_order() {
    let base = json!({ "offering": { "seats": 3 }, "locked": 1 });
    check(
        "seatLimit",
        &base,
        &[
            ("offering", "/offering", bad()),
            ("locked", "/locked", None),
        ],
    );
}

#[test]
fn elective_times_errors_in_order() {
    let base = json!({ "electiveSet": "s1", "groups": [], "days": [], "eligibility": [],
                       "offerings": [] });
    check(
        "electiveTimes",
        &base,
        &[
            ("electiveSet", "/electiveSet", bad()),
            ("groups", "/groups", bad()),
            ("days", "/days", bad()),
            ("eligibility", "/eligibility", bad()),
            ("offerings", "/offerings", bad()),
        ],
    );
}

#[test]
fn seat_counts_errors_in_order() {
    let base = json!({ "times": [{ "key": "k", "day": "2027-07-06", "blockId": "b",
                                   "groupIds": [], "offeringIds": [] }],
                       "seated": [], "added": [{ "time": "k" }], "at": [] });
    check(
        "seatCounts",
        &base,
        &[
            ("times", "/times", bad()),
            ("seated", "/seated", bad()),
            ("added", "/added/0/time", Some(json!("nowhere"))),
            ("at", "/at", bad()),
        ],
    );
}

#[test]
fn seat_change_errors_in_order() {
    let base = json!({ "there": [{ "camper": "c", "day": "2027-07-06", "timeBlock": "b",
                                   "offering": "o" }],
                       "sent": [{ "camper": "c", "day": "2027-07-06", "timeBlock": "b",
                                  "offering": "o" }] });
    check(
        "seatChange",
        &base,
        &[
            ("there", "/there/0/day", bad()),
            ("sent", "/sent/0/offering", bad()),
        ],
    );
    // A sent seat's offering is read only against an unlocked seat there: a bad one where the
    // seat is locked refuses nothing, as before.
    let locked = broken(
        &base,
        &[
            &("locked", "/there/0/locked", Some(json!(true))),
            &("sent", "/sent/0/offering", bad()),
        ],
    );
    assert!(new("seatChange", &locked).contains("answer"));
    assert_eq!(new("seatChange", &locked), old("seatChange", &locked));
}

#[test]
fn others_at_errors_in_order() {
    let base = json!({ "block": { "start": "09:00", "end": "10:00" },
                       "here": [{ "place": "p", "groups": 1 }], "entries": [] });
    check(
        "othersAt",
        &base,
        &[
            ("block", "/block", None),
            ("here", "/here/0/groups", None),
            ("entries", "/entries", bad()),
        ],
    );
}

#[test]
fn place_clashes_errors_in_order() {
    let base = json!({ "groups": [], "places": [], "periods": [] });
    check(
        "placeClashes",
        &base,
        &[
            ("groups", "/groups", bad()),
            ("places", "/places", bad()),
            ("periods", "/periods", bad()),
        ],
    );
}

#[test]
fn clear_earlier_errors_in_order() {
    let base = json!({ "schedules": [], "programs": [],
                       "runs": [{ "stillWorkedOn": true, "earlier": true, "name": "Run 1" }] });
    check(
        "clearEarlier",
        &base,
        &[
            ("schedules", "/schedules", bad()),
            ("programs", "/programs", bad()),
            ("runs", "/runs/0/name", bad()),
        ],
    );
    // A final run is read no further: a bad value past it refuses nothing, as before.
    let unread = broken(
        &base,
        &[
            &("stillWorkedOn", "/runs/0/stillWorkedOn", Some(json!(false))),
            &("earlier", "/runs/0/earlier", bad()),
        ],
    );
    assert!(new("clearEarlier", &unread).contains("answer"));
    assert_eq!(new("clearEarlier", &unread), old("clearEarlier", &unread));
}

#[test]
fn linked_choice_edit_errors_and_refusals_in_order() {
    let base = json!({
        "name": "Swim or art",
        "choice": { "appliesTo": "Some", "periods": [{ "weekday": "Monday", "block": "b1" }],
                    "divisions": [] },
        "divisionsOn": ["d1"],
        "divisionsOff": [],
        "placed": { "cells": [{ "weekday": "Monday", "block": "b1", "divisions": ["d1"] }],
                    "complete": true },
        "seenPeriods": [],
        "periodsOn": [{ "weekday": "Monday", "block": "b1" }],
        "set": { "season": "s1" },
        "divisions": [{ "id": "d1", "season": "s1", "noDivision": false }],
    });
    let order: [Break; 19] = [
        ("name", "/name", bad()),
        ("nameTooLong", "/name", Some(json!("a".repeat(81)))),
        ("appliesTo", "/appliesTo", bad()),
        ("choice appliesTo", "/choice/appliesTo", bad()),
        ("divisionsOn", "/divisionsOn", bad()),
        ("divisionsOff", "/divisionsOff", bad()),
        ("divisionsWhileAll", "/appliesTo", Some(json!("all"))),
        ("placed", "/placed/cells", bad()),
        ("choice periods", "/choice/periods", bad()),
        ("seenPeriods", "/seenPeriods", bad()),
        ("placed periods", "/placed/cells/0/weekday", bad()),
        ("periodsOn", "/periodsOn/0/weekday", bad()),
        ("periodNotThere", "/periodsOn/0/block", Some(json!("b9"))),
        ("choice divisions", "/choice/divisions", bad()),
        ("placed divisions", "/placed/cells/0/divisions", bad()),
        ("set", "/set", None),
        ("divisions", "/divisions/0/id", bad()),
        ("divisionNotThere", "/divisions/0/season", Some(json!("s2"))),
        ("division noDivision", "/divisions/0/noDivision", bad()),
    ];
    // The name's two sources are one field: each is checked against what follows it.
    check("linkedChoiceEdit", &base, &order[1..]);
    check(
        "linkedChoiceEdit",
        &base,
        &[order[0].clone(), order[2].clone()],
    );
}
