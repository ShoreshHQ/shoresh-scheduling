//! What must hold of every week built, checked on camps nobody chose: every recorded week case, the
//! seeded random camps ([`camps`]), camps whose keys tangle ([`tangled`]) and camps with a week
//! imported over them ([`floors`]), many with little work to spend. The rules are [`rules`]'s: the
//! director's cells stay, no limit is broken, every Open cell says why, the ledgers agree with the
//! cells, the floor and the screen's bar say what is so, and the same camp gives the same week.
//! These prove rules, not that a week is the one it was: which week a camp gets is held by the
//! rulebook (`tests/rulebook.rs`), its run cases among it. The tests fail unless the random camps
//! reach every odd thing they are for.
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

use serde_json::{Value, json};

use crate::js::text;
use crate::read::read_setup;
use crate::steps;
use crate::week_options::can_place;
use crate::week_run::{self, RUN_WORK, Through};
use crate::week_state::{Group, Id, WeekState};

mod apart;
mod camps;
pub(crate) mod floors;
mod rules;
mod tangled;

use apart::apart;
use camps::{Odd, odd_camp, random_camp};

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
            .filter_map(|(d, w)| Some((b.day_number(d), format!("{:?}", w.as_ref()?))))
            .collect::<BTreeMap<_, _>>(),
    })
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
    week_run::build(&model, work, false, None, &mut |_, st| {
        match steps::state(st, Through::Fixed)["keptCells"].as_array() {
            Some(kept) if st.rule_checks == 0 => {
                for k in kept {
                    let item = text(k.get(1));
                    note(format!("kept {}", item.split(':').next().unwrap()));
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

/// Not "open searched": a day proven full leaves nothing that still fits, so only a camp whose
/// cells can't be told apart says it (none of 60,000 random camps the door takes did), and the door
/// refuses those (GEN-1.14).
const MUST_REACH: [&str; 37] = [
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

/// Every recorded week case. The few biggest, most of the time, wait for `DIFF_FULL=1`.
#[test]
fn every_recorded_week_keeps_the_rules() {
    const BIG: u64 = 250_000;
    let full = env("DIFF_FULL", 0) > 0;
    let (mut checked, mut left_out, mut broken) = (0, 0, Vec::new());
    for (id, camp) in recorded() {
        let checks = crate::week::generate(&camp)["ruleChecks"].as_u64();
        if !full && checks.is_some_and(|n| n > BIG) {
            left_out += 1;
            continue;
        }
        checked += 1;
        if let Err(why) = rules::hold(&camp, RUN_WORK) {
            broken.push(format!("{id}: {why}"));
        }
    }
    println!("{checked} checked, {left_out} left for DIFF_FULL");
    assert!(checked > 380, "{checked}");
    assert!(broken.is_empty(), "{}\n{}", broken.len(), broken.join("\n"));
}

/// Runs `check` on each seed, every other one on each of two threads (the shared Mac's limit): what
/// the camps reached, by name. Fails when a camp breaks a rule.
fn sweep(
    seeds: &[u32],
    check: impl Fn(u32, &mut BTreeMap<String, u32>) -> Result<(), String> + Sync,
) -> BTreeMap<String, u32> {
    let run = |first: u32| {
        let (mut seen, mut broken) = (BTreeMap::new(), Vec::new());
        for &seed in seeds.iter().filter(|&seed| seed % 2 == first) {
            if let Err(why) = check(seed, &mut seen) {
                broken.push(format!("seed {seed}: {why}"));
            }
        }
        (seen, broken)
    };
    let (half, (mut seen, mut broken)) = std::thread::scope(|s| {
        let half = s.spawn(|| run(1));
        let own = run(0);
        (half.join().unwrap(), own)
    });
    for (what, n) in half.0 {
        *seen.entry(what).or_insert(0) += n;
    }
    broken.extend(half.1);
    println!("{} checked, {} broken", seeds.len(), broken.len());
    let few: Vec<&str> = broken.iter().take(5).map(String::as_str).collect();
    assert!(
        broken.is_empty(),
        "{} broken\n{}",
        broken.len(),
        few.join("\n")
    );
    seen
}

/// Fails unless the camps reached each of these.
fn must_reach(names: &[&str], seen: &BTreeMap<String, u32>) {
    let missed: Vec<_> = names.iter().filter(|r| !seen.contains_key(**r)).collect();
    assert!(missed.is_empty(), "never reached: {missed:?}");
}

/// Everything a camp's Generate went through, as one short text: for the few camps whose week is
/// pinned here because their ids keep them out of the rulebook (JavaScript reads them otherwise).
fn pinned(camp: &Value) -> String {
    let all = json!([steps::steps_of(camp), steps::progress_of(camp)]);
    steps::fnv64(&crate::canonical::canonical(&all))
}

/// Seeds only a long run reaches, always checked, each with its week ([`pinned`]). Two once found
/// the typed build apart from the one before it: a cell's key naming another day's slot, and a
/// repair lifting two multi-block placements at once. Four reach what few camps do in a repair's
/// chain: an activity its group can't have, whose id names one it can; a multi-block placement with
/// a held cell; one that starts in a kept cell; a peer's cell whose key names another slot.
const FOUND: [(u32, &str); 6] = [
    (108_251, "f8cc4f94d8db5b9c"),
    (113_426, "70cf0ed121899d23"),
    (4945, "fc3916fbcc7e71e0"),
    (4142, "b4c0549ec6de5c29"),
    (2657, "98ea43a82711682e"),
    (23_402, "b99858770239372e"),
];

#[test]
fn weeks_found_before_are_as_they_were() {
    let now = FOUND.map(|(seed, _)| (seed, pinned(&odd_camp(seed).0)));
    assert_eq!(
        now.each_ref().map(|(seed, week)| (*seed, week.as_str())),
        FOUND
    );
}

/// Seeded random camps, every rule.
#[test]
fn random_weeks_keep_the_rules() {
    let (from, count) = (env("DIFF_FROM", 1), env("DIFF_SEEDS", 1000));
    let seeds: Vec<u32> = (from..from + count)
        .chain(FOUND.map(|(seed, _)| seed))
        .collect();
    let seen = sweep(&seeds, |seed, seen| {
        let (camp, odd) = random_camp(seed);
        // One run in five has little work to spend, so it stops somewhere on the way (GEN-8.8).
        let work = if seed % 5 == 0 {
            u64::from(seed % 900)
        } else {
            RUN_WORK
        };
        let week = rules::hold(&camp, work)?;
        reached(&camp, odd, &week, work, seen);
        Ok(())
    });
    println!("{seen:#?}");
    if count >= 1000 {
        must_reach(&MUST_REACH, &seen);
    }
}

/// GEN-8.8, 8.17: wherever the run's work runs out, every rule still holds; and with all the work
/// it needs or more, the week is the one it always is. Three small camps whose days the search
/// proves, fills and gives up on, built with every amount of work from none to all they need.
#[test]
fn running_out_of_work_anywhere_keeps_the_rules() {
    const NEEDS: [(u32, u64); 3] = [(674, 1185), (3056, 779), (5968, 1040)];
    let mut needs = NEEDS;
    for (seed, needed) in &mut needs {
        let seed = *seed;
        let (camp, _) = random_camp(seed);
        let mut used = 0;
        week_run::build(
            &read_setup(&camp).unwrap(),
            RUN_WORK,
            false,
            None,
            &mut |_, st| used = st.rule_checks + st.looks_used,
        );
        *needed = used;
        for work in 0..=used + 1 {
            let kept = rules::hold(&camp, work);
            assert_eq!(kept.err(), None, "seed {seed}, work {work}");
        }
    }
    assert_eq!(needs, NEEDS);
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
/// its order too.
#[test]
fn unplacing_undoes_placing() {
    let mut placed = 0;
    for seed in 1..=120 {
        let (camp, _) = random_camp(seed);
        let Ok(model) = read_setup(&camp) else {
            continue;
        };
        week_run::build(&model, RUN_WORK, false, None, &mut |step, st| {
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

/// A pair belongs to each group its key starts with, as JavaScript reads it: with a "|" in an
/// id, "g0|0|a" is group "g0"'s as well as group "g0|0"'s.
#[test]
fn a_pair_is_of_each_group_its_key_starts_with() {
    let mut of_another = 0;
    for seed in 1..=200 {
        let (camp, _) = odd_camp(seed);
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

/// GEN-1.14: the door refuses a camp exactly when its records or cells can't be told apart, that is
/// when [`apart`] has something to change; every other camp, and each one put right, it takes.
#[test]
fn the_door_takes_a_camp_exactly_when_its_ids_are_apart() {
    let mut refused: BTreeMap<String, u32> = BTreeMap::new();
    let mut taken = 0;
    for seed in 1..=400 {
        for camp in [
            odd_camp(seed).0,
            tangled::tangled_camp(seed),
            floors::odd_floor_camp(seed),
        ] {
            let ask = |camp: &Value| -> Value {
                let request = json!({ "call": "readSetup", "camp": camp });
                serde_json::from_str(&crate::answer(&request.to_string())).unwrap()
            };
            let proper = apart(&camp);
            assert!(ask(&proper).get("answer").is_some(), "seed {seed}");
            let said = ask(&camp);
            assert_eq!(
                said.get("answer").is_some(),
                proper == camp,
                "seed {seed}: {said}"
            );
            if said.get("answer").is_some() {
                taken += 1;
            } else {
                *refused
                    .entry(text(said["failure"]["problem"].get("says")))
                    .or_insert(0) += 1;
            }
        }
    }
    println!("{taken} taken, refused {refused:?}");
    assert!(taken > 0);
    must_reach(
        &["idTwice", "idMissing", "idHoldsBar", "dateTwice"],
        &refused,
    );
}
