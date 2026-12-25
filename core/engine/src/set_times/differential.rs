//! Tests only: the core against the reading of today's Apex (`reference.rs`) on seeded random
//! seasons, byte for byte. `DIFF_SEEDS` (default 4,000) and `DIFF_FROM` choose the seeds. Fails
//! unless every kind of answer was reached.

use std::collections::BTreeMap;

use serde_json::{Value, json};

use crate::canonical::canonical;

use super::reference;

/// A small generator of its own, so the seasons don't change when the engine's draws do.
struct Draw(u64);

impl Draw {
    fn below(&mut self, n: u64) -> u64 {
        // SplitMix64.
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        (z ^ (z >> 31)) % n
    }

    fn one_in(&mut self, n: u64) -> bool {
        self.below(n) == 0
    }

    fn pick<'a, T>(&mut self, from: &'a [T]) -> &'a T {
        &from[self.below(from.len() as u64) as usize]
    }

    fn order(&mut self) -> Value {
        if self.one_in(3) {
            Value::Null
        } else {
            json!(self.below(3))
        }
    }

    fn maybe(&mut self, n: u64, value: Value) -> Value {
        if self.one_in(n) { value } else { Value::Null }
    }
}

const WEEK: [&str; 7] = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
];
/// Names that differ only in capitals, and repeats: ties the ids must settle.
const NAMES: [&str; 5] = ["Swim", "swim", "Rest", "Archery", "Éclair"];

fn days(d: &mut Draw) -> Vec<&'static str> {
    // In any order: the order of the week is the core's to keep.
    let (from, count) = (d.below(7) as usize, 1 + d.below(5) as usize);
    (0..count).map(|i| WEEK[(from + i * 3) % 7]).collect()
}

