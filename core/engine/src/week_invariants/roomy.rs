//! Camps with room to trade: what the last tie-breaks (GEN-8.33, 8.34) are for, and what the random
//! camps seldom leave. Each is one of theirs with five days, activities mostly one block long that a
//! group has two or three times, and staff leading them, in places
//! that have areas of camp. One in three has little room instead: each time block overlaps the next, and
//! each activity takes one group at a time.

use serde_json::{Value, json};

use super::apart::apart;
use super::camps::{Dice, odd_camp};
use super::{env, must_reach, rules, sweep};
use crate::js::text;
use crate::random::Mulberry32;
use crate::week_run::RUN_WORK;

const DAYS: usize = 5;

fn roomy_camp(seed: u32) -> Value {
    let (mut camp, _) = odd_camp(seed);
    let mut d = Dice(Mulberry32::new(seed ^ 0x5eed));
    if d.chance(0.7) {
        camp["mode"] = json!("full");
        camp["eligibilities"] = json!([]);
    }
    let tight = seed.is_multiple_of(3);
    // Every place in an area of its own, or none, with room for most groups.
    let areas = [json!("North"), json!("South"), json!("East"), Value::Null];
    let places = camp["locations"].as_array_mut().unwrap();
    for (i, place) in places.iter_mut().enumerate() {
        place["area"] = areas[(i + d.below(2)) % areas.len()].clone();
        place["groupsThatFit"] = json!(2 + d.below(4));
    }
    let places: Vec<Value> = places.iter().map(|p| p["id"].clone()).collect();
    for a in camp["activities"].as_array_mut().unwrap() {
        if d.chance(0.8) {
            a["length"] = json!(1);
        }
        let min = 1 + d.below(2);
        a["timesPerWeekMin"] = json!(min);
        a["timesPerWeekMax"] = json!(min + d.below(2));
        a["noGroupLimit"] = json!(!tight && d.chance(0.8));
        if tight {
            a["groupsAtOnce"] = json!(1);
        }
        if d.chance(0.8) {
            a["location"] = d.pick(&places);
        }
        let staff = |n: usize| json!({ "staffMember": { "id": format!("s{n}"), "name": format!("Staff {n}") } });
        let leaders: Vec<Value> = (0..d.below(3)).map(|_| staff(d.below(4))).collect();
        a["leaders"] = Value::Array(leaders);
    }
    // More days like the first, with nothing on them yet.
    let days = camp["days"].as_array_mut().unwrap();
    if tight {
        for (n, block) in days[0]["blocks"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .enumerate()
        {
            block["startTime"] = json!(format!("{:02}:{:02}", 9 + n / 2, n % 2 * 30));
            block["endTime"] = json!(format!(
                "{:02}:{:02}",
                9 + n.div_ceil(2),
                (n + 1) % 2 * 30 + 15
            ));
        }
        days.truncate(1);
    }
    for n in days.len()..DAYS {
        let mut day = days[0].clone();
        day["dateValue"] = json!(format!("2026-07-{:02}", 6 + n));
        for row in day["rows"].as_array_mut().unwrap() {
            *row = Value::from(",".repeat(text(Some(row)).matches(',').count()));
        }
        days.push(day);
    }
    apart(&camp)
}

/// Every rule on each camp, one in seven with little work to spend (GEN-8.8).
#[test]
fn roomy_weeks_keep_the_rules() {
    let (from, count) = (env("ROOMY_FROM", 1), env("ROOMY_SEEDS", 1000));
    let seeds: Vec<u32> = (from..from + count).collect();
    let seen = sweep(&seeds, |seed, seen| {
        let camp = roomy_camp(seed);
        let work = if seed % 7 == 0 {
            u64::from(seed % 3000)
        } else {
            RUN_WORK
        };
        let week = rules::hold(&camp, work)?;
        let mut note = |name: &str| *seen.entry(name.into()).or_insert(0) += 1;
        if !rules::trades_last(&camp, work) {
            return Ok(());
        }
        note("a trade");
        let some = |list: &str| week[list].as_array().is_some_and(|l| !l.is_empty());
        let overlap = |c: &Value| c["why"] == json!("overlap");
        for (name, there) in [
            (
                "a trade, a cell busy at an overlapping time",
                week["openCells"]
                    .as_array()
                    .is_some_and(|l| l.iter().any(overlap)),
            ),
            ("a trade, a cell Open", some("openCells")),
            ("a trade, a cell moved", some("moved")),
            ("a trade, two led at once", some("leading")),
            ("a trade, changes of area", some("walks")),
            ("a trade, little work", work != RUN_WORK),
        ] {
            if there {
                note(name);
            }
        }
        Ok(())
    });
    println!("{seen:#?}");
    if count >= 1000 {
        must_reach(&MUST_REACH, &seen);
        // Most of what these camps are for.
        assert!(seen["a trade"] * 5 > count, "{} traded", seen["a trade"]);
    }
}

const MUST_REACH: [&str; 7] = [
    "a trade",
    "a trade, a cell busy at an overlapping time",
    "a trade, a cell Open",
    "a trade, a cell moved",
    "a trade, two led at once",
    "a trade, changes of area",
    "a trade, little work",
];
