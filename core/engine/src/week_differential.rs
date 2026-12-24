//! Convention point 5: the week build on typed ids against the build as it stood on text keys
//! ([`crate::week_reference`]), byte for byte: every ledger after every protocol step (in the
//! order its keys went in, with the lists and budgets the step cases don't write), what the
//! screen is told, and the whole answer with its rule checks. Every recorded week case, then
//! seeded random camps full of what the harness's own camps leave out: ids given twice, missing,
//! null, numbers, or holding "|"; blocks with no id; special days, trips and electives on the
//! grid; other programs; and runs that spend their work early. The test fails unless the random
//! camps reach each of these. Then what must hold without the old code: unplacing undoes placing.
//!
//! `DIFF_SEEDS` sets how many random camps (1,000 by default), `DIFF_FROM` the first seed.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_precision_loss
)]

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use serde_json::{Map, Value, json};

use crate::js::text;
use crate::random::Mulberry32;
use crate::read::read_setup;
use crate::steps::{self, RUN_WORK, Through};
use crate::week_options::can_place;
use crate::week_reference as old;
use crate::week_state::{Group, Id, WeekState};

pub(crate) mod floors;
mod tangled;

// ── What both builds hold ──────────────────────────────────────────────────

/// What a new build holds that its step case doesn't write.
fn more_of(st: &WeekState) -> Value {
    let b = &st.board;
    let cells = |slots: &[crate::week_state::Slot]| -> Vec<String> {
        slots.iter().map(|s| b.cell_text(s.cell)).collect()
    };
    let trades = |l: &crate::week_state::Ledger<_, crate::week_repair::Trade>| -> Vec<Value> {
        l.iter()
            .map(|(k, t)| {
                json!([
                    b.cell_text(k),
                    b.group_id(t.group),
                    b.act(t.act).id,
                    t.count
                ])
            })
            .collect()
    };
    let filling: Vec<bool> = st
        .open_slots
        .iter()
        .map(|s| st.to_fill.has(s.cell))
        .collect();
    json!({
        "open": cells(&st.open_slots), "free": cells(&st.free_slots), "filling": filling,
        "early": st.early_days.iter().map(|(k, l)| json!([b.act_group_text(k),
            l.iter().map(|d| b.day_number(*d)).collect::<Vec<_>>()])).collect::<Vec<_>>(),
        "traded": trades(&st.repairs.trade), "tradeOpen": trades(&st.search.trade_open),
        "repairWork": [st.repairs.work_per_pass, st.repairs.work_left, st.repairs.min_budget,
                       st.repairs.lift_budget],
        "searchWork": [st.search.work_left, st.search.looks_left],
        "dayWhy": st.search.day_why.ids().zip(st.search.day_why.rows())
            .filter_map(|(d, w)| Some((b.day_number(d), w.as_ref()?.code())))
            .collect::<BTreeMap<_, _>>(),
    })
}

/// The same of an old build.
fn more_of_old(st: &old::week_state::WeekState) -> Value {
    let cells = |slots: &[old::week_state::Slot]| -> Vec<String> {
        slots
            .iter()
            .map(old::week_state::WeekState::key_of)
            .collect()
    };
    let trades = |l: &crate::js::Ledger<old::week_repair::Trade>| -> Vec<Value> {
        l.iter()
            .map(|(k, t)| json!([k, t.group_id, t.activity_id, t.count]))
            .collect()
    };
    let to_fill = st.open_slot_by_key.as_ref();
    let filling: Vec<bool> = cells(&st.open_slots)
        .iter()
        .map(|k| to_fill.is_some_and(|m| m.has(k)))
        .collect();
    json!({
        "open": cells(&st.open_slots), "free": cells(&st.free_slots), "filling": filling,
        "early": st.early_days.iter().map(|(k, l)| json!([k, l])).collect::<Vec<_>>(),
        "traded": trades(&st.repairs.trade), "tradeOpen": trades(&st.search.trade_open),
        "repairWork": [st.repairs.work_per_pass, st.repairs.work_left, st.repairs.min_budget,
                       st.repairs.lift_budget],
        "searchWork": [st.search.work_left, st.search.looks_left],
        "dayWhy": st.search.day_why.iter().map(|(d, w)| (*d, *w)).collect::<BTreeMap<_, _>>(),
    })
}