/// Every id is short and shared between kinds, so a link followed to the wrong list shows.
fn season(d: &mut Draw) -> Value {
    let id = |n: u64| json!(format!("x{n}"));
    let programs = 1 + d.below(2);
    let clocks = ["08:00", "09:00", "09:30", "10:00", "11:00", "13:00"];
    let mut blocks = Vec::new();
    for b in 0..d.below(5) + 2 * u64::from(!d.one_in(12)) {
        let start = d.below(5) as usize;
        let end = start + 1 + d.below((5 - start) as u64) as usize;
        blocks.push(json!({
            "id": id(b), "name": d.pick(&["Period 1", "Period 2"]), "program": id(d.below(programs)),
            "startTime": clocks[start], "endTime": clocks[end],
            "partOfDay": d.pick(&["Morning", "Morning", "Afternoon"]), "sortOrder": d.order()
        }));
    }
    let divisions = 1 + d.below(3);
    let groups = d.below(5) + u64::from(!d.one_in(12));
    let block = |d: &mut Draw| {
        if blocks.is_empty() {
            Value::Null
        } else {
            id(d.below(blocks.len() as u64))
        }
    };
    let set_time = |d: &mut Draw, n: u64| {
        let start = block(d);
        // Mostly its block's own program, as a save keeps it.
        let own = blocks.iter().find(|b| b["id"] == start);
        let program = match own {
            Some(own) if !d.one_in(8) => own["program"].clone(),
            _ => id(d.below(programs)),
        };
        let length = if d.one_in(4) {
            json!(1 + d.below(3))
        } else {
            Value::Null
        };
        let location = id(d.below(2));
        json!({
            "id": id(n), "name": d.pick(&NAMES), "program": program, "timeBlock": start,
            "length": length, "location": d.maybe(2, location), "days": days(d),
            "sortOrder": d.order()
        })
    };
    let fixed: Vec<Value> = (0..d.below(3))
        .map(|n| {
            let mut item = set_time(d, n);
            let early_day = json!(d.pick(&WEEK));
            item["earlyDay"] = d.maybe(2, early_day);
            item["earlyBlocks"] = d
                .pick(&[json!(1), json!(2), json!(3), json!(0), Value::Null])
                .clone();
            item
        })
        .collect();
    let recurring: Vec<Value> = (0..d.below(4)).map(|n| set_time(d, n)).collect();
    let sets: Vec<Value> = (0..d.below(4))
        .map(|n| {
            let (first, last) = (block(d), block(d));
            json!({
                "id": id(n), "name": d.pick(&NAMES), "days": days(d),
                "timeBlock": if d.one_in(6) { Value::Null } else { first },
                "lastTimeBlock": d.maybe(2, last)
            })
        })
        .collect();
    // One of the records there are of a kind, or nothing: a link names only what the setup holds.
    let one_of = |d: &mut Draw, kinds: &[(&'static str, u64)]| {
        let (kind, count) = *d.pick(kinds);
        (count > 0).then(|| (kind, id(d.below(count))))
    };
    let owners = [
        ("recurringActivity", recurring.len() as u64),
        ("electiveSet", sets.len() as u64),
    ];
    let targets = [("division", divisions), ("group", groups)];
    let coverages: Vec<Value> = (0..d.below(5))
        .filter_map(|_| {
            let ((owner, whose), (target, who)) = (one_of(d, &owners)?, one_of(d, &targets)?);
            Some(json!({ owner: whose, target: who }))
        })
        .collect();
    let weeks: Vec<Value> = (0..3 - 3 * u64::from(d.one_in(8)))
        .map(|n| {
            let start = 6 + d.below(3);
            let end = start + d.below(9);
            json!({
                "id": id(n), "name": format!("Week {n}"), "sortOrder": d.order(),
                "startDate": format!("2026-07-{start:02}"), "endDate": format!("2026-07-{end:02}")
            })
        })
        .collect();
    let activities = 2 * u64::from(!d.one_in(20));
    let kinds = [
        ("group", groups),
        ("location", 2),
        ("fixedActivity", fixed.len() as u64),
        ("recurringActivity", recurring.len() as u64),
        ("activity", activities),
    ];
    let a_week = [("week", weeks.len() as u64)];
    let off: Vec<Value> = (0..d.below(6))
        .filter_map(|_| {
            let ((_, week), (kind, what)) = (one_of(d, &a_week)?, one_of(d, &kinds)?);
            Some(json!({ "week": week, kind: what }))
        })
        .collect();
    let special_dates: Vec<Value> = (0..d.below(3))
        .filter_map(|n| {
            let (_, week) = one_of(d, &a_week)?;
            Some(json!({ "week": week, "day": d.pick(&WEEK), "specialDay": id(n) }))
        })
        .collect();
    json!({
        "programs": (0..programs).map(|n| {
            let every = d.one_in(2);
            json!({ "id": id(n), "name": d.pick(&NAMES), "sortOrder": d.order(),
                "days": if every { WEEK.to_vec() } else { days(d) } })
        }).collect::<Vec<_>>(),
        "weeks": weeks,
        "divisions": (0..divisions).map(|n| json!({
            "id": id(n), "name": d.pick(&NAMES), "program": id(d.below(programs)), "sortOrder": d.order()
        })).collect::<Vec<_>>(),
        "groups": (0..groups).map(|n| json!({
            "id": id(n), "name": d.pick(&NAMES), "division": id(d.below(divisions)),
            "availability": d.pick(&[json!("AllDay"), Value::Null, json!("MorningOnly"), json!("AfternoonOnly")]),
            "sortOrder": d.order()
        })).collect::<Vec<_>>(),
        "timeBlocks": blocks,
        "locations": (0..2).map(|n| json!({
            "id": id(n), "name": "Pool", "groupsThatFit": d.pick(&[Value::Null, json!(1), json!(2), json!(3)])
        })).collect::<Vec<_>>(),
        "activities": (0..activities).map(|n| json!({ "id": id(n) })).collect::<Vec<_>>(),
        "fixedActivities": fixed,
        "recurringActivities": recurring,
        "electiveSets": sets,
        "coverages": coverages,
        "weekExceptions": off,
        "specialDates": special_dates,
    })
}

/// The week's dates with their weekdays: July 2026 starts on a Wednesday.
fn dates_of(setup: &Value, week: &Value) -> Vec<(String, &'static str)> {
    let weeks = setup["weeks"].as_array().unwrap();
    let Some(week) = weeks.iter().find(|w| w["id"] == *week) else {
        return Vec::new();
    };
    let day = |field: &str| -> usize {
        week[field]
            .as_str()
            .unwrap()
            .get(8..)
            .unwrap()
            .parse()
            .unwrap()
    };
    (day("startDate")..=day("endDate"))
        .map(|d| (format!("2026-07-{d:02}"), WEEK[(d + 1) % 7]))
        .collect()
}

fn seeds() -> std::ops::Range<u64> {
    let read = |name: &str| std::env::var(name).ok().and_then(|v| v.parse().ok());
    let from = read("DIFF_FROM").unwrap_or(1);
    from..from + read("DIFF_SEEDS").unwrap_or(4_000)
}

#[test]
fn the_same_answers_as_todays_apex_reads() {
    let mut reached: BTreeMap<String, usize> = BTreeMap::new();
    for seed in seeds() {
        let mut d = Draw(seed);
        let setup = season(&mut d);
        let (program, week) = (format!("x{}", d.below(2)), format!("x{}", d.below(3)));
        let asks = [
            json!({ "call": "startWeek", "setup": setup, "program": program, "week": week }),
            json!({ "call": "startSpecialDay", "setup": setup }),
            json!({ "call": "setTimeClash", "setup": setup }),
        ];
        let wanted = [
            reference::start_week(&asks[0], &dates_of(&setup, &asks[0]["week"])),
            reference::start_special_day(&asks[1]),
            reference::set_time_clash(&asks[2]),
        ];
        for (ask, want) in asks.iter().zip(&wanted) {
            let got = crate::answer(&ask.to_string());
            assert_eq!(got, canonical(want), "seed {seed}: {ask}");
            for what in kinds(&ask["call"], want) {
                *reached.entry(what).or_default() += 1;
            }
        }
    }
    let all = [
        "programNotFound",
        "weekNotInSeason",
        "noTimeBlocks",
        "noActivities",
        "noGroupsAtCamp",
        "noDaysInWeek",
        "week F",
        "week R",
        "week E",
        "week notPlaced F",
        "week notPlaced R",
        "week notPlaced E",
        "week replaced",
        "special empty",
        "special broughtIn",
        "special notEveryDay",
        "special notEveryWeek",
        "special otherTimes",
        "special slotTaken",
        "clash none",
        "clash pastEnd",
        "clash closedDay",
        "clash sameGroup",
        "clash overLocation",
    ];
    let never: Vec<_> = all.iter().filter(|w| !reached.contains_key(**w)).collect();
    assert!(never.is_empty(), "never reached: {never:?} of {reached:?}");
}

/// What an answer shows was reached.
fn kinds(call: &Value, reply: &Value) -> Vec<String> {
    if let Some(says) = reply["failure"]["problem"]["says"].as_str() {
        return vec![says.to_owned()];
    }
    let answer = &reply["answer"];
    let some = |field: &str| answer[field].as_array().is_some_and(|a| !a.is_empty());
    let list = |v: &Value| v.as_array().cloned().unwrap_or_default();
    match call.as_str() {
        Some("startWeek") => {
            let items = list(&answer["days"]);
            let items = items.iter().flat_map(|day| list(&day["items"]));
            let items = items.map(|i| format!("week {}", i["kind"].as_str().unwrap()));
            let left = list(&answer["notPlaced"]).into_iter();
            let left = left.map(|i| format!("week notPlaced {}", i["kind"].as_str().unwrap()));
            let replaced = some("replaced").then(|| "week replaced".to_owned());
            items.chain(left).chain(replaced).collect()
        }
        Some("startSpecialDay") if answer.is_null() => vec!["special empty".into()],
        Some("startSpecialDay") => {
            let lists = [
                "broughtIn",
                "notEveryDay",
                "notEveryWeek",
                "otherTimes",
                "slotTaken",
            ];
            let there = lists.into_iter().filter(|l| some(l));
            there.map(|l| format!("special {l}")).collect()
        }
        _ => vec![format!(
            "clash {}",
            answer["says"].as_str().unwrap_or("none")
        )],
    }
}
