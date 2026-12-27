//! The shared rulebook (`rulebook/`) run against the Rust engine, byte for byte, as
//! `rulebook/js` runs it against the JavaScript one.
//!
//! Every case file is either ported (each case sent through the engine's door, its answer
//! compared byte for byte with the case) or listed as not yet ported (its cases counted and
//! printed). A file that is neither fails the run, so a new case file is never skipped quietly.
//! Fails if any ported case fails, or if no ported case ran at all.
//!
//! Usage: `cargo run -j 2 -p engine --bin rulebook [-- <cases folder>]`
//! (default: the repository's `rulebook/cases`).

// A test tool, never part of the WebAssembly: and indexing a JSON value gives null, never a panic.
#![allow(clippy::indexing_slicing)]

use std::fs;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use engine::canonical::canonical;
use serde_json::{Value, json};

/// A ported case file: where it is, its list's key, and how one case becomes a request and the
/// answer it must get.
struct Ported {
    file: &'static str,
    list: &'static str,
    case: fn(&Value) -> (Value, Value),
}

const PORTED: &[Ported] = &[
    Ported {
        file: "cells.json",
        list: "cells",
        case: |c| {
            (
                json!({ "call": "cell", "slot": c["slot"] }),
                json!({
                    "owner": c["owner"],
                    "carriesOn": c["carriesOn"],
                    "setTime": c["setTime"],
                    "startsActivity": c["startsActivity"],
                }),
            )
        },
    },
    Ported {
        file: "atCamp.json",
        list: "atCamp",
        case: |c| {
            (
                json!({
                    "call": "atCamp",
                    "availability": c["availability"],
                    "partOfDay": c["partOfDay"],
                }),
                c["atCamp"].clone(),
            )
        },
    },
];

/// The rules areas ported from Apex (`rulebook/README.md`, "A rules case"): one folder each, its
/// `cases.json` a list of `{ id, ask, reply }`; each `ask` is sent through the door as it is and
/// the whole reply (an answer or a failure) compared byte for byte with `reply`.
const RULES: &[&str] = &[
    "campWords/",
    "locks/",
    "learned/",
    "seatRules/",
    "patterns/",
    "learnedScreen/",
    "setTimes/",
    "seatChoices/",
];

/// Case folders not ported yet: every file in them is counted, none is run.
const NOT_YET_PORTED: &[&str] = &[];

/// The week cases (`rulebook/README.md`, "A week case"): each camp through the door's `generate`,
/// its answer less `ruleChecks` compared byte for byte with the case's `week`.
const WEEK: &str = "week/";

/// Each week case's run work (`rulebook/README.md`, "The run's work"): the rule checks over the
/// whole Generate, compared with the door's `ruleChecks` while the week cases run.
const WORK: &str = "work.json";

/// The step cases (`rulebook/README.md`, "A step case"): each holds the states a week case's
/// camp passes through, step by step. The steps ported are run, each through the door with the
/// week case's camp; the rest are counted and printed as not yet ported.
const STEPS: &str = "steps/";

/// The protocol steps the Rust engine has ported, all answered by the door's `steps` call (every
/// step of a camp's Generate, each build's included). Which steps every case must hold is
/// `rulebook/ported-steps.json`, read by both runners; a step it names that isn't here fails the
/// run.
const STEP_CALLS: &[&str] = &[
    "1",
    "2",
    "3",
    "4-6",
    "8.1-8.8",
    "7",
    "8.10-8.18",
    "8.19-8.23",
];

/// The progress cases (`rulebook/README.md`, "A progress case"): what each week case's Generate
/// tells the screen as it builds, run through the door's `progress` with the week case's camp.
const PROGRESS: &str = "progress.json";

/// The run cases (`rulebook/README.md`, "A run case"): camps' whole Generates at chosen amounts of
/// work (GEN-8.8), their steps, progress, week and rule checks, counted with the ported cases. The
/// door has no work limit, so the engine is called directly.
const RUNS: &str = "runs.json";

/// The step 9 cases (`rulebook/README.md`, "A step 9 case"): what step 9 was given and said of
/// each week case's finished week, run through the door's `writeWhy` with the week case's camp
/// and week, and counted with the step cases.
const WHY: &str = "why/";

/// The seat cases (`rulebook/README.md`, "A seat case"): each input through the door's
/// `assignSeats`, its answer compared byte for byte with the case's `seats`; and through
/// `linkedGiven` where the case holds what that answers.
const SEATS: &str = "seats/";

