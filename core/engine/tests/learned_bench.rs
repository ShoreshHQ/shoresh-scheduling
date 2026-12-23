//! "What Shoresh has learned" benchmark (convention point 7): the learned screen's door calls on a
//! small, a medium and a large load, cold (the first run in the process) and warm (the median of
//! later ones), each as a ratio to a yardstick timed in the same run. Small: every recorded
//! describe, row, pattern-row, search and built-in case. Medium: every recorded history case.
//! Large: one made-up camp's history of 400 events over shared patterns. Not run by
//! `cargo test`; run it on its own, in release:
//!
//! ```sh
//! cargo test -j 2 --release -p engine --test learned_bench -- --ignored --nocapture
//! ```
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss
)]

use std::fs;
use std::path::Path;
use std::time::Instant;

use engine::answer;
use engine::random::Mulberry32;
use serde_json::{Value, json};

/// The recorded requests, as text: (history ones, the rest).
fn recorded() -> (Vec<String>, Vec<String>) {
    let path =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../rulebook/cases/learnedScreen/cases.json");
    let doc: Value = serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap();
    let (mut history, mut rest) = (Vec::new(), Vec::new());
    for case in doc["cases"].as_array().unwrap() {
        let ask = case["ask"].to_string();
        if case["ask"]["call"] == "learnedHistory" {
            history.push(ask);
        } else {
            rest.push(ask);
        }
    }
    (history, rest)
}

/// A made-up camp's long history: 400 events over 80 saves, on questions that share patterns.
fn large() -> String {
    let mut r = Mulberry32::new(2026);
    let names = [
        "Lunch",
        "Breakfast",
        "Dinner",
        "Swim",
        "Archery",
        "Arts",
        "Snack",
    ];
    let whats = [
        "answered",
        "answered",
        "answered",
        "changed",
        "forgotten",
        "undone",
        "auto",
    ];
    let verdicts = ["fixed", "recurring", "activity"];
    let mut events = Vec::new();
    for i in 0..400u32 {
        let pick = |r: &mut Mulberry32, n: usize| (r.next_draw() * n as f64) as usize;
        let name = format!(
            "{} {}",
            names[pick(&mut r, names.len())],
            pick(&mut r, 6) + 1
        );
        let day = 1 + i / 5;
        events.push(json!({
            "id": format!("e{i:04}"),
            "what": whats[pick(&mut r, whats.len())],
            "question": format!("kind|{name}"),
            "answer": verdicts[pick(&mut r, verdicts.len())],
            "answerId": format!("a:{name}"),
            "savedAt": format!("2026-{:02}-{:02}T12:00:00Z", 6 + day / 28, 1 + day % 28),
            "answeredOn": format!("2026-{:02}-{:02}", 6 + day / 28, 1 + day % 28),
            "byYou": pick(&mut r, 2) == 0,
            "byName": "Dana",
        }));
    }
    json!({ "call": "learnedHistory", "events": events, "answers": [], "terms": [], "setup": null })
        .to_string()
}

fn median(mut xs: Vec<f64>) -> f64 {
    xs.sort_by(f64::total_cmp);
    xs[xs.len() / 2]
}

/// Fixed plain Rust work: numbers drawn, sorted, counted (about 10 ms in release).
fn yardstick() -> usize {
    let mut r = Mulberry32::new(12345);
    let mut xs: Vec<f64> = (0..200_000).map(|_| r.next_draw()).collect();
    xs.sort_by(f64::total_cmp);
    let mut seen = std::collections::HashMap::new();
    for x in &xs {
        let k = (x * 5000.0) as u32;
        *seen.entry(k).or_insert(0usize) += 1;
    }
    seen.len()
}

fn ms(f: &mut dyn FnMut() -> usize) -> f64 {
    let t = Instant::now();
    std::hint::black_box(f());
    t.elapsed().as_secs_f64() * 1000.0
}

fn run(requests: &[String]) -> usize {
    requests.iter().map(|q| answer(q).len()).sum()
}

#[test]
#[ignore = "a benchmark: run on its own, in release"]
fn learned_benchmark() {
    let (history, rest) = recorded();
    let loads = [
        ("small", rest),
        ("medium", history),
        ("large", vec![large()]),
    ];
    let stick = median((0..9).map(|_| ms(&mut yardstick)).collect());
    println!("yardstick {stick:.3} ms");
    for (size, requests) in &loads {
        let cold = ms(&mut || run(requests));
        let warm = median((0..41).map(|_| ms(&mut || run(requests))).collect());
        println!(
            "{size}: {} requests, cold {cold:.4} ms ({:.4} yardsticks), warm {warm:.4} ms ({:.4} yardsticks)",
            requests.len(),
            cold / stick,
            warm / stick
        );
    }
}
