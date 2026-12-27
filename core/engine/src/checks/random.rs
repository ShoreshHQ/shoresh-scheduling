//! The typed checks' own random weeks and the invariants that must always hold of their answers
//! (convention point 5). Every recorded week case's camp and week, then seeded random weeks made
//! from those camps: their setups changed (limits, places, areas, leaders, divisions, how days are
//! said) and their grids redrawn (any item in any cell, unknown items, carry-ons, problem days,
//! bad or overlapping times, groups repeated or missing). The old untyped copy of the checks and
//! the comparison with it are gone (register row 210); today's JavaScript is held to the same
//! answers on the same kinds of weeks through the WebAssembly
//! (`rulebook/differential/__tests__/checks.test.js`).
//!
//! These weeks also draw what the door refuses and JavaScript stops on, which that comparison
//! leaves out: records with no id or one given twice, a group's name that is not text, a row longer
//! than its day's blocks, and a day with no date.
//!
//! `DIFF_SEEDS` sets how many random weeks (2,000 by default), `DIFF_FROM` the first seed.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_precision_loss
)]

use std::fs;
use std::path::Path;

use serde_json::{Value, json};

use crate::random::Mulberry32;
use crate::read::read_setup;
use crate::setup::{Activity, read_parts_of_day};
use crate::terms::Terms;
use crate::week_rules::Rule;

use super::{CheckModel, Checked, Dot, ShownDay, WhenNone, check_week, targets, write};

/// Every recorded week case that built a week: its camp and days.
fn recorded() -> Vec<(String, Value, Vec<Value>)> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../rulebook/cases/week");
    let mut paths: Vec<_> = fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .collect();
    paths.sort();
    let mut out = Vec::new();
    for path in paths {
        let doc: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        for case in doc["cases"].as_array().into_iter().flatten() {
            if let Some(days) = case["week"]["days"].as_array() {
                out.push((
                    case["id"].as_str().unwrap_or("").to_owned(),
                    case["camp"].clone(),
                    days.clone(),
                ));
            }
        }
    }
    out
}

fn new_view(c: &Checked, days: &[ShownDay], acts: &[Activity]) -> Value {
    let ps: Vec<Value> = c
        .placements
        .iter()
        .map(|p| {
            json!([
                p.d,
                p.group_id,
                p.group_name,
                p.first,
                p.length,
                p.kind.as_str(),
                p.id,
                p.key
            ])
        })
        .collect();
    let of = |dots: &dyn Fn(&Dot) -> Value| -> Vec<Value> {
        c.dots.iter().map(|d| json!([d.key, dots(d)])).collect()
    };
    let mut rest = write(c, days, WhenNone::Empty);
    rest.remove("flags");
    rest.extend(targets(acts));
    json!({
        "placements": ps,
        "bends": of(&|d| d.rules.iter().map(|r| r.code()).collect()),
        "flags": of(&|d| d.reason.as_str().into()),
        "whole": c.whole,
        "rest": rest,
    })
}

/// The seeded draws a random week is made with.
struct Draw(Mulberry32);

impl Draw {
    fn f(&mut self) -> f64 {
        self.0.next_draw()
    }
    fn chance(&mut self, p: f64) -> bool {
        self.f() < p
    }
    fn below(&mut self, n: usize) -> usize {
        ((self.f() * n as f64) as usize).min(n.saturating_sub(1))
    }
    fn pick<'x, T>(&mut self, list: &'x [T]) -> Option<&'x T> {
        if list.is_empty() {
            None
        } else {
            list.get(self.below(list.len()))
        }
    }
}

fn ids(list: &Value) -> Vec<Value> {
    list.as_array()
        .into_iter()
        .flatten()
        .filter_map(|r| r.get("id").cloned())
        .collect()
}

