//! The week checks' benchmark (convention point 7): step 9's checks on a small, a medium and a
//! large recorded week, cold (the first check in the process: read the days, build the model,
//! check) and warm (the median of later ones), each as a ratio to a yardstick timed in the same
//! run. Not run by `cargo test`; run it on its own, in release:
//!
//! ```sh
//! cargo test -j 2 --release -p engine --test checks_bench -- --ignored --nocapture
//! ```
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

use std::fs;
use std::path::Path;
use std::time::Instant;

use engine::checks::{ShownDay, check_week};
use engine::random::Mulberry32;
use engine::read::read_setup;
use engine::setup::read_parts_of_day;
use engine::terms::Terms;
use engine::why::check_model;
use serde_json::Value;

/// Every recorded week case that built a week: (cells in it, camp, days).
fn weeks() -> Vec<(usize, Value, Vec<Value>)> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../rulebook/cases/week");
    let mut names: Vec<_> = fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .collect();
    names.sort();
    let mut out = Vec::new();
    for path in names {
        let doc: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        for case in doc["cases"].as_array().into_iter().flatten() {
            let Some(days) = case["week"]["days"].as_array() else {
                continue;
            };
            if read_setup(&case["camp"]).is_err() {
                continue;
            }
            let cells: usize = days
                .iter()
                .map(|d| {
                    d["rows"].as_array().map_or(0, |r| {
                        r.iter()
                            .map(|x| x.as_str().map_or(0, |s| s.split(',').count()))
                            .sum()
                    })
                })
                .sum();
            out.push((cells, case["camp"].clone(), days.clone()));
        }
    }
    out.sort_by_key(|(n, _, _)| *n);
    out
}

/// One check, as a build makes it: the days read, the model built, the week checked.
fn check(camp: &Value, days: &[Value]) -> usize {
    let model = read_setup(camp).unwrap();
    let parts = read_parts_of_day(camp.get("timeBlocks"));
    let t = Terms::new(camp.get("campWords"));
    let shown: Vec<ShownDay> = days.iter().map(ShownDay::read).collect();
    let cx = check_model(camp, &model, &parts, Vec::new());
    check_week(&shown, &cx, &t).bends.len()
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
fn checks_benchmark() {
    let all = weeks();
    let at_least = |n: usize| all.iter().position(|(c, _, _)| *c >= n).unwrap();
    let pick = [
        ("small", at_least(200)),
        ("medium", at_least(1000)),
        ("large", all.len() - 1),
    ];
    let stick = median((0..9).map(|_| ms(&mut yardstick)).collect());
    println!("yardstick {stick:.3} ms; {} recorded weeks", all.len());
    for (size, i) in pick {
        let (cells, camp, days) = &all[i];
        let cold = ms(&mut || check(camp, days));
        let warm = median((0..41).map(|_| ms(&mut || check(camp, days))).collect());
        println!(
            "{size}: {cells} cells, cold {cold:.4} ms ({:.4} yardsticks), warm {warm:.4} ms ({:.4} yardsticks)",
            cold / stick,
            warm / stick
        );
    }
}