struct Tally {
    /// The ported steps (`rulebook/ported-steps.json`) with the door's call for each.
    ported: Vec<String>,
    step_pass: usize,
    step_fail: usize,
    step_not_yet: Vec<(String, usize)>,
    pass: usize,
    fail: usize,
    not_yet: usize,
    not_yet_files: usize,
    problems: Vec<String>,
    /// Every week case's id run, for the work entries no case has (`stray_work`).
    week_ids: Vec<Value>,
    progress_pass: usize,
    progress_fail: usize,
}

fn main() -> ExitCode {
    let root = std::env::args()
        .nth(1)
        .map(PathBuf::from)
        .unwrap_or_else(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("../../rulebook/cases"));
    let mut files = Vec::new();
    if let Err(e) = list(&root, &root, &mut files) {
        eprintln!("Could not read the rulebook at {}: {e}", root.display());
        return ExitCode::FAILURE;
    }
    files.sort();
    let ported = match ported_steps(&root) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("FAIL {e}");
            return ExitCode::FAILURE;
        }
    };
    let mut t = Tally {
        ported,
        step_pass: 0,
        step_fail: 0,
        step_not_yet: Vec::new(),
        pass: 0,
        fail: 0,
        not_yet: 0,
        not_yet_files: 0,
        problems: Vec::new(),
        week_ids: Vec::new(),
        progress_pass: 0,
        progress_fail: 0,
    };
    for name in &files {
        let ran = if name == WORK {
            Ok(())
        } else if name == PROGRESS {
            run_progress(&root, &mut t)
        } else if name == RUNS {
            run_runs(&root, &mut t)
        } else if name.starts_with(STEPS) {
            run_steps(&root, name, &mut t)
        } else if name.starts_with(WEEK) {
            run_week(&root, name, &mut t)
        } else if name.starts_with(SEATS) {
            run_seats(&root, name, &mut t)
        } else if RULES.iter().any(|dir| name.starts_with(dir)) {
            run_rules(&root, name, &mut t)
        } else if name.starts_with(WHY) {
            run_why(&root, name, &mut t)
        } else {
            run_file(&root, name, &mut t)
        };
        if let Err(e) = ran {
            t.problems.push(format!("{name}: {e}"));
        }
    }
    match work_entries(&root) {
        Ok(work) => {
            for id in stray_work(&work, &t.week_ids) {
                t.problems
                    .push(format!("{WORK}: {id} has no week case (make it again)"));
            }
        }
        Err(e) => t.problems.push(e),
    }
    println!(
        "Not yet ported: {} cases in {} files ({})",
        t.not_yet,
        t.not_yet_files,
        NOT_YET_PORTED.join(", ")
    );
    println!(
        "Ported: {} cases, {} pass, {} fail",
        t.pass + t.fail,
        t.pass,
        t.fail
    );
    let not_yet: usize = t.step_not_yet.iter().map(|(_, n)| n).sum();
    let by_step: Vec<String> = t
        .step_not_yet
        .iter()
        .map(|(step, n)| format!("{step}: {n}"))
        .collect();
    println!(
        "Step cases: {} ported, {} pass, {} fail; {not_yet} not yet ported ({})",
        t.step_pass + t.step_fail,
        t.step_pass,
        t.step_fail,
        by_step.join(", ")
    );
    println!(
        "Progress cases: {} pass, {} fail",
        t.progress_pass, t.progress_fail
    );
    for p in &t.problems {
        eprintln!("FAIL {p}");
    }
    if t.progress_pass == 0 {
        eprintln!("FAIL no progress case ran");
    }
    if t.pass == 0 {
        eprintln!(
            "FAIL no ported case ran: is {} the rulebook?",
            root.display()
        );
    }
    if t.step_pass == 0 {
        eprintln!("FAIL no ported step case ran");
    }
    if t.problems.is_empty()
        && t.fail == 0
        && t.step_fail == 0
        && t.progress_fail == 0
        && t.pass > 0
        && t.step_pass > 0
        && t.progress_pass > 0
    {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}