/// Where two texts first part.
fn apart(a: &str, b: &str) -> String {
    let at = a.bytes().zip(b.bytes()).take_while(|(x, y)| x == y).count();
    let around = |s: &str| {
        String::from_utf8_lossy(&s.as_bytes()[at.saturating_sub(120)..(at + 120).min(s.len())])
            .into_owned()
    };
    format!("at {at}\n old {}\n new {}", around(a), around(b))
}

/// Whether two answers are the same text, or where they part.
fn same(what: &str, a: &Value, b: &Value) -> Result<(), String> {
    let (a, b) = (a.to_string(), b.to_string());
    if a == b {
        Ok(())
    } else {
        Err(format!("{what}: {}", apart(&a, &b)))
    }
}

/// One build on both, step by step: the ledgers as the step cases write them, and the rest.
fn compare_build(camp: &Value, run_work: u64, strict: bool) -> Result<(), String> {
    let Ok(model) = read_setup(camp) else {
        return Ok(());
    };
    let (mut a, mut b) = (Vec::new(), Vec::new());
    old::steps::build(&model, run_work, strict, false, &mut |step, st| {
        let state = old::steps::state(st, old_through(step));
        a.push(json!([step, state, more_of_old(st)]));
    });
    steps::build(&model, run_work, strict, false, &mut |step, st| {
        b.push(json!([step.name(), steps::state(st, step), more_of(st)]));
    });
    for (a, b) in a.iter().zip(&b) {
        same("a step", a, b)?;
    }
    same("the steps", &json!(a.len()), &json!(b.len()))
}

fn old_through(step: &str) -> old::steps::Through {
    match step {
        "2" => old::steps::Through::Fixed,
        "3" => old::steps::Through::Options,
        "8.10-8.18" => old::steps::Through::Search,
        _ => old::steps::Through::Place,
    }
}

/// The whole answer on both, rule checks included: it, or where they part.
fn compare_answer(camp: &Value, run_work: u64) -> Result<Value, String> {
    let whole = crate::week::generate_within(camp, run_work);
    let was = old::week::generate_within(camp, run_work);
    same("the answer", &was, &whole).map(|()| whole)
}

/// GEN-9.10: the activities as a build works with them, on both. The old build reads the new
/// ones, so nothing else would find these apart.
fn compare_acts(camp: &Value) -> Result<(), String> {
    let Ok(model) = read_setup(camp) else {
        return Ok(());
    };
    let was = old::sameness::acts_as_built(&model);
    let now = crate::sameness::acts_as_built(&model);
    same(
        "the activities",
        &json!(format!("{was:?}")),
        &json!(format!("{now:?}")),
    )
}

/// Everything there is to compare on one camp: the activities as built, each build, the steps of
/// the whole run (the build from an imported week too), what the screen is told, and the answer.
fn compare(camp: &Value, run_work: u64) -> Result<Value, String> {
    compare_acts(camp)?;
    compare_build(camp, run_work, false)?;
    compare_build(camp, run_work, true)?;
    let (a, b) = (
        old::steps::steps_within(camp, run_work),
        steps::steps_within(camp, run_work),
    );
    for (a, b) in a.iter().zip(&b) {
        same("a step of the run", a, b)?;
    }
    same("the run's steps", &json!(a.len()), &json!(b.len()))?;
    same(
        "what the screen is told",
        &Value::Array(old::steps::progress_of(camp)),
        &Value::Array(steps::progress_of(camp)),
    )?;
    compare_answer(camp, run_work)
}

/// Every recorded week case's camp: (id, camp).
fn recorded() -> Vec<(String, Value)> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../rulebook/cases/week");
    let mut files: Vec<_> = fs::read_dir(dir)
        .unwrap()
        .map(|f| f.unwrap().path())
        .collect();
    files.sort();
    let mut out = Vec::new();
    for file in files {
        let doc: Value = serde_json::from_str(&fs::read_to_string(file).unwrap()).unwrap();
        for case in doc["cases"].as_array().unwrap() {
            out.push((text(case.get("id")), case["camp"].clone()));
        }
    }
    out
}

// ── Random camps ───────────────────────────────────────────────────────────

struct Dice(Mulberry32);

impl Dice {
    fn below(&mut self, n: usize) -> usize {
        ((self.0.next_draw() * n as f64) as usize).min(n - 1)
    }
    fn chance(&mut self, p: f64) -> bool {
        self.0.next_draw() < p
    }
    fn pick(&mut self, from: &[Value]) -> Value {
        from[self.below(from.len())].clone()
    }
}

