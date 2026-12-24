//! Camps for the floor (GEN-8.19 to 8.23): the other camps ([`super::random_camp`],
//! [`super::tangled`]) with a week imported over them. Most imported weeks are full, of activities
//! laid down at their length, so the build from them is made; some no longer have this week's
//! frame, or have it only as its ids read joined by "|".
//!
//! `FLOOR_SEEDS` sets how many to compare (1,500 by default), `FLOOR_FROM` the first seed.

use std::collections::BTreeMap;

use serde_json::{Value, json};

use super::tangled::tangled_camp;
use super::{Dice, compare, env, random_camp};
use crate::js::text;
use crate::random::Mulberry32;
use crate::read::read_setup;
use crate::steps::{self, RUN_WORK};

/// The imported week's items: every activity of the camp, one it no longer has, and what no build
/// places.
fn items(camp: &Value) -> Vec<Value> {
    let acts = camp["activities"].as_array().unwrap();
    let mut items: Vec<Value> = acts
        .iter()
        .map(|a| {
            let mut item = json!({ "kind": "A", "name": "Last year" });
            if let Some(id) = a.get("id") {
                item["id"] = id.clone();
            }
            item
        })
        .collect();
    items.push(json!({ "kind": "A", "id": "gone", "name": "Gone" }));
    items.push(json!({ "kind": "F", "id": "f0", "name": "Flag" }));
    items
}

/// A row of so many cells, most holding an activity at its length.
fn row(d: &mut Dice, camp: &Value, blocks: usize, full: f64) -> String {
    let acts = camp["activities"].as_array().unwrap();
    let mut cells: Vec<String> = Vec::new();
    while cells.len() < blocks {
        if !d.chance(full) {
            cells.push(String::new());
            continue;
        }
        let odd = if d.chance(0.1) { 2 } else { 0 };
        let i = d.below(acts.len() + odd);
        cells.push((i + 1).to_string());
        let length = acts.get(i).map_or(1, |a| a["length"].as_u64().unwrap());
        let length = if d.chance(0.1) { length + 1 } else { length };
        for _ in 1..length {
            if cells.len() < blocks {
                cells.push("^".into());
            }
        }
    }
    cells.join(",")
}

/// Two neighbours of a list as one whose id is theirs joined, or one with a "|" as two: the list's
/// ids still read the same joined.
fn regroup(d: &mut Dice, list: &mut Vec<Value>) {
    let bar = list
        .iter()
        .position(|x| x["id"].as_str().is_some_and(|id| id.contains('|')));
    if let (Some(i), true) = (bar, d.chance(0.5)) {
        let id = text(list[i].get("id"));
        let (left, right) = id.split_once('|').unwrap();
        let mut more = list[i].clone();
        more["id"] = json!(right);
        list[i]["id"] = json!(left);
        list.insert(i + 1, more);
    } else if list.len() > 1 {
        let i = d.below(list.len() - 1);
        let [a, b] = [i, i + 1].map(|i| match list[i].get("id") {
            None | Some(Value::Null) => String::new(),
            id => text(id),
        });
        list[i]["id"] = json!(format!("{a}|{b}"));
        list.remove(i + 1);
    }
}

/// An id that is missing, null or blank as another of those: all read the same joined.
fn reblank(d: &mut Dice, list: &mut [Value]) {
    for x in list {
        if x.get("id").is_none_or(|id| id.is_null() || id == "") {
            let x = x.as_object_mut().unwrap();
            match d.below(3) {
                0 => x.remove("id"),
                1 => x.insert("id".into(), Value::Null),
                _ => x.insert("id".into(), json!("")),
            };
        }
    }
}

