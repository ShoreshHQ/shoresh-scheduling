//! Convention point 5: the typed patterns and suggestions against the old ones
//! ([`super::reference`]), answer for answer: every rulebook ask on patterns as it is, the rows of
//! every "What Shoresh has learned" case, then the seeded random asks of [`super::random`], one of
//! every kind, and the request errors in the old order. (To be deleted with the old copy.)
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::indexing_slicing)]

use serde_json::{Value, json};

use crate::canonical::canonical;
use crate::failure::Failure;
use crate::random::Mulberry32;

use super::random::{CALLS, Draw, ask, new, new_patterns, rulebook_asks};
use super::reference::{patterns as old_p, suggestions as old_s};

fn render(r: Result<Value, Failure>) -> String {
    match r {
        Ok(v) => canonical(&v),
        Err(f) => format!("error {f:?}"),
    }
}

/// The old door's answer.
fn old(request: &Value) -> String {
    render(match request["call"].as_str().unwrap_or("") {
        "patternTemplates" => Ok(old_p::ask_templates(request)),
        "patterns" => old_p::ask_patterns(request),
        "patternSuggestions" => old_s::ask_suggestions(request),
        "builtInSuggestion" => Ok(old_s::ask_built_in(request)),
        "autoAnswers" => old_s::ask_auto_answers(request),
        "withLearning" => old_s::ask_with_learning(request),
        "whose" => Ok(old_s::ask_whose(request)),
        "fromAnswers" => old_s::ask_from_answers(request),
        "staleAuto" => old_s::ask_stale_auto(request),
        "autoAppliedIn" => old_s::ask_auto_applied_in(request),
        other => panic!("not a patterns call: {other}"),
    })
}

/// The shared helpers the other screens use, old against new, on the rows of a request.
fn helpers(rows: &[Value]) -> (String, String) {
    let mut o = vec![canonical(&Value::Array(old_p::patterns_of(rows)))];
    let mut n = vec![canonical(&Value::Array(new_patterns(rows)))];
    for r in rows {
        o.push(format!("{:?}", old_p::time(r).to_bits()));
        n.push(format!("{:?}", super::time(r).to_bits()));
        for k in ["answeredOn", "savedAt", "byName"] {
            o.push(old_s::short_date(r.get(k)));
            n.push(super::short_date(r.get(k)));
        }
        let q = r
            .get("key")
            .map(|k| crate::js::text(Some(k)))
            .unwrap_or_default();
        o.push(format!("{:?}", old_p::key_parts(&q)));
        n.push(format!("{:?}", super::key_parts(&q)));
    }
    let mut names: Vec<Option<String>> = rows
        .iter()
        .map(|r| r.get("byName").and_then(Value::as_str).map(str::to_string))
        .collect();
    let mut names2 = names.clone();
    old_s::in_order(&mut names);
    super::in_order(&mut names2);
    o.push(format!("{names:?}"));
    n.push(format!("{names2:?}"));
    let flat: Vec<String> = names.into_iter().flatten().collect();
    o.push(old_s::join_names(&flat, flat.len() + rows.len() % 3));
    n.push(super::join_names(&flat, flat.len() + rows.len() % 3));
    (o.join("\n"), n.join("\n"))
}

/// Where two texts first part, for the report.
fn parting(a: &str, b: &str) -> String {
    let at = a
        .char_indices()
        .zip(b.chars())
        .find(|((_, x), y)| x != y)
        .map_or(a.len().min(b.len()), |((i, _), _)| i);
    let from = at.saturating_sub(200);
    let cut = |s: &str| {
        let mut f = from.min(s.len());
        while !s.is_char_boundary(f) {
            f -= 1;
        }
        let mut t = (at + 200).min(s.len());
        while !s.is_char_boundary(t) {
            t += 1;
        }
        s.get(f..t).unwrap().to_string()
    };
    format!("old …{}\nnew …{}", cut(a), cut(b))
}

#[test]
fn rulebook_asks_answer_as_before() {
    let mut n = 0;
    for (id, request) in rulebook_asks("patterns") {
        let (o, w) = (old(&request), new(&request));
        assert!(o == w, "case {id}\n{}", parting(&o, &w));
        n += 1;
    }
    for (id, request) in rulebook_asks("learnedScreen") {
        for field in ["rows", "answers"] {
            if let Some(rows) = request[field].as_array() {
                let (o, w) = helpers(rows);
                assert!(o == w, "case {id}\n{}", parting(&o, &w));
                n += 1;
            }
        }
    }
    assert!(n > 288, "{n} cases");
}

#[test]
fn random_asks_answer_as_before() {
    let seeds: u32 = std::env::var("DIFF_SEEDS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(2000);
    let from: u32 = std::env::var("DIFF_FROM")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(1);
    for seed in from..from + seeds {
        for (k, call) in CALLS.iter().enumerate() {
            let mut r = Draw(Mulberry32::new(
                seed.wrapping_mul(31).wrapping_add(k as u32),
            ));
            let request = ask(&mut r, call);
            let (o, w) = (old(&request), new(&request));
            assert!(o == w, "seed {seed}, {call}\n{}", parting(&o, &w));
            if let Some(rows) = request["rows"]
                .as_array()
                .or_else(|| request["supporters"].as_array())
            {
                let (o, w) = helpers(rows);
                assert!(o == w, "seed {seed}, {call}, helpers\n{}", parting(&o, &w));
            }
        }
    }
}

/// The request-error order, held to the old door for every pair of neighbouring fields.
#[test]
fn request_errors_in_the_old_order() {
    let pairs: [(&str, &[&str]); 6] = [
        ("patternSuggestions", &["cards", "rows", "remembered"]),
        ("autoAnswers", &["cards", "rows", "remembered", "undone"]),
        (
            "withLearning",
            &["remember", "cards", "suggestions", "auto"],
        ),
        ("staleAuto", &["auto", "cards"]),
        ("autoAppliedIn", &["remember", "auto"]),
        ("fromAnswers", &["supporters"]),
    ];
    let objects = ["remembered", "suggestions", "auto"];
    let wrong = |f: &str| {
        if objects.contains(&f) {
            json!([])
        } else {
            json!({})
        }
    };
    for (call, fields) in pairs {
        for pair in fields.windows(2) {
            let mut req = json!({"call": call});
            req[pair[0]] = wrong(pair[0]);
            req[pair[1]] = wrong(pair[1]);
            assert_eq!(new(&req), old(&req), "{call} {pair:?}");
        }
    }
}