/// How a camp's ids are odd.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Odd {
    Plain,
    Twice,
    Bars,
    /// Digits and "true", some twice.
    Words,
    /// Left out, null, blank, or the words those read as in a key.
    Blank,
}

/// A record with its id, or with none.
fn with_id(id: &Value, mut rest: Value) -> Value {
    if id != "(none)" {
        rest["id"] = id.clone();
    }
    rest
}

fn pool(odd: Odd, letter: &str, n: usize) -> Vec<Value> {
    let mut ids: Vec<Value> = (0..n).map(|i| json!(format!("{letter}{i}"))).collect();
    let odd_ids: &[Value] = &match odd {
        Odd::Plain => vec![],
        Odd::Twice => vec![json!(format!("{letter}0")), json!(format!("{letter}1"))],
        Odd::Bars => vec![
            json!(format!("{letter}0|0")),
            json!(format!("{letter}0|1")),
            json!(format!("0|{letter}0")),
            json!(format!("{letter}1|x|y")),
            json!("|"),
        ],
        Odd::Words => ["1", "1", "2", "2", "true"].map(|t| json!(t)).to_vec(),
        Odd::Blank => vec![],
    };
    let from = ids
        .len()
        .saturating_sub(odd_ids.len().min(ids.len() / 2 + 1));
    for (id, odd) in ids[from..].iter_mut().zip(odd_ids) {
        *id = odd.clone();
    }
    ids
}

/// A wide camp's ids: any number of them odd, "|"s set so keys of different things read the same
/// (group `g0` at block `0|b0` and group `g0|0` at block `b0` are both `g0|0|0|b0` on day 0).
fn wide_pool(d: &mut Dice, odd: Odd, letter: &str, n: usize) -> Vec<Value> {
    let mut odd_ids: Vec<Value> = match odd {
        Odd::Bars => [
            "L0|0", "L0|1", "0|L0", "1|L0", "0|0|L0", "L0|0|0", "L0|0|b0", "L0|a0", "0|a0",
            "L1|x|y", "L0|", "|L0", "|", "||", "0", "1",
        ]
        .iter()
        .map(|t| json!(t.replace('L', letter)))
        .collect(),
        Odd::Blank => vec![
            Value::Null,
            json!("null"),
            json!("(none)"),
            json!("undefined"),
            json!(""),
        ],
        _ => return pool(odd, letter, n),
    };
    let mut ids = pool(Odd::Plain, letter, n);
    // The first plain id stays, for the odd ones to read like.
    for id in ids.iter_mut().skip(1) {
        if !odd_ids.is_empty() && d.chance(0.6) {
            *id = odd_ids.swap_remove(d.below(odd_ids.len()));
        }
    }
    ids
}

const TIMES: [(&str, &str); 7] = [
    ("09:00", "10:00"),
    ("10:00", "11:00"),
    ("10:30", "11:30"),
    ("11:30", "12:30"),
    ("12:00", "13:00"),
    ("13:00", "14:00"),
    ("14:00", "15:00"),
];

