//! Camps whose keys tangle: groups and blocks with a "|" in their ids, so that a cell's key names
//! another cell too, together with activities of two and three blocks. The other random camps
//! ([`super::random_camp`]) seldom have all of it at once, and only then does a repair's chain meet
//! two placements laid over one another.
//!
//! `TANGLED_SEEDS` sets how many camps to compare from seed `TANGLED_FROM`, instead of the first
//! 1,000 [`Kind::Loose`], 1,000 [`Kind::Dense`] and 10,000 [`Kind::Tight`] ones.

use serde_json::{Value, json};

use super::{Dice, compare, compare_build, env};
use crate::random::Mulberry32;
use crate::steps::RUN_WORK;

/// Camps the two builds once came apart on. The first three: a chain lifted a multi-block placement
/// that doesn't cover the cell it needs. The next two: it refilled a cell of the session it had
/// just placed. The last never differed: it catches a move that owes the lifted session to the
/// group the cell's key reads back as.
const FOUND: &str = include_str!("found.json");

/// How tangled a camp is, by its seed.
#[derive(Clone, Copy, PartialEq)]
enum Kind {
    /// Up to 4 groups and 6 blocks, some of their ids alike.
    Loose,
    /// Seeds from 1,000,000: 2 or 3 groups and 4 to 6 blocks, most alike.
    Dense,
    /// Seeds from 2,000,000: 2 groups and 7 blocks, all alike, on an empty week of long
    /// activities with minimums, as in [`FOUND`]: of these, about one in 600 shows the first
    /// mistake there and one in 5,000 the second.
    Tight,
}

const DENSE: u32 = 1_000_000;
const TIGHT: u32 = 2_000_000;

impl Kind {
    fn of(seed: u32) -> Self {
        match seed {
            0..DENSE => Self::Loose,
            DENSE..TIGHT => Self::Dense,
            _ => Self::Tight,
        }
    }
}

/// `n` of these ids, in any order.
fn draw(d: &mut Dice, mut ids: Vec<Value>, n: usize) -> Vec<Value> {
    let n = n.min(ids.len());
    (0..n)
        .map(|_| ids.swap_remove(d.below(ids.len())))
        .collect()
}

