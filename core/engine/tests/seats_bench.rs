//! The elective seat solver's benchmark (convention point 7): a small, a medium and a large
//! synthetic camp, cold (the camp's first run) and warm (the median of later ones), each as a
//! ratio to a yardstick timed in the same run. The request is parsed once, outside the timing.
//! Not run by `cargo test`; run it on its own, in release:
//!
//! ```sh
//! cargo test -j 2 --release -p engine --test seats_bench -- --ignored --nocapture
//! ```
#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss
)]

use std::time::Instant;

use engine::random::Mulberry32;
use engine::seats::assign_seats;
use serde_json::{Value, json};

/// A camp whose campers, in `divisions`, each choose 5 of 12 activities over 10 periods, with
/// limits that fill, minimums, a lock for one camper in 20 and a linked choice a division.
fn camp(campers: usize, divisions: usize) -> Value {
    let mut r = Mulberry32::new(campers as u32);
    let mut below = |n: usize| (r.next_draw() * n as f64) as usize;
    let time = |d: usize, p: usize| format!("d{d}p{p}");
    let (mut times, mut offerings) = (Vec::new(), Vec::new());
    let (mut linked, mut linked_times) = (Vec::new(), Vec::new());
    let each = campers / divisions;
    for d in 0..divisions {
        for p in 0..10 {
            let date = format!("2027-07-{:02}", 5 + p / 2);
            times.push(json!({ "id": time(d, p), "date": date, "blockOrder": p % 2,
                               "divisionOrder": d }));
            for a in 0..12 {
                offerings.push(json!({ "timeId": time(d, p), "activityId": format!("a{a}"),
                    "key": format!("a{a}"), "seats": each / 11 + below(each / 11 + 2),
                    "minimum": if a % 3 == 0 { json!(each / 15) } else { Value::Null } }));
            }
        }
        let id = format!("l{d}");
        linked.push(json!({ "id": id, "key": "a0", "name": "Pottery" }));
        for p in 0..2 {
            linked_times.push(json!({ "linkedChoiceId": id, "timeId": time(d, p),
                                      "activityId": "a0" }));
        }
    }
    let (mut people, mut choices, mut locks) = (Vec::new(), Vec::new(), Vec::new());
    let mut attendance = serde_json::Map::new();
    for c in 0..campers {
        let (id, d) = (format!("c{c}"), c % divisions);
        people.push(json!({ "id": id }));
        attendance.insert(id.clone(), (0..10).map(|p| json!(time(d, p))).collect());
        for rank in 1..=5 {
            let mut choice = json!({ "camperId": id, "key": format!("a{}", below(12)),
                                     "rank": rank, "rankKind": "cell-choice" });
            if rank > 3 {
                choice["timeId"] = json!(time(d, below(10)));
            }
            choices.push(choice);
        }
        if c % 20 == 0 {
            locks.push(json!({ "camperId": id, "timeId": time(d, below(10)),
                               "activityId": format!("a{}", below(12)) }));
        }
    }
    json!({ "campers": people, "times": times, "offerings": offerings, "choices": choices,
            "attendance": attendance, "locks": locks, "linkedChoices": linked,
            "linkedChoiceTimes": linked_times })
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
        *seen.entry((x * 5000.0) as u32).or_insert(0_usize) += 1;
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
fn seats_benchmark() {
    let stick = median((0..9).map(|_| ms(&mut yardstick)).collect());
    println!("yardstick {stick:.3} ms");
    for (size, campers, divisions) in [
        ("small, 60 campers", 60, 1),
        ("medium, 500 in 4 divisions", 500, 4),
        ("large, 500 in one division", 500, 1),
    ] {
        let input = camp(campers, divisions);
        let mut run = || {
            assign_seats(&input).unwrap()["seats"]
                .as_array()
                .unwrap()
                .len()
        };
        let cold = ms(&mut run);
        let warm = median((0..9).map(|_| ms(&mut run)).collect());
        println!(
            "{size}: cold {cold:.3} ms, warm {warm:.3} ms ({:.4} yardsticks), {} seats",
            warm / stick,
            run()
        );
    }
}
