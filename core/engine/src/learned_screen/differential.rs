//! Convention point 5: the typed learned screen against the old one ([`super::reference`]),
//! answer for answer: every recorded `learnedScreen` case as it is, then the seeded random requests
//! of [`super::requests`], one of every call. Both answer each; the answers must be equal, byte for
//! byte. (To be deleted with the old one: today's JavaScript is held to the same requests by
//! `rulebook/differential/__tests__/learned-screen.test.js`.)
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

use serde_json::Value;

use crate::canonical::canonical;
use crate::random::Mulberry32;

use super::reference::screen as old;
use super::requests::{CALLS, Draw, ask_of, pools, recorded, seeds};

fn old_of(request: &Value) -> Value {
    match request["call"].as_str().unwrap() {
        "learnedDescribe" => old::ask_describe(request),
        "learnedRow" => old::ask_row(request),
        "learnedPatternRows" => old::ask_pattern_rows(request),
        "learnedBuiltIn" => old::ask_built_in(request),
        "learnedMatches" => old::ask_matches(request),
        "learnedIsAnswer" => old::ask_is_answer(request),
        "learnedHistory" => old::ask_history(request),
        other => panic!("{other}"),
    }
}

fn call(request: &Value) -> (String, String) {
    assert!(CALLS.iter().any(|c| Some(c.0) == request["call"].as_str()));
    (canonical(&old_of(request)), canonical(&ask_of(request)))
}

/// Where two texts first part, for the report.
fn parting(a: &str, b: &str) -> String {
    let at = a
        .char_indices()
        .zip(b.chars())
        .find(|((_, x), y)| x != y)
        .map_or(a.len().min(b.len()), |((i, _), _)| i);
    let from = at.saturating_sub(200);
    format!(
        "old …{}\nnew …{}",
        a.get(from..(at + 200).min(a.len())).unwrap_or(""),
        b.get(from..(at + 200).min(b.len())).unwrap_or("")
    )
}

#[test]
fn recorded_cases_answer_the_same() {
    for (id, ask) in recorded() {
        let (o, n) = call(&ask);
        assert!(o == n, "{id}:\n{}", parting(&o, &n));
    }
}

#[test]
fn random_requests_answer_the_same() {
    let cases = recorded();
    let p = pools(&cases);
    let (seeds, from) = seeds();
    for seed in from..from + seeds {
        let mut d = Draw {
            r: Mulberry32::new(seed),
            p: &p,
        };
        for request in d.requests() {
            let (o, n) = call(&request);
            assert!(
                o == n,
                "seed {seed}, {}:\n{}\nrequest {request}",
                request["call"],
                parting(&o, &n)
            );
        }
    }
}
