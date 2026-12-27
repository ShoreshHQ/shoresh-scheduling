//! TEMPORARY, for the sweep of planted mistakes: the old comparison, as it was. Deleted with the
//! old copy.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_precision_loss
)]

use std::collections::BTreeMap;

use serde_json::Value;

use crate::failure::Failure;
use crate::min_cost::{FORBIDDEN, min_cost_assign};
use crate::random::Mulberry32;

use super::random::{Draw, RULES, new, reached, recorded, refusals, request, setting};
use super::reference;

fn written(r: Result<Value, Failure>) -> String {
    match r {
        Ok(v) => serde_json::json!({ "answer": v }).to_string(),
        Err(f) => serde_json::json!({ "failure": f.to_json() }).to_string(),
    }
}

pub(super) fn old(input: &Value) -> String {
    written(reference::assign_seats(input))
}

#[test]
fn recorded_cases_answer_as_before() {
    let cases = recorded();
    assert!(cases.len() > 500, "{}", cases.len());
    for (id, input) in cases {
        assert_eq!(new(&input), old(&input), "{id}");
    }
}

#[test]
fn random_camps_answer_as_before() {
    let (from, seeds) = (setting("DIFF_FROM", 1), setting("DIFF_SEEDS", 20_000));
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    for seed in from..from + seeds {
        let input = request(seed);
        let (a, b) = (new(&input), old(&input));
        assert_eq!(a, b, "seed {seed}: {input}");
        for rule in reached(&input, &b) {
            *counts.entry(rule).or_default() += 1;
        }
    }
    println!("{seeds} camps from seed {from}, 0 differ. Reached:");
    for (rule, n) in &counts {
        println!("{n:>7}  {}", rule.escape_debug());
    }
    if seeds < 6000 {
        return;
    }
    let count = |rule: &str| counts.get(rule).copied().unwrap_or(0);
    let rare: Vec<&str> = RULES.iter().copied().filter(|r| count(r) < 10).collect();
    assert!(rare.is_empty(), "reached fewer than 10 times: {rare:?}");
    let missed: Vec<String> = refusals().into_iter().filter(|r| count(r) == 0).collect();
    assert!(missed.is_empty(), "never reached: {missed:?}");
}

/// The matching on its own, on tables no camp makes: more rows than room, costs that tie,
/// fractions whose sums round, below 0, and pairings not allowed.
#[test]
fn random_tables_match_as_before() {
    let mut r = Draw(Mulberry32::new(setting("DIFF_FROM", 1)));
    let fractions = [0.1, 0.2, 0.3, 0.7, 1.1, 1e16, 1.0, -0.3, 1000.0];
    let tenths = [0.1, 0.2, 0.3, 0.6, 0.7, 1.1, 2.2, 3.3];
    let (mut moved, mut left_out) = (0, 0);
    for table in 0..setting("DIFF_SEEDS", 20_000) {
        let (rows, cols) = (r.below(14), 1 + r.below(6));
        let (kind, blank) = (r.below(5), r.of(&[0.0, 0.1, 0.5]));
        let mut cell = |_| {
            (!r.chance(blank)).then(|| match kind {
                0 => (1 + r.below(3)) as f64,
                1 => r.of(&fractions),
                2 => r.below(9) as f64 - 4.0,
                3 => r.of(&tenths),
                _ => r.0.next_draw(),
            })
        };
        let cost: Vec<Vec<Option<f64>>> = (0..rows)
            .map(|_| (0..cols).map(&mut cell).collect())
            .collect();
        let room: Vec<f64> = (0..cols)
            .map(|_| r.of(&[0.0, 1.0, 1.0, 2.0, 3.0, 0.5, 2.5]))
            .collect();
        let want = reference::min_cost::min_cost_assign(&cost, &room);
        let flat: Vec<f64> = cost
            .iter()
            .flatten()
            .map(|c| c.unwrap_or(FORBIDDEN))
            .collect();
        let seats: Vec<u32> = room.iter().map(|x| x.ceil() as u32).collect();
        let got = min_cost_assign(&flat, &seats);
        assert_eq!(got, want, "table {table}: {cost:?} {room:?}");
        left_out += usize::from(want.contains(&None));
        let cheapest = |row: &Vec<Option<f64>>| {
            let costs = row.iter().flatten();
            costs.copied().fold(f64::INFINITY, f64::min)
        };
        moved += usize::from(
            cost.iter()
                .zip(&want)
                .any(|(row, col)| col.is_some_and(|c| row[c].is_some_and(|x| x > cheapest(row)))),
        );
    }
    println!("{moved} tables seat a row past its cheapest column, {left_out} leave one out");
}