/// A random camp, small enough to build fast and tight enough to need every step. Half are small,
/// with a few odd ids each; half are wider, with more groups, activities, lengths and odd ids.
/// Each half reaches what the other misses: only small ones have found the two builds apart
/// ([`FOUND`]).
#[allow(clippy::too_many_lines)]
fn random_camp(seed: u32) -> (Value, Odd) {
    let wide = seed / 4 % 2 == 1;
    let mut d = Dice(Mulberry32::new(seed));
    let odds = [
        Odd::Plain,
        Odd::Twice,
        Odd::Bars,
        Odd::Words,
        Odd::Bars,
        Odd::Blank,
    ];
    let odds = if wide { &odds[..] } else { &odds[..4] };
    let odd = odds[seed as usize % odds.len()];
    // One in three is an empty week where most groups have an activity of their own and all want
    // the first, which takes one group at a time: what the repairs, the moves between days and the
    // last resort are for.
    let scarce = d.chance(0.33);
    let (days_n, blocks_n) = (
        1 + d.below(if scarce { 2 } else { 4 }),
        if scarce { 1 } else { 2 } + d.below(4),
    );
    let (groups_n, acts_n) = match (wide, scarce) {
        (true, true) => (2 + d.below(5), 2 + d.below(7)),
        (true, false) => (1 + d.below(6), 2 + d.below(7)),
        (false, true) => (2 + d.below(3), 2 + d.below(4)),
        (false, false) => (1 + d.below(4), 2 + d.below(6)),
    };
    let ids = |d: &mut Dice, letter, n| {
        if wide {
            wide_pool(d, odd, letter, n)
        } else {
            pool(odd, letter, n)
        }
    };
    let mut group_ids = ids(&mut d, "g", groups_n);
    let mut block_ids = ids(&mut d, "b", blocks_n);
    let mut act_ids = ids(&mut d, "a", acts_n);
    let place_ids = ids(&mut d, "p", 3);
    // Which kinds of id are odd varies, so an odd one also meets plain ones.
    for (ids, letter) in [
        (&mut group_ids, "g"),
        (&mut block_ids, "b"),
        (&mut act_ids, "a"),
    ] {
        if d.chance(0.3) {
            let n = ids.len();
            *ids = pool(Odd::Plain, letter, n);
        }
    }
    let divisions = [
        json!("d1"),
        json!("d2"),
        Value::Null,
        json!("1"),
        json!("null"),
    ];
    let divisions = &divisions[..if odd == Odd::Words { 5 } else { 3 }];
    let dates: Vec<Value> = (0..days_n)
        .map(|i| json!(format!("2026-07-{:02}", 6 + i)))
        .collect();

    let groups: Vec<Value> = group_ids
        .iter()
        .enumerate()
        .map(|(i, id)| {
            let availability = ["AllDay", "AllDay", "AllDay", "MorningOnly", "AfternoonOnly"];
            with_id(
                id,
                json!({ "name": format!("Bunk {i}"), "division": d.pick(divisions),
                    "availability": availability[d.below(5)], "sortOrder": d.below(3) }),
            )
        })
        .collect();
    let mut frame_groups = group_ids.clone();
    if d.chance(0.2) {
        frame_groups.push(json!("stray"));
    }
    if odd == Odd::Words && d.chance(0.5) {
        frame_groups.push(d.pick(&[
            Value::Null,
            json!("null"),
            json!("(none)"),
            json!("undefined"),
        ]));
    }
    let mut frame_blocks = block_ids.clone();
    if odd == Odd::Words {
        let at = d.below(frame_blocks.len());
        frame_blocks[at] = d.pick(&[Value::Null, json!("(none)"), json!("undefined"), json!("1")]);
    }

    let areas = [Value::Null, json!("North"), json!("South")];
    let locations: Vec<Value> = place_ids
        .iter()
        .take(2 + d.below(2))
        .map(|id| {
            with_id(
                id,
                json!({ "name": "Place", "groupsThatFit": 1 + d.below(3), "area": d.pick(&areas) }),
            )
        })
        .collect();
    let tight = !scarce && d.chance(0.5);
    let activities: Vec<Value> = act_ids
        .iter()
        .enumerate()
        .map(|(i, id)| {
            let mut location = if d.chance(0.6) { d.pick(&place_ids) } else { Value::Null };
            // A link may hold the record itself (GEN-1.13).
            if odd == Odd::Blank && d.chance(0.2) {
                location = json!({ "id": location });
            }
            let lengths = [1, 1, 1, 2, 2, 3, 4, 2, 4];
            let mut off = Vec::new();
            if d.chance(0.25) {
                for n in 0..=d.below(2) {
                    off.push(json!({ "id": format!("o{n}"), "timeBlock": d.pick(&block_ids),
                                     "day": (["Monday", "Tuesday", "Wednesday"][d.below(3)]) }));
                }
            }
            let early = d.chance(0.3);
            with_id(id, json!({
                "name": format!("Act {i}"), "location": location,
                "length": lengths[d.below(match (wide, tight) {
                    (true, _) => 9,
                    (false, true) => 6,
                    (false, false) => 4,
                })],
                "timesPerWeekMin": if scarce && i == 0 { 1 } else { d.below(if tight { 4 } else { 2 }) },
                "timesPerWeekMax": ([json!(1), json!(2), json!(3), json!(0), Value::Null][d.below(5)]),
                "groupsAtOnce": 1 + d.below(if scarce { 1 } else { 3 }), "noGroupLimit": d.chance(0.15),
                "sameDivisionOnly": d.chance(0.2),
                "priority": if d.chance(0.5) { "High" } else { "Low" },
                "earlyWeekCount": if early { json!(1 + d.below(2)) } else { Value::Null },
                "earlyWeekByDay": if early { json!("Tuesday") } else { Value::Null },
                "offTimes": off, "sortOrder": d.below(4),
            }))
        })
        .collect();
    let mut eligibilities = Vec::new();
    for (i, a) in act_ids.iter().enumerate() {
        if d.chance(if scarce && i > 0 { 0.9 } else { 0.3 }) {
            let whom = if d.chance(0.6) {
                json!({ "id": format!("e{i}"), "activity": a, "group": d.pick(&group_ids) })
            } else {
                json!({ "id": format!("e{i}"), "activity": a, "division": d.pick(divisions) })
            };
            eligibilities.push(whom);
        }
    }

    let set_time = |d: &mut Dice, id: &str| {
        let location = if d.chance(0.7) {
            d.pick(&place_ids)
        } else {
            Value::Null
        };
        json!({ "id": id, "name": id, "location": location })
    };
    let (fixed, recurring) = (set_time(&mut d, "f0"), set_time(&mut d, "r0"));
    let mut items: Vec<Value> = act_ids
        .iter()
        .map(|id| with_id(id, json!({ "kind": "A", "name": "Kept" })))
        .collect();
    items.push(json!({ "kind": "A", "id": "gone", "name": "Gone" }));
    items.push(json!({ "kind": "F", "id": "f0", "name": "Flag" }));
    items.push(json!({ "kind": "R", "id": "r0", "name": "Lunch" }));
    items.push(json!({ "kind": "E", "id": "e-set", "name": "Chugim", "placed": true }));
    items.push(json!({ "kind": "T", "id": "t0", "name": "Trip" }));
    items.push(json!({ "kind": "S", "id": "s0", "name": "Special" }));
    let fill = if scarce {
        0.0
    } else {
        [0.1, 0.35, 0.6][d.below(3)]
    };
    let mut days = Vec::new();
    for date in &dates {
        let step = if d.chance(0.5) { 1 } else { 2 };
        let from = d.below(2);
        let mut own_blocks: Vec<Value> = frame_blocks.clone();
        if odd == Odd::Twice && d.chance(0.6) {
            own_blocks.push(own_blocks[0].clone());
        }
        let blocks: Vec<Value> = own_blocks
            .iter()
            .enumerate()
            .map(|(i, id)| {
                let (start, end) = TIMES[(from + i * step) % TIMES.len()];
                with_id(
                    id,
                    json!({ "name": "Block", "startTime": start, "endTime": end }),
                )
            })
            .collect();
        let here: Vec<&Value> = frame_groups.iter().filter(|_| d.chance(0.9)).collect();
        let rows: Vec<Value> = here
            .iter()
            .map(|_| {
                let mut row = Vec::new();
                for b in 0..blocks.len() {
                    row.push(if b > 0 && d.chance(fill * 0.4) {
                        "^".to_owned()
                    } else if d.chance(fill) {
                        (1 + d.below(items.len())).to_string()
                    } else {
                        String::new()
                    });
                }
                Value::from(row.join(","))
            })
            .collect();
        let named: Vec<Value> = here
            .iter()
            .map(|id| with_id(id, json!({ "name": "Bunk" })))
            .collect();
        days.push(
            json!({ "dateValue": date, "blocks": blocks, "groups": named, "items": items,
                          "rows": rows }),
        );
    }

    let mut locks = Vec::new();
    for _ in 0..d.below(5) {
        locks.push(
            json!({ "date": d.pick(&dates), "groupId": d.pick(&frame_groups),
                           "blockId": d.pick(&frame_blocks) }),
        );
    }
    // Any number above 0 may come (`to_number`), so some camps are sent half a group more.
    let half = if seed.is_multiple_of(7) { 0.5 } else { 0.0 };
    let others_send = |n: usize| crate::js::num(1.0 + n as f64 + half);
    let mut others = Vec::new();
    for _ in 0..d.below(3) {
        let (start, end) = TIMES[d.below(TIMES.len())];
        others.push(
            json!({ "date": d.pick(&dates), "startTime": start, "endTime": end,
                            "groups": others_send(d.below(2)), "locationId": d.pick(&place_ids),
                            "activityId": d.pick(&act_ids), "names": ["Other"] }),
        );
    }
    let offerings: Vec<Value> = act_ids
        .iter()
        .take(3)
        .map(|a| json!({ "electiveSet": "e-set", "activity": a, "proposed": d.chance(0.2) }))
        .collect();
    let mut camp = Map::new();
    if d.chance(0.6) {
        let by_division: Vec<Value> = divisions
            .iter()
            .map(|v| {
                let own: Vec<&Value> = groups.iter().filter(|g| g["division"] == *v).collect();
                json!({ "division": { "id": v, "noDivision": v.is_null() }, "groups": own })
            })
            .collect();
        camp.insert("programs".into(), json!([{ "divisions": by_division }]));
    }
    if d.chance(0.45) {
        // Last year's week, over the same frames: most of its cells filled.
        let mut imported = days.clone();
        for day in &mut imported {
            let wide = day["blocks"].as_array().unwrap().len();
            for row in day["rows"].as_array_mut().unwrap() {
                let cells: Vec<String> = (0..wide)
                    .map(|_| (1 + d.below(act_ids.len() + 1)).to_string())
                    .collect();
                *row = Value::from(cells.join(","));
            }
        }
        camp.insert("imported".into(), Value::Array(imported));
        camp.insert("importedName".into(), json!("Last year"));
    }
    if d.chance(0.2) {
        camp.insert("replacedDates".into(), json!([d.pick(&dates)]));
    }
    if d.chance(0.1) {
        camp.insert(
            "weekExceptions".into(),
            json!([{ "id": "x", "week": "w", "activity": d.pick(&act_ids) }]),
        );
    }
    let parts = ["Morning", "Morning", "Afternoon"];
    let time_blocks: Vec<Value> = block_ids
        .iter()
        .map(|id| with_id(id, json!({ "partOfDay": parts[d.below(3)] })))
        .collect();
    for (k, v) in [
        ("programId", json!("p")),
        ("weekId", json!("w")),
        ("option", json!(1 + d.below(3))),
        (
            "mode",
            json!(if d.chance(0.3) { "fillOpen" } else { "full" }),
        ),
        ("firstDay", json!(1)),
        ("groups", Value::Array(groups)),
        ("timeBlocks", Value::Array(time_blocks)),
        ("activities", Value::Array(activities)),
        ("eligibilities", Value::Array(eligibilities)),
        ("locations", Value::Array(locations)),
        ("fixedActivities", json!([fixed])),
        ("recurringActivities", json!([recurring])),
        ("electiveOfferings", Value::Array(offerings)),
        ("otherPrograms", Value::Array(others)),
        ("locks", Value::Array(locks)),
        ("days", Value::Array(days)),
    ] {
        camp.insert(k.into(), v);
    }
    (Value::Object(camp), odd)
}