pub(super) fn tangled_camp(seed: u32) -> Value {
    let kind = Kind::of(seed);
    let tight = kind == Kind::Tight;
    let mut d = Dice(Mulberry32::new(seed ^ 0x5bd1_e995));
    let (groups, blocks): (&[&str], &[&str]) = match kind {
        Kind::Loose => (
            &["g0", "g0|0", "g0|1", "g0|0|0", "g1"],
            &["b0", "b1", "0|b0", "0|b1", "0|0|b0", "1|b0", "b2"],
        ),
        Kind::Dense => (
            &["g0", "g0|0", "g0", "g0|0|0"],
            &["b0", "b1", "0|b0", "0|b1", "b2", "0|b2"],
        ),
        Kind::Tight => (
            &["g0", "g0|0"],
            &["b0", "b1", "0|b0", "0|b1", "0|0|b0", "b2", "0|b2"],
        ),
    };
    let ids = |from: &[&str]| from.iter().map(|id| json!(id)).collect::<Vec<_>>();
    let (groups_n, blocks_n) = match kind {
        Kind::Loose => (1 + d.below(4), 2 + d.below(5)),
        Kind::Dense => (2 + d.below(2), 4 + d.below(3)),
        Kind::Tight => (2, 7),
    };
    let groups = draw(&mut d, ids(groups), groups_n);
    let blocks = draw(&mut d, ids(blocks), blocks_n);

    let acts_n = if tight {
        3 + d.below(3)
    } else {
        2 + d.below(5)
    };
    let mut act_ids: Vec<Value> = (0..acts_n).map(|i| json!(format!("a{i}"))).collect();
    if d.chance(if tight { 0.1 } else { 0.35 }) {
        let i = d.below(acts_n);
        act_ids[i] = json!("a0");
    }
    if d.chance(0.15) {
        let i = d.below(acts_n);
        act_ids[i] = json!("0|b0");
    }
    let lengths = match kind {
        Kind::Loose => [1, 1, 1, 2, 2, 3],
        Kind::Dense => [1, 1, 2, 2, 3, 2],
        Kind::Tight => [1, 2, 2, 2, 3, 3],
    };
    let activities: Vec<Value> = act_ids
        .iter()
        .enumerate()
        .map(|(i, id)| {
            let length = lengths[d.below(6)];
            let min = match kind {
                Kind::Loose => d.below(4),
                Kind::Dense => 1 + d.below(3),
                // Something to give up, and the long ones to give it up for.
                Kind::Tight if length == 1 => 0,
                Kind::Tight => 1 + d.below(2),
            };
            let max = if tight {
                Value::Null
            } else {
                [Value::Null, Value::Null, json!(1), json!(2), json!(3)][d.below(5)].clone()
            };
            json!({ "id": id, "name": format!("A{i}"), "location": null, "length": length,
                "timesPerWeekMin": min, "timesPerWeekMax": max,
                "groupsAtOnce": 1 + d.below(3),
                "noGroupLimit": tight || d.chance(0.3),
                "priority": if d.chance(0.5) { "High" } else { "Low" }, "sortOrder": d.below(4) })
        })
        .collect();
    let mut eligibilities = Vec::new();
    for (i, a) in act_ids.iter().enumerate() {
        if d.chance(if tight { 0.05 } else { 0.3 }) {
            let group = d.pick(&groups);
            eligibilities.push(json!({ "id": format!("e{i}"), "activity": a, "group": group }));
        }
    }

    let fill = if tight {
        0.0
    } else {
        [0.0, 0.0, 0.15, 0.3][d.below(4)]
    };
    let items: Vec<Value> = act_ids
        .iter()
        .map(|a| json!({ "kind": "A", "id": a, "name": "Kept" }))
        .collect();
    let named: Vec<Value> = groups
        .iter()
        .map(|g| json!({ "id": g, "name": "Bunk" }))
        .collect();
    let days: Vec<Value> = (0..=d.below(if tight { 2 } else { 3 }))
        .map(|n| {
            let own = if d.chance(0.5) {
                draw(&mut d, blocks.clone(), blocks.len())
            } else {
                blocks.clone()
            };
            let frame: Vec<Value> = own
                .iter()
                .enumerate()
                .map(|(i, id)| {
                    json!({ "id": id, "name": "B", "startTime": format!("{:02}:00", 8 + i),
                            "endTime": format!("{:02}:00", 9 + i) })
                })
                .collect();
            let mut cell = |b: usize| {
                if b > 0 && d.chance(fill * 0.4) {
                    "^".to_owned()
                } else if d.chance(fill) {
                    (1 + d.below(items.len())).to_string()
                } else {
                    String::new()
                }
            };
            let rows: Vec<String> = groups
                .iter()
                .map(|_| {
                    (0..frame.len())
                        .map(&mut cell)
                        .collect::<Vec<_>>()
                        .join(",")
                })
                .collect();
            json!({ "dateValue": format!("2026-07-{:02}", 6 + n), "blocks": frame,
                    "groups": named, "items": items, "rows": rows })
        })
        .collect();
    let bunks: Vec<Value> = groups
        .iter()
        .enumerate()
        .map(|(i, g)| {
            json!({ "id": g, "name": format!("Bunk {i}"), "availability": "AllDay",
                    "sortOrder": d.below(3) })
        })
        .collect();
    let time_blocks: Vec<Value> = blocks
        .iter()
        .map(|b| json!({ "id": b, "partOfDay": "Morning" }))
        .collect();
    json!({ "programId": "p", "weekId": "w", "option": 1, "mode": "full", "firstDay": 1,
        "groups": bunks, "timeBlocks": time_blocks, "activities": activities,
        "eligibilities": eligibilities, "locations": [], "days": days })
}

#[test]
fn camps_found_before_are_the_same_on_both() {
    let camps: Vec<Value> = serde_json::from_str(FOUND).unwrap();
    assert_eq!(camps.len(), 6);
    for (i, camp) in camps.iter().enumerate() {
        assert_eq!(compare(camp, RUN_WORK).err(), None, "camp {i}");
    }
}

/// Every step of both builds of each camp, lenient and strict (GEN-8.4); everything there is to
/// compare on one in ten.
#[test]
fn tangled_weeks_are_the_same_on_both() {
    let count = env("TANGLED_SEEDS", 0);
    let from = env("TANGLED_FROM", 1);
    let seeds: Vec<u32> = if count > 0 {
        (from..from + count).collect()
    } else {
        (1..=1000)
            .chain(DENSE..DENSE + 1000)
            .chain(TIGHT..TIGHT + 10_000)
            .collect()
    };
    // Every other camp on each of two threads (the shared Mac's limit).
    let run = |first: u32| -> Vec<String> {
        seeds
            .iter()
            .filter(|&seed| seed % 2 == first)
            .filter_map(|&seed| {
                let camp = tangled_camp(seed);
                let same = if seed / 2 % 10 == 0 {
                    compare(&camp, RUN_WORK).map(|_| ())
                } else {
                    compare_build(&camp, RUN_WORK, false)
                        .and_then(|()| compare_build(&camp, RUN_WORK, true))
                };
                same.err().map(|why| format!("seed {seed}: {why}"))
            })
            .collect()
    };
    let differ = std::thread::scope(|s| {
        let half = s.spawn(|| run(1));
        let mut differ = run(0);
        differ.extend(half.join().unwrap());
        differ
    });
    println!("{} compared, {} differ", seeds.len(), differ.len());
    let few: Vec<&str> = differ.iter().take(5).map(String::as_str).collect();
    assert!(
        differ.is_empty(),
        "{} differ\n{}",
        differ.len(),
        few.join("\n")
    );
}
