//! Seeded random camps full of what the harness's own camps leave out: ids given twice, missing,
//! null, numbers, or holding "|"; blocks with no id; special days, trips and electives on the
//! grid; other programs.

use serde_json::{Map, Value, json};

use super::apart::apart;
use crate::random::Mulberry32;

pub(super) struct Dice(pub(super) Mulberry32);

impl Dice {
    pub(super) fn below(&mut self, n: usize) -> usize {
        ((self.0.next_draw() * n as f64) as usize).min(n - 1)
    }
    pub(super) fn chance(&mut self, p: f64) -> bool {
        self.0.next_draw() < p
    }
    pub(super) fn pick(&mut self, from: &[Value]) -> Value {
        from[self.below(from.len())].clone()
    }
}

/// How a camp's ids are odd.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(super) enum Odd {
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
        Odd::Plain | Odd::Twice | Odd::Words => return pool(odd, letter, n),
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

/// [`odd_camp`], its ids ones the door takes.
pub(super) fn random_camp(seed: u32) -> (Value, Odd) {
    let (camp, odd) = odd_camp(seed);
    (apart(&camp), odd)
}

/// A random camp, small enough to build fast and tight enough to need every step. Half are small,
/// with a few odd ids each; half are wider, with more groups, activities, lengths and odd ids.
/// Each half reaches what the other misses ([`super::FOUND`]'s are all small).
#[allow(clippy::too_many_lines)]
pub(super) fn odd_camp(seed: u32) -> (Value, Odd) {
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
