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

/// Case folders not ported yet: every file in them is counted, none is run.
const NOT_YET_PORTED: &[&str] = &["week/"];

struct Tally {
    pass: usize,
    fail: usize,
    not_yet: usize,
    not_yet_files: usize,
    problems: Vec<String>,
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
    let mut t = Tally {
        pass: 0,
        fail: 0,
        not_yet: 0,
        not_yet_files: 0,
        problems: Vec::new(),
    };
    for name in &files {
        if let Err(e) = run_file(&root, name, &mut t) {
            t.problems.push(format!("{name}: {e}"));
        }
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
    for p in &t.problems {
        eprintln!("FAIL {p}");
    }
    if t.pass == 0 {
        eprintln!(
            "FAIL no ported case ran: is {} the rulebook?",
            root.display()
        );
    }
    if t.problems.is_empty() && t.fail == 0 && t.pass > 0 {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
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