fn env(name: &str, default: u32) -> u32 {
    std::env::var(name)
        .ok()
        .and_then(|n| n.parse().ok())
        .unwrap_or(default)
}

/// What a random camp reached, by name.
fn reached(camp: &Value, odd: Odd, week: &Value, work: u64, seen: &mut BTreeMap<String, u32>) {
    let mut note = |name: String| *seen.entry(name).or_insert(0) += 1;
    note(format!("ids {odd:?}"));
    if week["ok"] != true {
        note("stopped at step 1".into());
        return;
    }
    if work != RUN_WORK {
        note("little work".into());
    }
    for c in week["openCells"].as_array().unwrap() {
        note(format!("open {}", text(c.get("why"))));
    }
    for m in week["moved"].as_array().unwrap() {
        note(format!("moved {}", text(m.get("why"))));
    }
    note(format!("floor {}", text(week["floor"].get("used"))));
    if camp.get("replacedDates").is_some() {
        note("a special day".into());
    }
    let of = |list: &str| camp[list].as_array().unwrap();
    if (of("groups").len(), of("activities").len()) == (6, 8) {
        note("6 groups, 8 activities".into());
    }
    let model = read_setup(camp).unwrap();
    steps::build(&model, work, false, false, &mut |_, st| {
        match steps::state(st, Through::Fixed)["keptCells"].as_array() {
            Some(kept) if st.rule_checks == 0 => {
                for k in kept {
                    note(format!("kept {}", &text(k.get(1))[..1]));
                }
            }
            _ => {}
        }
        for (name, there) in [
            ("elective divisions", !st.elective_divisions.is_empty()),
            ("busy then", !st.busy_then.is_empty()),
            ("away", !st.away.is_empty()),
            ("locked Open", !st.locked_open.is_empty()),
            ("span tails", !st.span_tails.is_empty()),
            (
                "4 blocks long",
                st.assigned.iter().any(|(_, a)| st.board.length(*a) == 4),
            ),
            ("early days", !st.early_days.is_empty()),
            ("left for never blank", st.left_for_never_blank),
            ("a repair's trade", !st.repairs.trade.is_empty()),
            ("a last resort's trade", !st.search.trade_open.is_empty()),
        ] {
            if there {
                note(name.into());
            }
        }
    });
}