/// The steps every case must hold (`rulebook/ported-steps.json`, beside the cases folder), each
/// with the door's call that answers it.
fn ported_steps(root: &Path) -> Result<Vec<String>, String> {
    let path = root.join("../ported-steps.json");
    let text = fs::read_to_string(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    let doc: Value = serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))?;
    doc["steps"]
        .as_array()
        .ok_or("ported-steps.json has no \"steps\" list")?
        .iter()
        .map(|step| {
            let step = step.as_str().unwrap_or_default();
            STEP_CALLS
                .iter()
                .find(|s| **s == step)
                .map(|s| (*s).to_owned())
                .ok_or(format!(
                    "ported-steps.json names step {step}, which the Rust engine has no call for"
                ))
        })
        .collect()
}

/// Every `.json` file under `dir`, as a path from `root` with `/` between folders.
fn list(root: &Path, dir: &Path, out: &mut Vec<String>) -> std::io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_dir() {
            list(root, &path, out)?;
        } else if path.extension().is_some_and(|e| e == "json") {
            let rel = path.strip_prefix(root).unwrap_or(&path);
            let parts: Vec<_> = rel.iter().map(|p| p.to_string_lossy()).collect();
            out.push(parts.join("/"));
        }
    }
    Ok(())
}

fn run_file(root: &Path, name: &str, t: &mut Tally) -> Result<(), String> {
    let text = fs::read_to_string(root.join(name)).map_err(|e| e.to_string())?;
    let doc: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    if NOT_YET_PORTED.iter().any(|dir| name.starts_with(dir)) {
        let n = doc["cases"]
            .as_array()
            .ok_or("no \"cases\" list to count")?
            .len();
        println!("  {name}: {n} cases not yet ported");
        t.not_yet += n;
        t.not_yet_files += 1;
        return Ok(());
    }
    let ported = PORTED
        .iter()
        .find(|p| p.file == name)
        .ok_or("a case file the Rust runner doesn't know: port it or list it as not yet ported")?;
    let cases = doc[ported.list]
        .as_array()
        .ok_or(format!("no \"{}\" list", ported.list))?;
    let before = t.pass;
    for (i, case) in cases.iter().enumerate() {
        let (request, want) = (ported.case)(case);
        let reply: Value =
            serde_json::from_str(&engine::answer(&request.to_string())).unwrap_or(Value::Null);
        let got = canonical(&reply["answer"]);
        let want = canonical(&want);
        if got == want {
            t.pass += 1;
        } else {
            t.fail += 1;
            let label = case["name"].as_str().map_or(i.to_string(), str::to_owned);
            t.problems.push(format!(
                "{name} case {label}:\n  want {want}\n  got  {got} ({})",
                canonical(&reply)
            ));
        }
    }
    println!("  {name}: {} of {} pass", t.pass - before, cases.len());
    Ok(())
}

/// One file of seat cases, counted with the ported cases.
fn run_seats(root: &Path, name: &str, t: &mut Tally) -> Result<(), String> {
    let text = fs::read_to_string(root.join(name)).map_err(|e| e.to_string())?;
    let doc: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let cases = doc["cases"].as_array().ok_or("no \"cases\" list")?;
    let before = t.pass;
    for case in cases {
        let ask = |call: &str| {
            let request = json!({ "call": call, "input": case["input"] });
            let reply: Value =
                serde_json::from_str(&engine::answer(&request.to_string())).unwrap_or(Value::Null);
            canonical(&reply["answer"])
        };
        let mut got = ask("assignSeats");
        let mut want = canonical(&case["seats"]);
        if let Some(given) = case.get("linkedGiven") {
            got.push_str(&ask("linkedGiven"));
            want.push_str(&canonical(given));
        }
        if got == want {
            t.pass += 1;
        } else {
            t.fail += 1;
            t.problems.push(format!(
                "{name} case {}:\n  want {want}\n  got  {got}",
                case["id"]
            ));
        }
    }
    println!("  {name}: {} of {} pass", t.pass - before, cases.len());
    Ok(())
}

/// One rules area's cases: each `ask` through the door, its whole reply against `reply`.
fn run_rules(root: &Path, name: &str, t: &mut Tally) -> Result<(), String> {
    let text = fs::read_to_string(root.join(name)).map_err(|e| e.to_string())?;
    let doc: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let cases = doc["cases"].as_array().ok_or("no \"cases\" list")?;
    let before = t.pass;
    for case in cases {
        let got = engine::answer(&case["ask"].to_string());
        let want = canonical(&case["reply"]);
        if got == want {
            t.pass += 1;
        } else {
            t.fail += 1;
            t.problems.push(format!(
                "{name} case {}:\n  want {want}\n  got  {got}",
                case["id"]
            ));
        }
    }
    println!("  {name}: {} of {} pass", t.pass - before, cases.len());
    Ok(())
}