/// Changes one thing about the imported week's days, or this week's.
fn disturb(d: &mut Dice, camp: &mut Value, imported: &mut Vec<Value>) {
    let day = d.below(imported.len());
    let list = |day: &mut Value, of: &str| day[of].as_array_mut().unwrap().clone();
    match d.below(10) {
        0 => imported.reverse(),
        1 => drop(imported.remove(day)),
        2 => imported.push(
            json!({ "dateValue": "2027-01-01", "blocks": [], "groups": [],
                                   "items": [], "rows": [] }),
        ),
        9 => {
            // A day with no date is no day of the week.
            let mut undated = imported[day].clone();
            undated["dateValue"] = d.pick(&[Value::Null, json!("")]);
            imported.insert(day, undated);
        }
        3 => imported[day]["problem"] = json!("unreadable"),
        4 => camp["days"][day]["problem"] = json!("unreadable"),
        5 => {
            // Two imported days of one date: the last counts.
            let mut again = imported[day].clone();
            let rows = again["rows"].as_array_mut().unwrap();
            rows.fill(json!(""));
            let other = d.below(imported.len());
            imported.insert(other, again);
            if imported.len() > camp["days"].as_array().unwrap().len() && d.chance(0.5) {
                let twin = camp["days"][day].clone();
                camp["days"].as_array_mut().unwrap().push(twin);
            }
        }
        6 | 7 => {
            for of in ["blocks", "groups"] {
                if d.chance(0.6) {
                    let mut l = list(&mut imported[day], of);
                    regroup(d, &mut l);
                    imported[day][of] = Value::Array(l);
                }
            }
        }
        _ => {
            let mut l = list(&mut imported[day], "blocks");
            let last = l.len() - 1;
            l.swap(0, last);
            imported[day]["blocks"] = Value::Array(l);
        }
    }
}

pub(crate) fn floor_camp(seed: u32) -> Value {
    let mut d = Dice(Mulberry32::new(seed ^ 0x2545_f491));
    let mut camp = match seed % 5 {
        0 => tangled_camp(1 + seed),
        1 => tangled_camp(1_000_000 + seed),
        // Tight ones, which are often built twice (GEN-8.4).
        2 => tangled_camp(2_000_000 + seed),
        _ => random_camp(seed).0,
    };
    camp["mode"] = json!(if d.chance(0.04) { "fillOpen" } else { "full" });
    let full = [0.85, 0.97, 1.0][d.below(3)];
    let mut imported = camp["days"].as_array().unwrap().clone();
    let items = items(&camp);
    // Groups may come in another order.
    if d.chance(0.5) {
        for day in &mut imported {
            day["groups"].as_array_mut().unwrap().reverse();
        }
    }
    for day in &mut imported {
        for of in ["blocks", "groups"] {
            reblank(&mut d, day[of].as_array_mut().unwrap());
        }
    }
    if d.chance(0.35) {
        disturb(&mut d, &mut camp, &mut imported);
    }
    for day in &mut imported {
        let blocks = day["blocks"].as_array().unwrap().len();
        let groups = day["groups"].as_array().unwrap().len();
        day["items"] = json!(items);
        if day["rows"].as_array().unwrap().iter().any(|r| r != "") || d.chance(0.5) {
            let rows: Vec<String> = (0..groups)
                .map(|_| row(&mut d, &camp, blocks, full))
                .collect();
            day["rows"] = json!(rows);
        }
    }
    camp["imported"] = Value::Array(imported);
    camp["importedName"] = [json!("Week 1"), json!(""), Value::Null][d.below(3)].clone();
    camp
}

/// Whether an imported week of this week's frame has it only as its ids read joined by "|": a day
/// of it has more or fewer blocks or groups.
fn joined(camp: &Value) -> bool {
    let imported = camp["imported"].as_array().unwrap();
    let many = |day: &Value, of: &str| day[of].as_array().unwrap().len();
    camp["days"].as_array().unwrap().iter().any(|day| {
        let same = imported
            .iter()
            .rfind(|i| i["dateValue"] == day["dateValue"]);
        same.is_some_and(|i| {
            ["blocks", "groups"]
                .iter()
                .any(|of| many(day, of) != many(i, of))
        })
    })
}

/// Whether two of these days have one date.
fn one_date(days: &Value) -> bool {
    let dates: Vec<String> = days
        .as_array()
        .unwrap()
        .iter()
        .map(|d| text(d.get("dateValue")))
        .collect();
    dates
        .iter()
        .enumerate()
        .any(|(i, d)| !d.is_empty() && dates[..i].contains(d))
}