const MUST_REACH: [&str; 38] = [
    "ids Plain",
    "ids Twice",
    "ids Bars",
    "ids Words",
    "ids Blank",
    "little work",
    "open budget",
    "open trade",
    "open overlap",
    "open noneFor",
    "open offTime",
    "open length",
    "open searched",
    "open minCost",
    "moved fill",
    "moved minimum",
    "floor none",
    "floor first",
    "floor seeded",
    "a special day",
    "kept A",
    "kept F",
    "kept R",
    "kept E",
    "kept T",
    "kept S",
    "elective divisions",
    "busy then",
    "away",
    "locked Open",
    "span tails",
    "early days",
    "left for never blank",
    "a last resort's trade",
    "a repair's trade",
    "open full",
    "6 groups, 8 activities",
    "4 blocks long",
];

// ── The tests ──────────────────────────────────────────────────────────────

/// Every recorded week case, each step of its build. Its steps, pauses and answer as JavaScript
/// gives them are the rulebook's own test (`tests/rulebook.rs`). The few biggest, most of the old
/// build's time, wait for `DIFF_FULL=1`, which also compares everything else on every case.
#[test]
fn every_recorded_week_is_the_same_on_both() {
    const BIG: u64 = 250_000;
    let full = env("DIFF_FULL", 0) > 0;
    let (mut compared, mut left_out, mut differ) = (0, 0, Vec::new());
    for (id, camp) in recorded() {
        let checks = crate::week::generate(&camp)["ruleChecks"].as_u64();
        let found = if full {
            compare(&camp, RUN_WORK).map(|_| ())
        } else if checks.is_some_and(|n| n > BIG) {
            left_out += 1;
            continue;
        } else {
            compare_build(&camp, RUN_WORK, false)
        };
        compared += 1;
        if let Err(why) = found {
            differ.push(format!("{id}: {why}"));
        }
    }
    println!("{compared} compared, {left_out} left for DIFF_FULL");
    assert!(compared > 380, "{compared}");
    assert!(differ.is_empty(), "{}\n{}", differ.len(), differ.join("\n"));
}