/// One file of step cases, joined to its week file's camps by case id.
fn run_steps(root: &Path, name: &str, t: &mut Tally) -> Result<(), String> {
    let read = |path: &str| -> Result<Value, String> {
        let text = fs::read_to_string(root.join(path)).map_err(|e| format!("{path}: {e}"))?;
        serde_json::from_str(&text).map_err(|e| format!("{path}: {e}"))
    };
    let doc = read(name)?;
    let week = doc["week"].as_str().ok_or("no \"week\" file named")?;
    let weeks = read(week)?;
    let camps = weeks["cases"]
        .as_array()
        .ok_or("its week file has no cases")?;
    let cases = doc["cases"].as_array().ok_or("no \"cases\" list")?;
    let (before_pass, before_fail) = (t.step_pass, t.step_fail);
    for case in cases {
        let id = &case["id"];
        let camp = camps
            .iter()
            .find(|c| c["id"] == *id)
            .map(|c| &c["camp"])
            .ok_or(format!("case {id} has no week case"))?;
        let steps = case["steps"]
            .as_array()
            .ok_or(format!("case {id} has no steps"))?;
        // Every ported step must be in every case, for each build it holds (`rulebook/ported-steps.json`;
        // the first always, a later one, GEN-8.4 or GEN-8.21, when the case has it), so a case
        // missing one fails instead of passing quietly; a setup step 1 stops has only step 1.
        let stopped = steps
            .iter()
            .any(|s| s["step"] == "1" && s["state"]["ok"] == false);
        let build_of = |s: &Value| s["build"].as_u64().unwrap_or(1);
        let mut builds: Vec<u64> = vec![1];
        for s in steps.iter().filter(|s| s["step"] != "1") {
            if !builds.contains(&build_of(s)) {
                builds.push(build_of(s));
            }
        }
        for ported in &t.ported {
            // Step 1 and the floor are once a Generate; the others once a build.
            let needed_in: &[u64] = if ported == "1" {
                &[1]
            } else if stopped {
                &[]
            } else if ported == "8.19-8.23" {
                &[1]
            } else {
                &builds
            };
            for build in needed_in {
                if !steps
                    .iter()
                    .any(|s| s["step"] == ported.as_str() && build_of(s) == *build)
                {
                    t.step_fail += 1;
                    t.problems.push(format!(
                        "{name} case {id} lacks ported step {ported} of build {build}"
                    ));
                }
            }
        }
        // The camp's weeks with their placed elective sets marked, as for step 9 (register 64).
        let request =
            json!({ "call": "steps", "camp": with_placed_in(camp, &["days", "imported"]) });
        let reply: Value =
            serde_json::from_str(&engine::answer(&request.to_string())).unwrap_or(Value::Null);
        let is_ported = |s: &Value| t.ported.iter().any(|p| s["step"] == p.as_str());
        let ran: Vec<&Value> = reply["answer"]
            .as_array()
            .map(|a| a.iter().filter(|s| is_ported(s)).collect())
            .unwrap_or_default();
        let held: Vec<&Value> = steps.iter().filter(|s| is_ported(s)).collect();
        let label = |s: &Value| match s["build"].as_u64() {
            Some(b) => format!("{} (build {b})", s["step"].as_str().unwrap_or_default()),
            None => s["step"].as_str().unwrap_or_default().to_owned(),
        };
        if ran.len() != held.len() {
            t.step_fail += 1;
            t.problems.push(format!(
                "{name} case {id}: the case holds {} ported steps, the Rust engine ran {}: {:?}",
                held.len(),
                ran.len(),
                ran.iter().map(|s| label(s)).collect::<Vec<_>>()
            ));
        }
        for step in steps {
            if !is_ported(step) {
                let step_name = step["step"].as_str().unwrap_or_default().to_owned();
                match t.step_not_yet.iter_mut().find(|(s, _)| *s == step_name) {
                    Some(entry) => entry.1 += 1,
                    None => t.step_not_yet.push((step_name, 1)),
                }
                continue;
            }
            let got = ran
                .iter()
                .find(|s| s["step"] == step["step"] && s["build"] == step["build"])
                .map_or_else(|| "nothing".to_owned(), |s| canonical(&s["state"]));
            let want = canonical(&step["state"]);
            if got == want {
                t.step_pass += 1;
            } else {
                t.step_fail += 1;
                t.problems.push(format!(
                    "{name} case {id} step {}:\n  want {want}\n  got  {got}",
                    label(step)
                ));
            }
        }
    }
    println!(
        "  {name}: steps ported {} pass, {} fail",
        t.step_pass - before_pass,
        t.step_fail - before_fail
    );
    Ok(())
}

