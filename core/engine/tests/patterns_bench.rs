//! The patterns' and suggestions' benchmark (convention point 7): a small, a medium and a large
//! made-up camp's remembered answers and import questions, through the door as the screens ask
//! (`patterns`, `patternSuggestions`, `autoAnswers`, `withLearning`), cold (the first ask in the
//! process) and warm (the median of later ones), each as a ratio to a yardstick timed in the same
//! run. Not run by `cargo test`; run it on its own, in release:
//!
//! ```sh
//! cargo test -j 2 --release -p engine --test patterns_bench -- --ignored --nocapture
//! ```
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

use std::time::Instant;

use engine::answer;
use engine::random::Mulberry32;
use serde_json::{Value, json};

const NAMES: [&str; 12] = [
    "Lunch",
    "Snack",
    "Swim",
    "Arts and Crafts",
    "Archery",
    "Flagpole",
    "Gaga",
    "Drama",
    "Nature",
    "Canoe",
    "Bunk",
    "Tennis",
];

/// A made-up camp: `answers` remembered answers over `imports` imports, and `cards` questions.
fn camp(answers: usize, imports: usize, cards: usize) -> (Value, Value) {
    let mut r = Mulberry32::new(7);
    let mut pick = |n: usize| {
        #[allow(
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            clippy::cast_precision_loss
        )]
        let i = (r.next_draw() * n as f64) as usize;
        i.min(n - 1)
    };
    let kinds = ["fixed", "recurring", "activity"];
    let rows: Vec<Value> = (0..answers)
        .map(|i| {
            let name = NAMES[pick(NAMES.len())];
            let day = 1 + i % imports;
            let by = ["Dana Levi", "Ari", ""][pick(3)];
            let shape = ["name", "", "list"][pick(3)];
            let (number, kind) = (1 + pick(9), kinds[pick(3)]);
            let (you, suggested) = (pick(4) == 0, pick(3) == 0);
            json!({
                "key": format!("kind|{name} {number}|"),
                "answer": kind,
                "savedAt": format!("2026-06-{:02}T10:00:00Z", 1 + day % 28),
                "answeredOn": format!("2026-06-{:02}", 1 + day % 28),
                "byName": by,
                "byYou": you,
                "fromSuggestion": suggested,
                "shape": shape,
            })
        })
        .collect();
    let cards: Vec<Value> = (0..cards)
        .map(|_| {
            let name = NAMES[pick(NAMES.len())];
            let number = 1 + pick(12);
            json!({
                "id": format!("kind|{name} {number}|"),
                "options": kinds.iter().map(|k| json!({"value": k})).collect::<Vec<_>>(),
                "learn": {"shape": "name"},
            })
        })
        .collect();
    (Value::Array(rows), Value::Array(cards))
}

/// The screens' asks on one import: patterns, suggestions, auto answers, what to remember.
fn ask(rows: &Value, cards: &Value) -> usize {
    let patterns = answer(&json!({"call": "patterns", "rows": rows}).to_string());
    let suggestions = answer(
        &json!({"call": "patternSuggestions", "cards": cards, "rows": rows, "remembered": {}})
            .to_string(),
    );
    let auto = answer(
        &json!({"call": "autoAnswers", "cards": cards, "rows": rows, "remembered": {}, "undone": []})
            .to_string(),
    );
    let s: Value = serde_json::from_str(&suggestions).unwrap();
    let a: Value = serde_json::from_str(&auto).unwrap();
    let remember: Vec<Value> = cards
        .as_array()
        .unwrap()
        .iter()
        .map(|c| json!({"key": c["id"], "answer": "fixed"}))
        .collect();
    let learning = answer(
        &json!({"call": "withLearning", "remember": remember, "cards": cards,
                "suggestions": s["answer"], "auto": a["answer"]})
        .to_string(),
    );
    patterns.len() + suggestions.len() + auto.len() + learning.len()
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
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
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

#[test]
#[ignore = "a benchmark: run on its own, in release"]
fn patterns_benchmark() {
    let sizes = [
        ("small", camp(40, 2, 20)),
        ("medium", camp(400, 6, 120)),
        ("large", camp(3000, 20, 600)),
    ];
    let stick = median((0..9).map(|_| ms(&mut yardstick)).collect());
    println!("yardstick {stick:.3} ms");
    for (size, (rows, cards)) in &sizes {
        let cold = ms(&mut || ask(rows, cards));
        let warm = median((0..21).map(|_| ms(&mut || ask(rows, cards))).collect());
        println!(
            "{size}: cold {cold:.4} ms ({:.4} yardsticks), warm {warm:.4} ms ({:.4} yardsticks)",
            cold / stick,
            warm / stick
        );
    }
}