/// A camp's setup changed at random, within what the door lets in (ids are text or null).
fn shake_camp(r: &mut Draw, camp: &Value) -> Value {
    let mut camp = camp.clone();
    let places = ids(&camp["locations"]);
    let mut place_choices = places.clone();
    place_choices.extend([Value::Null, json!("nowhere"), json!("")]);
    // A link may hold the record itself (GEN-1.13): never found by id.
    if let Some(p) = places.first() {
        place_choices.push(json!({ "id": p, "name": "Held whole" }));
    }
    let staff = [json!("s1"), json!("s2"), json!("s3")];
    let blocks = ids(&camp["timeBlocks"]);
    let weekdays = [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
    ];
    if let Some(locs) = camp["locations"].as_array_mut() {
        for l in locs {
            if r.chance(0.5) {
                l["groupsThatFit"] = json!(r.below(4));
            }
            if r.chance(0.8) {
                l["area"] = [json!("North"), json!("South"), json!("Lake"), Value::Null]
                    [r.below(4)]
                .clone();
            }
        }
    }
    if let Some(acts) = camp["activities"].as_array_mut() {
        for a in acts {
            if r.chance(0.4) {
                a["timesPerWeekMax"] =
                    [json!(0), json!(1), json!(2), Value::Null][r.below(4)].clone();
            }
            if r.chance(0.4) {
                a["timesPerWeekMin"] = json!(r.below(5));
            }
            if r.chance(0.4) {
                a["groupsAtOnce"] = [json!(1), json!(2), Value::Null][r.below(3)].clone();
            }
            if r.chance(0.3) {
                a["sameDivisionOnly"] = json!(r.chance(0.5));
            }
            if r.chance(0.5) {
                a["location"] = r.pick(&place_choices).cloned().unwrap_or(Value::Null);
            }
            if r.chance(0.4) {
                let rows: Vec<Value> = (0..1 + r.below(4))
                    .map(|_| json!({ "timeBlock": r.pick(&blocks).cloned(), "day": weekdays[r.below(7)] }))
                    .collect();
                a["offTimes"] = Value::Array(rows);
            }
            if r.chance(0.3) {
                a["earlyWeekCount"] = json!(r.below(3));
                a["earlyWeekByDay"] = [
                    json!("Monday"),
                    json!("Wednesday"),
                    json!("Sunday"),
                    json!("Funday"),
                ][r.below(4)]
                .clone();
            }
            if r.chance(0.3) {
                let n = r.below(4);
                let names = [json!("Pat"), json!("Sam"), json!(7), Value::Null];
                let rows: Vec<Value> = (0..n)
                    .map(|_| {
                        let id = r.pick(&staff).cloned();
                        let name = names[r.below(4)].clone();
                        match r.below(5) {
                            // By its id alone, or a staff member that isn't text.
                            0 => json!({ "staffMember": id }),
                            1 => json!({ "staffMember": 5 }),
                            2 => json!({ "staffMember": { "id": Value::Null, "name": name } }),
                            _ => json!({ "staffMember": { "id": id, "name": name } }),
                        }
                    })
                    .collect();
                a["leaders"] = Value::Array(rows);
            }
            if r.chance(0.1) {
                a["sortOrder"] =
                    [json!(1), json!(-3.5), json!("2"), Value::Null][r.below(4)].clone();
            }
        }
    }
    // An activity twice under one id (the checks take the last), and one with no id.
    if let Some(acts) = camp["activities"].as_array_mut()
        && let Some(first) = acts.first().cloned()
    {
        if r.chance(0.1) {
            let mut again = first.clone();
            again["timesPerWeekMax"] = json!(r.below(3));
            again["name"] = json!("Again");
            acts.push(again);
        }
        if r.chance(0.05) {
            let mut none = first;
            none["id"] = Value::Null;
            acts.push(none);
        }
    }
    let availability = [
        json!("AllDay"),
        json!("Morning"),
        json!("Afternoon"),
        Value::Null,
    ];
    if let Some(groups) = camp["groups"].as_array_mut() {
        for g in groups {
            if r.chance(0.3) {
                g["division"] = [
                    json!("div1"),
                    json!("div2"),
                    Value::Null,
                    json!(""),
                    json!({ "id": "div1" }),
                ][r.below(5)]
                .clone();
            }
            if r.chance(0.2) {
                g["availability"] = availability[r.below(4)].clone();
            }
        }
    }
    if let Some(list) = camp["timeBlocks"].as_array_mut() {
        for b in list {
            if r.chance(0.2) {
                b["partOfDay"] =
                    [json!("Morning"), json!("Afternoon"), Value::Null][r.below(3)].clone();
            }
        }
    }
    let acts = ids(&camp["activities"]);
    // Elective sets offered at the camp's places (GEN-2.2), as well as any it has.
    if r.chance(0.4) {
        let mut offerings = camp["electiveOfferings"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        for _ in 0..1 + r.below(4) {
            let set = ["syn1", "syn2"][r.below(2)];
            offerings.push(json!({
                "electiveSet": set,
                "activity": r.pick(&acts).cloned(),
                "proposed": r.chance(0.1),
            }));
        }
        camp["electiveOfferings"] = Value::Array(offerings);
    }
    if let Some(offerings) = camp["electiveOfferings"].as_array_mut() {
        for o in offerings {
            if r.chance(0.2) {
                o["proposed"] = json!(r.chance(0.3));
            }
            if r.chance(0.2) {
                o["activity"] = r.pick(&acts).cloned().unwrap_or(Value::Null);
            }
        }
    }
    // Cells locked empty, and other programs at the camp's places.
    let (mut locks, mut others) = (Vec::new(), Vec::new());
    for day in camp["days"].as_array().into_iter().flatten() {
        for g in ids(&day["groups"]) {
            for b in ids(&day["blocks"]) {
                if r.chance(0.03) {
                    locks.push(json!({ "date": day["dateValue"], "groupId": g, "blockId": b }));
                }
            }
        }
        for _ in 0..r.below(4) {
            let h = 8 + r.below(4);
            let name = ["Day camp", "Swim club", "Teens"][r.below(3)];
            others.push(json!({
                "date": day["dateValue"],
                "startTime": format!("{h:02}:00"),
                "endTime": format!("{:02}:30", h + r.below(2)),
                "groups": 1 + r.below(3),
                "locationId": r.pick(&places).cloned(),
                "activityId": r.pick(&acts).cloned(),
                "names": [name],
            }));
        }
    }
    if !locks.is_empty() {
        camp["locks"] = Value::Array(locks);
    }
    if !others.is_empty() {
        camp["otherPrograms"] = Value::Array(others);
    }
    if r.chance(0.3) {
        let first = [json!(1), json!(3), json!("x"), Value::Null][r.below(4)].clone();
        camp["dayNaming"] = json!({ "numbered": true, "firstDay": first });
    }
    camp
}

/// A day's grid redrawn at random.
fn shake_day(r: &mut Draw, camp: &Value, day: &Value) -> Value {
    let mut day = day.clone();
    let mut items: Vec<Value> = day["items"].as_array().cloned().unwrap_or_default();
    for id in ids(&camp["activities"]).into_iter().chain([json!("ghost")]) {
        if r.chance(0.5) {
            items.push(json!({ "kind": "A", "id": id, "name": "Act" }));
        }
    }
    for (key, kind) in [("fixedActivities", "F"), ("recurringActivities", "R")] {
        for id in ids(&camp[key]) {
            if r.chance(0.3) {
                items.push(json!({ "kind": kind, "id": id, "name": "Set time" }));
            }
        }
    }
    let sets: Vec<Value> = camp["electiveOfferings"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|o| o.get("electiveSet").cloned())
        .collect();
    for set in sets.iter().chain([&json!("noSet")]) {
        if r.chance(0.5) {
            // `placed` is read as `true` only, never as a truthy value.
            let placed = [
                json!(true),
                json!(true),
                json!(true),
                json!(false),
                json!("yes"),
            ][r.below(5)]
            .clone();
            items.push(json!({ "kind": "E", "id": set, "name": "Electives", "placed": placed }));
        }
    }
    for kind in ["S", "D", "T", "E"] {
        if r.chance(0.2) {
            items.push(json!({ "kind": kind, "name": "Named" }));
        }
    }
    let blocks = day["blocks"].as_array().map_or(0, Vec::len);
    if let Some(list) = day["blocks"].as_array_mut() {
        for b in list.iter_mut() {
            if r.chance(0.15) {
                let h = 8 + r.below(5);
                b["startTime"] = json!(format!("{h:02}:{}", ["00", "30", "45"][r.below(3)]));
                b["endTime"] = json!(format!("{:02}:00", h + 1));
            }
            if r.chance(0.03) {
                b["startTime"] = [Value::Null, json!("9"), json!("")][r.below(3)].clone();
            }
            if r.chance(0.02) {
                // An end before its start.
                b["endTime"] = json!("07:00");
            }
        }
        if r.chance(0.03)
            && let Some(id) = list.first().map(|b| b["id"].clone())
            && let Some(last) = list.last_mut()
        {
            last["id"] = id;
        }
        if r.chance(0.02)
            && let Some(last) = list.last_mut()
        {
            last["id"] = Value::Null;
        }
    }
    if let Some(list) = day["groups"].as_array_mut() {
        for g in list {
            if r.chance(0.02) {
                g["id"] = Value::Null;
            }
            if r.chance(0.03) {
                g["name"] = [json!(4), Value::Null, json!({ "x": 1 })][r.below(3)].clone();
            }
        }
    }
    if r.chance(0.05)
        && let Some(groups) = day["groups"].as_array_mut()
        && let Some(first) = groups.first().cloned()
    {
        groups.push(first);
    }
    let groups = day["groups"].as_array().map_or(0, Vec::len);
    let rows: Vec<Value> = (0..groups)
        .map(|_| {
            let cells: Vec<String> = (0..blocks + usize::from(r.chance(0.05)))
                .map(|_| {
                    let x = r.f();
                    if x < 0.25 {
                        String::new()
                    } else if x < 0.45 {
                        "^".into()
                    } else if x < 0.47 {
                        "99".into()
                    } else {
                        (1 + r.below(items.len().max(1))).to_string()
                    }
                })
                .collect();
            Value::from(cells.join(","))
        })
        .collect();
    day["rows"] = Value::Array(rows);
    day["items"] = Value::Array(items);
    if r.chance(0.04) {
        day["problem"] = json!(true);
    }
    if r.chance(0.04) {
        let date = [
            json!("someday"),
            json!(20_260_706),
            Value::Null,
            json!("2026-02-30"),
        ][r.below(4)]
        .clone();
        day["dateValue"] = date;
    }
    if r.chance(0.01)
        && let Some(o) = day.as_object_mut()
    {
        o.remove("dateValue");
    }
    day
}

/// Some placements kept as the director's: keys of cells in the days.
fn some_locked(r: &mut Draw, days: &[Value]) -> Vec<String> {
    let mut out = Vec::new();
    for day in days {
        let date = crate::js::text(day.get("dateValue"));
        for g in day["groups"].as_array().into_iter().flatten() {
            for b in day["blocks"].as_array().into_iter().flatten() {
                if r.chance(0.08) {
                    out.push(format!(
                        "{date}|{}|{}",
                        crate::js::text(g.get("id")),
                        crate::js::text(b.get("id"))
                    ));
                }
            }
        }
    }
    out
}

fn env_number(name: &str, default: u32) -> u32 {
    std::env::var(name)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

/// A random week from a seed: a recorded camp, shaken, and its week's grids redrawn.
fn random_week(
    cases: &[(String, Value, Vec<Value>)],
    seed: u32,
) -> (Value, Vec<Value>, Vec<String>) {
    let mut r = Draw(Mulberry32::new(seed));
    let (_, camp, days) = &cases[r.below(cases.len())];
    let camp = if r.chance(0.8) {
        shake_camp(&mut r, camp)
    } else {
        camp.clone()
    };
    let days: Vec<Value> = days.iter().map(|d| shake_day(&mut r, &camp, d)).collect();
    let locked = some_locked(&mut r, &days);
    (camp, days, locked)
}

/// The typed checks' answer on a random week, as JSON.
fn typed(camp: &Value, days: &[Value], locked: &[String]) -> Option<(Checked, Vec<ShownDay>)> {
    let model = read_setup(camp).ok()?;
    let parts = read_parts_of_day(camp.get("timeBlocks"));
    let shown: Vec<ShownDay> = days.iter().map(ShownDay::read).collect();
    let cx: CheckModel<'_> = crate::why::check_model(camp, &model, &parts, locked.to_vec());
    let checked = check_week(&shown, &cx, &Terms::new(camp.get("campWords")));
    Some((checked, shown))
}

/// Invariants of every answer: the same week gives the same answer; every dot is on a placement,
/// with its reasons and rules in give-way order; a day with a problem has no placements; the cells
/// filled are among the cells to fill; every line of a cell names a rule. The weeks must reach every
/// rule and every kind of line, or the run fails (from 1,000 weeks).
#[test]
fn checks_invariants() {
    let cases = recorded();
    assert!(cases.len() > 400, "the recorded week cases are read");
    let from = env_number("DIFF_FROM", 0);
    let seeds = env_number("DIFF_SEEDS", 2000);
    let (mut checked_weeks, mut stopped) = (0_usize, 0_usize);
    let mut reached: std::collections::BTreeMap<&str, usize> = std::collections::BTreeMap::new();
    for seed in from..from + seeds {
        let (camp, days, locked) = random_week(&cases, seed);
        let Some((c, shown)) = typed(&camp, &days, &locked) else {
            stopped += 1;
            continue;
        };
        checked_weeks += 1;
        let (again, _) = typed(&camp, &days, &locked).unwrap();
        assert_eq!(
            new_view(&c, &shown, &[]),
            new_view(&again, &shown, &[]),
            "seed {seed}: the same answer twice"
        );
        let keys: Vec<&str> = c.placements.iter().map(|p| p.key.as_str()).collect();
        for Dot { key, rules, reason } in &c.dots {
            assert!(
                keys.contains(&key.as_str()),
                "seed {seed}: a dot on no placement"
            );
            assert!(rules.is_sorted(), "seed {seed}: give-way order");
            assert!(!reason.is_empty(), "seed {seed}: a dot with no reason");
            for rule in rules {
                *reached.entry(rule.code()).or_default() += 1;
            }
        }
        for (k, _) in &c.whole {
            assert!(c.dots.iter().any(|d| d.key == *k), "seed {seed}");
        }
        for p in &c.placements {
            assert!(
                !shown[p.d].problem,
                "seed {seed}: a placement on a day with a problem"
            );
            assert!(p.length >= 1);
        }
        assert!(c.cells.filled <= c.cells.total, "seed {seed}");
        for line in &c.overlapping {
            assert!(!line.rules.is_empty(), "seed {seed}: a line with no rule");
        }
        for (name, there) in [
            ("overlapping", !c.overlapping.is_empty()),
            ("leading", !c.leading.is_empty()),
            ("walks", !c.walks.is_empty()),
            ("stillNeeded", !c.still.needed.is_empty()),
            ("spread", !c.still.spread.is_empty()),
            ("whole", !c.whole.is_empty()),
            (
                "crowdedByElectives",
                c.overlapping.iter().any(|l| {
                    l.text.contains("Electives ·") && l.rules.contains(&Rule::PlaceCapacity)
                }),
            ),
            (
                "otherProgramNamed",
                c.overlapping.iter().any(|l| l.text.contains("in use by")),
            ),
        ] {
            if there {
                *reached.entry(name).or_default() += 1;
            }
        }
    }
    println!(
        "checks random weeks reached: {reached:?} ({checked_weeks} checked, {stopped} stopped at step 1)"
    );
    assert!(
        checked_weeks * 10 > seeds as usize * 9,
        "most random camps reach the checks"
    );
    if seeds >= 1000 {
        for code in [
            Rule::WeeklyMax.code(),
            Rule::OnceADay.code(),
            Rule::Eligibility.code(),
            Rule::GroupsAtOnce.code(),
            Rule::SameDivision.code(),
            Rule::PlaceCapacity.code(),
            Rule::Busy.code(),
            Rule::OffTime.code(),
            "overlapping",
            "leading",
            "walks",
            "stillNeeded",
            "spread",
            "whole",
            "crowdedByElectives",
            "otherProgramNamed",
        ] {
            assert!(
                reached.get(code).is_some_and(|n| *n >= 5),
                "the random weeks reach {code}"
            );
        }
    }
}