/// The progress cases, one per week case (joined by id): each camp's points through the door's
/// `progress`, held as the case holds them: how many, the first and last three, the digest over
/// them all, and every point where the case keeps them (`rulebook/js/progress.js` progressOf).
fn run_progress(root: &Path, t: &mut Tally) -> Result<(), String> {
    let read = |path: &Path| -> Result<Value, String> {
        let text = fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
        serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))
    };
    let mut camps: Vec<(Value, Value)> = Vec::new();
    let mut weeks = Vec::new();
    list(root, &root.join(WEEK), &mut weeks).map_err(|e| e.to_string())?;
    for file in weeks {
        for c in read(&root.join(&file))?["cases"]
            .as_array()
            .into_iter()
            .flatten()
        {
            camps.push((c["id"].clone(), c["camp"].clone()));
        }
    }
    let doc = read(&root.join(PROGRESS))?;
    let cases = doc["cases"].as_array().ok_or("no \"cases\" list")?;
    for (id, _) in &camps {
        if !cases.iter().any(|c| c["id"] == *id) {
            t.progress_fail += 1;
            t.problems.push(format!(
                "{PROGRESS}: week case {id} has no progress case (make it again)"
            ));
        }
    }
    for case in cases {
        let id = &case["id"];
        let camp = camps
            .iter()
            .find(|(c, _)| c == id)
            .map(|(_, camp)| camp)
            .ok_or(format!("progress case {id} has no week case"))?;
        let request =
            json!({ "call": "progress", "camp": with_placed_in(camp, &["days", "imported"]) });
        let reply: Value =
            serde_json::from_str(&engine::answer(&request.to_string())).unwrap_or(Value::Null);
        let points = reply["answer"].as_array().cloned().unwrap_or_default();
        let mut got = progress_held(&points);
        if case.get("points").is_some() {
            got["points"] = Value::Array(points);
        }
        let mut want = case.clone();
        if let Some(w) = want.as_object_mut() {
            w.remove("id");
        }
        let (got, want) = (canonical(&got), canonical(&want));
        if got == want {
            t.progress_pass += 1;
        } else {
            t.progress_fail += 1;
            t.problems.push(format!(
                "{PROGRESS} case {id}:\n  want {want}\n  got  {got}"
            ));
        }
    }
    println!("  {PROGRESS}: {} of {} pass", t.progress_pass, cases.len());
    Ok(())
}

/// What a progress case holds of a camp's points (`rulebook/js/progress.js` progressOf).
fn progress_held(points: &[Value]) -> Value {
    json!({
        "count": points.len(),
        "first": points.iter().take(3).collect::<Vec<_>>(),
        "last": points.iter().skip(points.len().saturating_sub(3)).collect::<Vec<_>>(),
        "digest": engine::steps::fnv64(&canonical(&Value::Array(points.to_vec()))),
    })
}

/// The run cases: each camp at each amount of work it holds, every part of the run compared.
fn run_runs(root: &Path, t: &mut Tally) -> Result<(), String> {
    let text = fs::read_to_string(root.join(RUNS)).map_err(|e| e.to_string())?;
    let doc: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let (before, mut ran) = (t.pass, 0);
    for case in doc["cases"].as_array().ok_or("no \"cases\" list")? {
        let camp = with_placed_in(&case["camp"], &["days", "imported"]);
        // A camp the door refuses (GEN-1.14).
        if let Some(problem) = case.get("refused") {
            let request = json!({ "call": "generate", "camp": camp });
            let got = engine::answer(&request.to_string());
            let want = canonical(&json!({ "failure": { "kind": "refused", "problem": problem } }));
            ran += 1;
            if got == want {
                t.pass += 1;
            } else {
                t.fail += 1;
                t.problems.push(format!(
                    "{RUNS} case {}:\n  want {want}\n  got  {got}",
                    case["id"]
                ));
            }
            continue;
        }
        for run in case["runs"].as_array().ok_or("a case has no \"runs\"")? {
            let work = run["work"].as_u64().ok_or("a run has no \"work\"")?;
            let mut week = engine::week::generate_within(&camp, work);
            let checks = week.as_object_mut().and_then(|w| w.remove("ruleChecks"));
            let got = json!({
                "steps": engine::steps::steps_within(&camp, work),
                "progress": progress_held(&engine::steps::progress_within(&camp, work)),
                "week": without_placed(&week),
                "ruleChecks": checks,
            });
            // The first part that differs, in the order a run makes them.
            let differs = ["steps", "progress", "week", "ruleChecks"]
                .into_iter()
                .find(|part| canonical(&got[*part]) != canonical(&run[*part]));
            ran += 1;
            if let Some(part) = differs {
                t.fail += 1;
                t.problems.push(format!(
                    "{RUNS} case {}, work {work}, {part}:\n  want {}\n  got  {}",
                    case["id"],
                    canonical(&run[part]),
                    canonical(&got[part])
                ));
            } else {
                t.pass += 1;
            }
        }
    }
    println!("  {RUNS}: {} of {ran} pass", t.pass - before);
    Ok(())
}

