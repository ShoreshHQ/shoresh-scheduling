//! The door's `clearEarlier` (`ElectiveClearEarlier.earlierOf`, `statusesOf`, `namedOf`;
//! ELECT-2.12): what Clear says of seats left on an earlier published schedule.

use std::collections::HashMap;

use serde_json::{Value, json};

use crate::failure::Failure;

use super::fields::{list, opt_str, or_null, ticked};

/// A run still worked on, on an earlier published schedule.
struct Run<'a> {
    name: Option<&'a str>,
    week: Option<&'a str>,
    program: Option<&'a str>,
}

struct Ask<'a> {
    /// Each week and program's (has a draft, has a published schedule).
    has: HashMap<String, (bool, bool)>,
    /// Program names by id, a later row of an id replacing an earlier one.
    named: HashMap<Option<&'a str>, Option<&'a str>>,
    runs: Vec<Run<'a>>,
}

/// "week:program:" (`ElectiveClearEarlier.placeOf`).
fn place_of(week: Option<&str>, program: Option<&str>) -> String {
    format!("{}:{}:", or_null(week), or_null(program))
}

fn read(request: &Value) -> Result<Ask<'_>, Failure> {
    let mut has: HashMap<String, (bool, bool)> = HashMap::new();
    for s in list(request, "schedules")? {
        let place = place_of(
            opt_str(s.get("week"), "schedules")?,
            opt_str(s.get("program"), "schedules")?,
        );
        let (draft, published) = has.entry(place).or_default();
        *draft |= ticked(s.get("hasDraft"), "schedules")?;
        *published |= ticked(s.get("hasPublished"), "schedules")?;
    }
    let mut named = HashMap::new();
    for p in list(request, "programs")? {
        named.insert(
            opt_str(p.get("id"), "programs")?,
            opt_str(p.get("name"), "programs")?,
        );
    }
    let mut runs = Vec::new();
    for r in list(request, "runs")? {
        // Only a run still worked on, on an earlier schedule is read further, as before: a bad value
        // past the first that is not ticked refuses nothing.
        if !(ticked(r.get("stillWorkedOn"), "runs")? && ticked(r.get("earlier"), "runs")?) {
            continue;
        }
        runs.push(Run {
            week: opt_str(r.get("week"), "runs")?,
            program: opt_str(r.get("program"), "runs")?,
            name: opt_str(r.get("name"), "runs")?,
        });
    }
    Ok(Ask { has, named, runs })
}

/// The runs still worked on, on an earlier published schedule, by week and program in the order of
/// their first run, each with its program's name (none in a season of one program), whether the
/// week is built first (no draft) and unpublished first (one is published). Answers
/// `{ earlier: [{ week, program, runs, build, unpublish }] }`.
pub fn clear_earlier(request: &Value) -> Result<Value, Failure> {
    let ask = read(request)?;
    let one_program = ask.named.len() <= 1;
    // (place, week, program, run names), in the order of their first run.
    let mut earlier: Vec<(String, &Run, Vec<Option<&str>>)> = Vec::new();
    let mut at: HashMap<String, usize> = HashMap::new();
    for run in &ask.runs {
        let place = place_of(run.week, run.program);
        match at.get(&place).and_then(|&i| earlier.get_mut(i)) {
            Some(e) => e.2.push(run.name),
            None => {
                at.insert(place.clone(), earlier.len());
                earlier.push((place, run, vec![run.name]));
            }
        }
    }
    let earlier: Vec<Value> = earlier
        .iter()
        .map(|(place, first, names)| {
            let (draft, published) = ask.has.get(place).copied().unwrap_or_default();
            let program = if one_program {
                None
            } else {
                ask.named.get(&first.program).copied().flatten()
            };
            json!({
                "week": first.week,
                "program": program,
                "runs": names,
                "build": !draft,
                "unpublish": published,
            })
        })
        .collect();
    Ok(json!({ "earlier": earlier }))
}
