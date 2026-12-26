//! The set times' benchmark (convention point 7): the four door calls (`startWeek`,
//! `startSpecialDay`, `setTimeClash`, `otherProgramsUse`, asked by a program with none of them) on a small, a medium and a large synthetic season, cold (the
//! first call in the process) and warm (the median of later ones), each as a ratio to a yardstick
//! timed in the same run. The request is parsed once, outside the timing. Not run by `cargo test`;
//! run it on its own, in release:
//!
//! ```sh
//! cargo test -j 2 --release -p engine --test set_times_bench -- --ignored --nocapture
//! ```
#![allow(clippy::unwrap_used, clippy::indexing_slicing)]

use std::hint::black_box;
use std::time::Instant;

use engine::set_times::{other_programs_use, set_time_clash, start_special_day, start_week};
use serde_json::{Value, json};

/// A season of `groups` groups in four divisions, eight blocks a day and `weeks` weeks. Each
/// recurring activity is one group's, at a block and place of its own, so no two clash and every
/// check runs to its end.
fn season(groups: usize, weeks: usize) -> Value {
    let id = |kind: &str, n: usize| format!("{kind}{n}");
    let days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
    let each = |n: usize, row: &dyn Fn(usize) -> Value| (0..n).map(row).collect::<Vec<_>>();
    let recurring = groups * 3;
    json!({ "program": "p", "week": "w0", "setup": {
        "programs": [{ "id": "p", "name": "Main", "days": days }, { "id": "q", "name": "Teens", "days": days }],
        "weeks": each(weeks, &|w| json!({ "id": id("w", w), "name": id("Week ", w),
            "startDate": format!("2026-{:02}-06", 1 + w % 12), "endDate": format!("2026-{:02}-10", 1 + w % 12) })),
        "divisions": each(4, &|d| json!({ "id": id("d", d), "name": id("Division ", d), "program": "p" })),
        "groups": each(groups, &|g| json!({ "id": id("g", g), "name": id("Group ", g), "division": id("d", g % 4) })),
        "timeBlocks": each(8, &|b| json!({ "id": id("b", b), "name": id("Period ", b), "program": "p",
            "startTime": format!("{:02}:00", 9 + b), "endTime": format!("{:02}:45", 9 + b),
            "partOfDay": if b < 3 { "Morning" } else { "Afternoon" } })),
        "locations": each(recurring, &|l| json!({ "id": id("l", l), "name": id("Place ", l) })),
        "activities": [{ "id": "a" }],
        "fixedActivities": [
            { "id": "f0", "name": "Lineup", "program": "p", "timeBlock": "b0" },
            { "id": "f1", "name": "Lunch", "program": "p", "timeBlock": "b3" }],
        "recurringActivities": each(recurring, &|r| json!({ "id": id("r", r), "name": id("Activity ", r),
            "program": "p", "timeBlock": id("b", [1, 4, 5][r / groups]), "days": [days[r % 5]],
            "location": id("l", r) })),
        "electiveSets": [{ "id": "e", "name": "Electives", "timeBlock": "b6", "lastTimeBlock": "b7", "days": days }],
        "coverages": each(recurring, &|r| json!({ "recurringActivity": id("r", r), "group": id("g", r % groups) })),
        "weekExceptions": [], "specialDates": []
    } })
}

/// A fixed piece of work, timed beside the calls: a machine twice as fast halves both.
fn yardstick() -> f64 {
    let start = Instant::now();
    let mut x = 1_u64;
    for i in 0..1_000_000_u64 {
        x = black_box(x.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(i));
    }
    start.elapsed().as_secs_f64()
}

#[test]
#[ignore = "a benchmark, run on its own in release"]
fn set_times_bench() {
    let calls = [
        ("startWeek", start_week as fn(&Value) -> _),
        ("startSpecialDay", start_special_day),
        ("setTimeClash", set_time_clash),
        ("otherProgramsUse", other_programs_use),
    ];
    for (size, groups, weeks) in [("small", 6, 2), ("medium", 20, 8), ("large", 60, 12)] {
        let request = season(groups, weeks);
        assert_eq!(set_time_clash(&request).unwrap(), Value::Null);
        for (name, call) in calls {
            let mut request = request.clone();
            if name == "otherProgramsUse" {
                request["program"] = json!("q");
                request["published"] = json!([]);
            }
            let time = || {
                let start = Instant::now();
                black_box(call(&request).unwrap());
                start.elapsed().as_secs_f64()
            };
            let first = time();
            let mut later: Vec<f64> = (0..51).map(|_| time()).collect();
            later.sort_by(f64::total_cmp);
            let warm = later.get(25).copied().unwrap();
            let yard = yardstick();
            println!(
                "{size:7}{name:16} first {:.3} ms, warm {:.3} ms ({:.3} of the yardstick)",
                first * 1e3,
                warm * 1e3,
                warm / yard
            );
        }
    }
}