/// The entries of `work.json`: `[id, ruleChecks]`.
fn work_entries(root: &Path) -> Result<Vec<Value>, String> {
    let text = fs::read_to_string(root.join(WORK)).map_err(|e| format!("{WORK}: {e}"))?;
    let doc: Value = serde_json::from_str(&text).map_err(|e| format!("{WORK}: {e}"))?;
    doc["work"]
        .as_array()
        .cloned()
        .ok_or_else(|| "work.json has no \"work\" list".to_owned())
}

/// The work entries whose week case no longer exists, by id: a stale `work.json` fails the run.
fn stray_work(work: &[Value], week_ids: &[Value]) -> Vec<String> {
    work.iter()
        .filter(|w| !week_ids.contains(&w[0]))
        .map(|w| w[0].to_string())
        .collect()
}

/// One file of week cases: each camp's whole Generate.
fn run_week(root: &Path, name: &str, t: &mut Tally) -> Result<(), String> {
    let text = fs::read_to_string(root.join(name)).map_err(|e| e.to_string())?;
    let doc: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let cases = doc["cases"].as_array().ok_or("no \"cases\" list")?;
    let work = work_entries(root)?;
    let before = t.pass;
    for case in cases {
        let id = &case["id"];
        t.week_ids.push(id.clone());
        // The camp's weeks with their placed elective sets marked (register 64).
        let request = json!({
            "call": "generate",
            "camp": with_placed_in(&case["camp"], &["days", "imported"]),
        });
        let reply: Value =
            serde_json::from_str(&engine::answer(&request.to_string())).unwrap_or(Value::Null);
        let mut week = reply["answer"].clone();
        let checks = week
            .as_object_mut()
            .and_then(|w| w.remove("ruleChecks"))
            .unwrap_or(Value::Null);
        // A setup step 1 stops answers no count: null in the file, none from the door.
        let want_checks = work
            .iter()
            .find(|w| w[0] == *id)
            .map(|w| w[1].clone())
            .ok_or(format!("case {id} has no run work in {WORK}"))?;
        let got = canonical(&without_placed(&week));
        let want = canonical(&case["week"]);
        if checks != want_checks {
            t.fail += 1;
            t.problems.push(format!(
                "{name} case {id}: the run's rule checks: want {want_checks}, got {checks}"
            ));
        } else if got == want {
            t.pass += 1;
        } else {
            t.fail += 1;
            t.problems
                .push(format!("{name} case {id}:\n  want {want}\n  got  {got}"));
        }
    }
    println!("  {name}: {} of {} pass", t.pass - before, cases.len());
    Ok(())
}