/// Seeds only a long run reaches, always compared. Two once found the two builds apart: a cell's
/// key naming another day's slot, and a repair lifting two multi-block placements at once. Four
/// reach what few camps do in a repair's chain: an activity its group can't have, whose id names one
/// it can; a multi-block placement with a held cell; one that
/// starts in a kept cell; a peer's cell whose key names another slot.
const FOUND: [u32; 6] = [108_251, 113_426, 4945, 4142, 2657, 23_402];

/// Seeded random camps, everything compared.
#[test]
fn random_weeks_are_the_same_on_both() {
    let (from, count) = (env("DIFF_FROM", 1), env("DIFF_SEEDS", 1000));
    // Every other camp on each of two threads (the shared Mac's limit).
    let run = |first: u32| {
        let mut seen = BTreeMap::new();
        let mut differ = Vec::new();
        let seeds = (from..from + count).chain(FOUND);
        for seed in seeds.filter(|seed| seed % 2 == first) {
            let (camp, odd) = random_camp(seed);
            // One run in five has little work to spend, so it stops somewhere on the way
            // (GEN-8.8).
            let work = if seed % 5 == 0 {
                u64::from(seed % 900)
            } else {
                RUN_WORK
            };
            match compare(&camp, work) {
                Ok(week) => reached(&camp, odd, &week, work, &mut seen),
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
    let few = differ
        .iter()
        .take(5)
        .cloned()
        .collect::<Vec<_>>()
        .join("\n");
    assert!(differ.is_empty(), "{} differ\n{few}", differ.len());
    if count >= 1000 {
        let missed: Vec<_> = MUST_REACH
            .iter()
            .filter(|r| !seen.contains_key(**r))
            .collect();
        assert!(missed.is_empty(), "never reached: {missed:?}");
    }
}

/// GEN-8.8, 8.17: wherever the run's work runs out, both builds stop at the same step and say the
/// same of it. Three small camps whose days the search proves, fills and gives up on, built with
/// every amount of work from none to all they need.
#[test]
fn running_out_of_work_anywhere_is_the_same_on_both() {
    for (seed, needs) in [(674, 1021), (3056, 779), (5968, 1040)] {
        let (camp, _) = random_camp(seed);
        let mut used = 0;
        steps::build(
            &read_setup(&camp).unwrap(),
            RUN_WORK,
            false,
            false,
            &mut |_, st| used = st.rule_checks + st.looks_used,
        );
        assert_eq!(used, needs, "seed {seed}");
        for work in 0..=used + 1 {
            let same = compare_build(&camp, work, false);
            assert_eq!(same, Ok(()), "seed {seed}, work {work}");
        }
    }
}

/// Everything the state holds but the work it counts, without the lists an unplace leaves empty.
fn held(st: &WeekState) -> Value {
    let mut state = steps::state(st, Through::Fixed);
    state["ruleChecks"] = Value::Null;
    for ledger in ["placeUsage", "activityUsers"] {
        let rows = state[ledger].as_array_mut().unwrap();
        rows.retain(|row| row[1].as_array().is_some_and(|l| !l.is_empty()));
    }
    json!([state, more_of(st)])
}

/// Placing an activity anywhere it may go and taking it out again leaves every ledger as it was,
/// its order too, with odd ids and without.
#[test]
fn unplacing_undoes_placing() {
    let mut placed = 0;
    for seed in 1..=120 {
        let (camp, _) = random_camp(seed);
        let Ok(model) = read_setup(&camp) else {
            continue;
        };
        steps::build(&model, RUN_WORK, false, false, &mut |step, st| {
            if !matches!(step, Through::Options | Through::Place) {
                return;
            }
            let mut st = st.clone();
            for s in st.free_slots.clone() {
                for a in st.board.acts() {
                    if st.assigned.has(s.cell) || !can_place(&mut st, a, s.group, s.period) {
                        continue;
                    }
                    let before = held(&st);
                    st.place(a, s.group, s.period);
                    assert_ne!(before, held(&st));
                    st.unplace(a, s.group, s.period);
                    assert_eq!(before, held(&st), "seed {seed}");
                    placed += 1;
                }
            }
        });
    }
    assert!(placed > 1000, "{placed}");
}

/// The board answers for the camp's own ids: each group of the grid by its place in the build's
/// order, each day by its number.
#[test]
fn the_board_numbers_the_grid_in_its_order() {
    for seed in 1..=60 {
        let (camp, _) = random_camp(seed);
        let Ok(model) = read_setup(&camp) else {
            continue;
        };
        let st = WeekState::new(&model);
        for (i, id) in model.group_ids.iter().enumerate() {
            assert_eq!(st.board.group_id(Group::new(i)), id);
        }
        for (d, day) in st.board.week_days().zip(&model.days) {
            assert_eq!(st.board.day_number(d), day.index);
            assert_eq!(st.board.periods_of(d).len(), day.blocks.len());
        }
    }
}

/// A pair belongs to each group its key starts with, as the old build read it: with a "|" in an
/// id, "g0|0|a" is group "g0"'s as well as group "g0|0"'s.
#[test]
fn a_pair_is_of_each_group_its_key_starts_with() {
    let mut of_another = 0;
    for seed in 1..=200 {
        let (camp, _) = random_camp(seed);
        let Ok(model) = read_setup(&camp) else {
            continue;
        };
        let board = WeekState::new(&model).board;
        for own in board.grid_groups() {
            for a in board.acts() {
                let k = board.group_act(own, a);
                let key = board.group_act_text(k);
                for g in board.grid_groups() {
                    let is = key.starts_with(&format!("{}|", text(Some(board.group_id(g)))));
                    assert_eq!(board.is_of_group(k, g), is, "{key}");
                    of_another += u32::from(is && board.group_id(g) != board.group_id(own));
                }
            }
        }
    }
    assert!(of_another > 0);
}

/// Every random camp is one the door lets in: its ids are text or left out (GEN-1.13).
#[test]
fn the_door_lets_every_random_camp_in() {
    for seed in 1..=400 {
        let request = json!({ "call": "readSetup", "camp": random_camp(seed).0 });
        let said = crate::answer(&request.to_string());
        assert!(said.starts_with(r#"{"answer":"#), "seed {seed}: {said}");
    }
}