/// What the floor came to in the run compared (this much work), and the odd shapes it met, by name.
fn reached(camp: &Value, work: u64, seen: &mut BTreeMap<String, u32>) {
    let mut note = |name: &str| *seen.entry(name.into()).or_insert(0) += 1;
    let steps = steps::steps_within(camp, work);
    let floor = &steps.last().unwrap()["state"];
    if floor.get("used").is_none() {
        note("stopped at step 1");
        return;
    }
    let (used, reason) = (text(floor.get("used")), text(floor.get("reason")));
    note(&format!("{used}, {reason}"));
    if floor["imported"].is_u64() && used == "none" {
        note("the first build as full");
    }
    if work != RUN_WORK {
        note("short work");
    }
    if floor["imported"].is_u64() {
        if joined(camp) {
            note("compared, ids alike only joined");
        }
        if one_date(&camp["imported"]) {
            note("compared, two days on one date");
        }
    }
    if used == "seeded" {
        let grid = &steps.iter().find(|s| s["step"] == "2").unwrap()["state"];
        let locked = locked_cells(camp);
        let is_locked = |k: Option<&Value>| locked.contains(&text(k));
        let kept = grid["keptCells"].as_array().unwrap();
        if kept
            .iter()
            .any(|k| is_locked(k.get(0)) && text(k.get(1)).starts_with("A:"))
        {
            note("seeded, a held lock");
        }
        let open = grid["lockedOpen"].as_array().unwrap();
        if open.iter().any(|k| is_locked(Some(k))) {
            note("seeded, a locked Open cell");
        }
    }
}

/// The cells the camp's locks name, by key (`group|day|block`), of groups in setup: one that isn't
/// keeps its cells without a lock.
fn locked_cells(camp: &Value) -> Vec<String> {
    let model = read_setup(camp).unwrap();
    let locks = camp["locks"].as_array().into_iter().flatten();
    let own = locks.filter(|lock| model.groups.has(&lock["groupId"]));
    own.filter_map(|lock| {
        let day = model.days.iter().find(|day| day.date == lock["date"])?;
        let [group, block] = ["groupId", "blockId"].map(|of| text(lock.get(of)));
        Some(format!("{group}|{}|{block}", day.index))
    })
    .collect()
}

const MUST_REACH: [&str; 11] = [
    "none, null",
    "none, frame",
    "the first build as full",
    "first, emptier",
    "seeded, emptier",
    "seeded, null",
    "short work",
    "compared, ids alike only joined",
    "compared, two days on one date",
    "seeded, a held lock",
    "seeded, a locked Open cell",
];

/// Everything compared on every camp, one in seven with little work to spend (GEN-8.8).
#[test]
fn floors_are_the_same_on_both() {
    let (from, count) = (env("FLOOR_FROM", 1), env("FLOOR_SEEDS", 1500));
    // Every other camp on each of two threads (the shared Mac's limit).
    let run = |first: u32| {
        let (mut seen, mut differ) = (BTreeMap::new(), Vec::new());
        for seed in (from..from + count).filter(|seed| seed % 2 == first) {
            let camp = floor_camp(seed);
            let work = if seed % 7 == 0 {
                u64::from(seed % 3000)
            } else {
                RUN_WORK
            };
            match compare(&camp, work) {
                Ok(_) => reached(&camp, work, &mut seen),
                Err(why) => differ.push(format!("seed {seed}: {why}")),
            }
        }
        (seen, differ)
    };
    let (half, (mut seen, mut differ)) = std::thread::scope(|s| {
        let half = s.spawn(|| run(1));
        let own = run(0);
        (half.join().unwrap(), own)
    });
    for (what, n) in half.0 {
        *seen.entry(what).or_insert(0) += n;
    }
    differ.extend(half.1);
    println!("{seen:#?}");
    let few: Vec<&str> = differ.iter().take(5).map(String::as_str).collect();
    assert!(
        differ.is_empty(),
        "{} differ\n{}",
        differ.len(),
        few.join("\n")
    );
    if count >= 1000 {
        let missed: Vec<_> = MUST_REACH
            .iter()
            .filter(|r| !seen.contains_key(**r))
            .collect();
        assert!(missed.is_empty(), "never reached: {missed:?}");
    }
}