/// One file of step 9 cases, joined to its week file's cases by id.
fn run_why(root: &Path, name: &str, t: &mut Tally) -> Result<(), String> {
    let read = |path: &str| -> Result<Value, String> {
        let text = fs::read_to_string(root.join(path)).map_err(|e| format!("{path}: {e}"))?;
        serde_json::from_str(&text).map_err(|e| format!("{path}: {e}"))
    };
    let doc = read(name)?;
    let week = doc["week"].as_str().ok_or("no \"week\" file named")?;
    let weeks = read(week)?;
    let weeks = weeks["cases"]
        .as_array()
        .ok_or("its week file has no cases")?;
    let (before_pass, before_fail) = (t.step_pass, t.step_fail);
    for case in doc["cases"].as_array().ok_or("no \"cases\" list")? {
        let id = &case["id"];
        let wk = weeks
            .iter()
            .find(|c| c["id"] == *id)
            .ok_or(format!("case {id} has no week case"))?;
        let why = &case["why"];
        let request = json!({
            "call": "writeWhy",
            "camp": wk["camp"],
            "week": with_placed(&wk["week"]),
            "given": why["given"],
        });
        let reply: Value =
            serde_json::from_str(&engine::answer(&request.to_string())).unwrap_or(Value::Null);
        let got = canonical(&reply["answer"]);
        let want = canonical(&why["state"]);
        if got == want {
            t.step_pass += 1;
        } else {
            t.step_fail += 1;
            t.problems.push(format!(
                "{name} case {id} step 9:\n  want {want}\n  got  {got}"
            ));
        }
    }
    println!(
        "  {name}: step 9 {} pass, {} fail",
        t.step_pass - before_pass,
        t.step_fail - before_fail
    );
    Ok(())
}

/// The week with each elective set placed on its grid marked `placed: true`, exactly where
/// today's engine reads "placed" from the record id's shape (`checks.js` PLACED_ELECTIVE: 15 or
/// 18 letters and digits, on the item's identity). The Rust engine takes it as data (register
/// 64); only this runner, standing in for a platform's records, still reads the shape.
fn with_placed(week: &Value) -> Value {
    with_placed_in(week, &["days"])
}

/// The days under each of `keys` (a week's `days`, a camp's `days` and `imported`), their elective
/// sets marked as [`with_placed`] marks them.
fn with_placed_in(week: &Value, keys: &[&str]) -> Value {
    let mut week = week.clone();
    for key in keys {
        if let Some(days) = week.get_mut(*key).and_then(Value::as_array_mut) {
            for day in days {
                if let Some(items) = day.get_mut("items").and_then(Value::as_array_mut) {
                    for item in items {
                        if let (true, Some(obj)) = (shaped(item), item.as_object_mut()) {
                            obj.insert("placed".into(), Value::Bool(true));
                        }
                    }
                }
            }
        }
    }
    week
}

/// Whether an item is an elective set by today's Salesforce-id shape (`checks.js`
/// PLACED_ELECTIVE: 15 or 18 letters and digits, on the item's identity): the items the runner
/// marks.
fn shaped(item: &Value) -> bool {
    engine::grid::identity(item)
        .strip_prefix("E:")
        .is_some_and(|id| {
            (id.len() == 15 || id.len() == 18) && id.bytes().all(|c| c.is_ascii_alphanumeric())
        })
}

/// The answer's week with the marks [`with_placed_in`] made taken off again: the runner's stand-in
/// for a platform's records, never part of what the case compares. Only those marks: a `placed`
/// on any other item stays, so an engine that added one fails its case.
fn without_placed(week: &Value) -> Value {
    let mut week = week.clone();
    if let Some(days) = week.get_mut("days").and_then(Value::as_array_mut) {
        for day in days {
            if let Some(items) = day.get_mut("items").and_then(Value::as_array_mut) {
                for item in items {
                    let marked = shaped(item) && item.get("placed") == Some(&Value::Bool(true));
                    if let (true, Some(obj)) = (marked, item.as_object_mut()) {
                        obj.remove("placed");
                    }
                }
            }
        }
    }
    week
}

#[cfg(test)]
mod tests {
    use super::{stray_work, without_placed};
    use serde_json::json;

    /// Only the runner's own marks come off: a `placed` on an activity stays, so it is compared.
    #[test]
    fn takes_off_only_the_marks_it_made() {
        let week = json!({ "days": [{ "items": [
            { "kind": "E", "id": "a0000000000001E", "placed": true },
            { "kind": "A", "id": "swim", "placed": true },
        ] }] });
        assert_eq!(
            without_placed(&week),
            json!({ "days": [{ "items": [
                { "kind": "E", "id": "a0000000000001E" },
                { "kind": "A", "id": "swim", "placed": true },
            ] }] })
        );
    }

    /// A work entry whose week case is gone is named.
    #[test]
    fn names_work_with_no_week_case() {
        let work = [json!(["a", 1]), json!(["gone", 2])];
        assert_eq!(
            stray_work(&work, &[json!("a")]),
            vec!["\"gone\"".to_owned()]
        );
    }
}
