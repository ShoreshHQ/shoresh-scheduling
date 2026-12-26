//! SCRATCH, never committed: the typed learned screen against the corpus's recorded JavaScript
//! answers (the stand-in for the WebAssembly differential in a mutation run).
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

use std::fs;

use serde_json::Value;

use crate::canonical::canonical;

fn ask(request: &Value) -> Value {
    match request["call"].as_str().unwrap() {
        "learnedDescribe" => super::ask_describe(request),
        "learnedRow" => super::ask_row(request),
        "learnedPatternRows" => super::ask_pattern_rows(request),
        "learnedBuiltIn" => super::ask_built_in(request),
        "learnedMatches" => super::ask_matches(request),
        "learnedIsAnswer" => super::ask_is_answer(request),
        "learnedHistory" => super::ask_history(request),
        other => panic!("{other}"),
    }
}

#[test]
fn replay_matches_javascript() {
    let Ok(path) = std::env::var("CORPUS") else {
        return;
    };
    let mut differ = Vec::new();
    let mut threw = 0;
    for line in fs::read_to_string(path).unwrap().lines() {
        let d: Value = serde_json::from_str(line).unwrap();
        let js = d["js"].as_str().unwrap();
        if js.starts_with("threw:") {
            threw += 1;
            continue;
        }
        let rust = format!("{{\"answer\":{}}}", canonical(&ask(&d["request"])));
        if rust != js {
            differ.push(d["id"].as_str().unwrap().to_owned());
        }
    }
    eprintln!("replay: {threw} threw in JavaScript, {} differ", differ.len());
    assert!(differ.is_empty(), "{:?}", &differ[..differ.len().min(10)]);
}
