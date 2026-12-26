//! Convention point 5: the typed patterns and suggestions against the old ones
//! ([`super::reference`]), answer for answer. Every rulebook ask on patterns as it is, the rows
//! of every "What Shoresh has learned" case, then seeded random asks of every kind: remembered
//! answers drawn from numbered names, meals, camp words, names alike, lists and groups, with
//! forgotten patterns, ties in time, odd dates, odd shapes and rows that are not objects; cards
//! with odd ids, options and shapes; fields of the wrong kind. Both answer each; the answers must
//! be equal, byte for byte. The random asks must reach every rule (see [`Reached`]). Then
//! invariants that don't lean on the old code, and request errors in the old order.
//!
//! `DIFF_SEEDS` sets how many random asks of each kind (2,000 by default), `DIFF_FROM` the first
//! seed.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_precision_loss
)]

use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

use serde_json::{Value, json};

use crate::canonical::canonical;
use crate::failure::Failure;
use crate::random::Mulberry32;

use super::reference::{patterns as old_p, suggestions as old_s};

/// The calls this area answers.
const CALLS: [&str; 10] = [
    "patternTemplates",
    "patterns",
    "patternSuggestions",
    "builtInSuggestion",
    "autoAnswers",
    "withLearning",
    "whose",
    "fromAnswers",
    "staleAuto",
    "autoAppliedIn",
];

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

/// The typed door's answer.
fn new(request: &Value) -> String {
    render(match request["call"].as_str().unwrap_or("") {
        "patternTemplates" => Ok(super::ask_templates(request)),
        "patterns" => super::ask_patterns(request),
        "patternSuggestions" => super::ask_suggestions(request),
        "builtInSuggestion" => Ok(super::ask_built_in(request)),
        "autoAnswers" => super::ask_auto_answers(request),
        "withLearning" => super::ask_with_learning(request),
        "whose" => Ok(super::ask_whose(request)),
        "fromAnswers" => super::ask_from_answers(request),
        "staleAuto" => super::ask_stale_auto(request),
        "autoAppliedIn" => super::ask_auto_applied_in(request),
        other => panic!("not a patterns call: {other}"),
    })
}

/// The typed `patterns_of` on these rows, written as the door writes it.
fn new_patterns(rows: &[Value]) -> Vec<Value> {
    super::ask_patterns(&json!({ "rows": rows }))
        .unwrap()
        .as_array()
        .cloned()
        .unwrap()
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

fn rulebook_asks(area: &str) -> Vec<(String, Value)> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../rulebook/cases")
        .join(area)
        .join("cases.json");
    let doc: Value = serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap();
    doc["cases"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| (c["id"].as_str().unwrap_or("").to_owned(), c["ask"].clone()))
        .collect()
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

/// The seeded draws a random ask is made with.
struct Draw(Mulberry32);

impl Draw {
    fn f(&mut self) -> f64 {
        self.0.next_draw()
    }
    fn chance(&mut self, p: f64) -> bool {
        self.f() < p
    }
    fn below(&mut self, n: usize) -> usize {
        ((self.f() * n as f64) as usize).min(n.saturating_sub(1))
    }
    fn of<T: Clone>(&mut self, list: &[T]) -> T {
        list[self.below(list.len())].clone()
    }
}

const STEMS: [&str; 14] = [
    "Lunch",
    "Snack",
    "Menucha",
    "Swim",
    "Swimming",
    "Arts & Crafts",
    "arts and crafts",
    "Music",
    "Musik",
    "Bunk A",
    "Bunk B",
    "Ab",
    "Group 2A",
    "Caf\u{e9}",
];
const WORDS: [&str; 12] = [
    "Carpool",
    "Car Pool",
    "Flag",
    "Shabbat",
    "Oneg",
    "Archery",
    "Ropes",
    "Line-Up",
    "Gaga",
    "Snack Shack",
    "Bus",
    "All Camp Program",
];
const KINDS: [&str; 3] = ["fixed", "recurring", "activity"];

/// A name a camp might write.
fn name(r: &mut Draw) -> String {
    let base = if r.chance(0.6) {
        r.of(&STEMS)
    } else {
        r.of(&WORDS)
    }
    .to_string();
    let spaced = match r.below(8) {
        0 => format!(" {base}\u{a0}"),
        1 => base.to_uppercase(),
        2 => format!("{base}\t"),
        _ => base,
    };
    match r.below(6) {
        0 | 1 => format!("{spaced} {}", 1 + r.below(12)),
        2 => format!("{spaced}{}", r.below(3)),
        3 => format!("{spaced} 0{}", r.below(10)),
        _ => spaced,
    }
}

/// A remembered question's key.
fn question(r: &mut Draw) -> String {
    let programs = ["", "Day Camp", "Teen|Travel", "Mini\\Camp", "day  camp"];
    match r.below(12) {
        0..=4 => {
            let program = r.of(&programs);
            if program.is_empty() && r.chance(0.5) {
                format!("kind|{}", name(r))
            } else {
                format!("kind|{}|{program}", name(r))
            }
        }
        5 => format!("kin\\d|{}|{}", name(r), r.of(&programs)),
        6 | 7 => {
            let fam = r.of(&["activity", "place", "", "a\\|b"]);
            let pairs = [
                ("Swim", "Swimming"),
                ("Music", "Musik"),
                ("Art", "Arts"),
                ("Canoe", "Canoes"),
                ("Tenis", "Tennis"),
            ];
            let (a, b) = if r.chance(0.4) {
                let (a, b) = r.of(&pairs);
                (a.to_string(), b.to_string())
            } else {
                (name(r), name(r))
            };
            let b = if r.chance(0.2) { a.to_lowercase() } else { b };
            format!("similar|{fam}|x|y|{a}|{b}")
        }
        8 => format!(
            "list|{}",
            r.of(&[
                "Swim; Art",
                "Swim, Art",
                "Swim / Art",
                "Swim/Art",
                "Swim /Art",
                "Swim"
            ])
        ),
        9 => format!("split|{}", r.of(&["Bunk 1", "", "Teens"])),
        10 => {
            let t = r.of(&["numbered", "meal", "spelling", "list", "together"]);
            let a = r.of(&[
                "lunch",
                "meal",
                "snack",
                "activity|spelling",
                ";",
                "group",
                "meal|day camp",
            ]);
            if r.chance(0.2) {
                format!("pattern|{t}")
            } else {
                format!("pattern|{t}|{a}")
            }
        }
        _ => r
            .of(&[
                "",
                "kind",
                "kind|",
                "similar|a",
                "x|y",
                "list|",
                "kind||Day Camp",
            ])
            .to_string(),
    }
}

fn answer_for(r: &mut Draw, q: &str, lean: &str) -> Value {
    if r.chance(0.08) {
        return r.of(&[Value::Null, json!(1), json!(["fixed"]), json!("")]);
    }
    let s = if q.starts_with("kind") || q.starts_with("kin\\") {
        if r.chance(0.75) {
            lean.to_string()
        } else {
            r.of(&KINDS).to_string()
        }
    } else if q.starts_with("similar") {
        r.of(&["a", "a", "b", "different", "maybe"]).to_string()
    } else if q.starts_with("list") {
        r.of(&["one", "one", "several", "x"]).to_string()
    } else if q.starts_with("split") {
        r.of(&["split", "keep", "keep"]).to_string()
    } else {
        r.of(&KINDS).to_string()
    };
    Value::from(s)
}

fn date(r: &mut Draw, imports: &[String]) -> Value {
    if r.chance(0.85) {
        return Value::from(r.of(imports));
    }
    r.of(&[
        Value::Null,
        json!(""),
        json!("bad"),
        json!(1_782_864_000_000_i64),
        json!(-1),
        json!(true),
        json!("2026-02-30"),
        json!("2026-07-01"),
        json!("+002026-07-01T00:00:00Z"),
        json!("2026-07-01T12:00:00+02:00"),
        json!("2026-13-01"),
        json!("2026-07-00"),
    ])
}

fn truthyish(r: &mut Draw) -> Value {
    r.of(&[
        Value::Null,
        json!(true),
        json!(false),
        json!(1),
        json!(0),
        json!(""),
        json!("y"),
    ])
}

/// The name a camp keeps answering about, now and then, so patterns grow steady.
fn focus(r: &mut Draw) -> Option<&'static str> {
    r.chance(0.5)
        .then(|| r.of(&["Lunch", "Swim", "Flagpole", "Snack"]))
}

/// A question about the focus name, when there is one.
fn focused(r: &mut Draw, focus: Option<&str>) -> Option<String> {
    let f = focus.filter(|_| r.chance(0.6))?;
    Some(match r.below(5) {
        0 => format!("similar|activity|x|y|{f}|{f}s"),
        _ => format!("kind|{f} {}|", 1 + r.below(9)),
    })
}

/// A camp's remembered answers.
fn rows(r: &mut Draw, focus: Option<&str>) -> Vec<Value> {
    let imports: Vec<String> = (0..1 + r.below(4))
        .map(|i| {
            format!(
                "2026-0{}-{:02}T1{}:00:00Z",
                6 + r.below(3),
                1 + i * 3,
                r.below(3)
            )
        })
        .collect();
    let lean = r.of(&KINDS);
    let shapes = [
        json!("name"),
        json!("name"),
        json!(""),
        Value::Null,
        json!("list"),
        json!({"a": 1}),
        json!(["x"]),
        json!(0),
        json!(2),
    ];
    let n = r.below(26);
    let mut out = Vec::new();
    for _ in 0..n {
        if r.chance(0.04) {
            out.push(r.of(&[
                Value::Null,
                json!("kind|Lunch 2"),
                json!(3),
                json!(false),
                json!([]),
            ]));
            continue;
        }
        let (q, steady) = match focused(r, focus) {
            Some(q) => (q, true),
            None => (question(r), false),
        };
        let mut row = serde_json::Map::new();
        let key_field = if r.chance(0.15) { "question" } else { "key" };
        row.insert(key_field.into(), Value::from(q.clone()));
        if r.chance(0.05) {
            row.insert("key".into(), Value::Null);
        }
        row.insert("answer".into(), answer_for(r, &q, lean));
        row.insert("savedAt".into(), date(r, &imports));
        if r.chance(0.3) {
            row.insert("fromLearned".into(), truthyish(r));
        }
        if r.chance(0.4) {
            row.insert("fromSuggestion".into(), truthyish(r));
        }
        if steady && r.chance(0.9) {
            row.insert("shape".into(), json!("name"));
        } else if r.chance(0.7) {
            row.insert("shape".into(), r.of(&shapes));
        }
        if r.chance(0.5) {
            row.insert("byYou".into(), truthyish(r));
        }
        if r.chance(0.7) {
            row.insert(
                "byName".into(),
                r.of(&[
                    json!("Dana Levi"),
                    json!(" Ari\u{a0}Ben "),
                    json!(""),
                    json!(7),
                    Value::Null,
                ]),
            );
        }
        if r.chance(0.7) {
            row.insert("answeredOn".into(), date(r, &imports));
        }
        if r.chance(0.05) {
            row.insert("verdict".into(), json!("old"));
            row.insert("name".into(), json!("old name"));
        }
        out.push(Value::Object(row));
    }
    out
}

/// An import's questions.
fn cards(r: &mut Draw, focus: Option<&str>) -> Vec<Value> {
    (0..r.below(10))
        .map(|_| {
            let mut c = serde_json::Map::new();
            let id = match (r.below(12), focused(r, focus)) {
                (0, _) => Value::Null,
                (1, _) => json!(7),
                (2, _) => json!(""),
                (_, Some(q)) => Value::from(q),
                _ => Value::from(question(r)),
            };
            if !r.chance(0.05) {
                c.insert("id".into(), id);
            }
            let mut options: Vec<Value> = KINDS.iter().filter(|_| r.chance(0.8)).map(|k| json!({"value": k})).collect();
            for extra in [json!({"value": "a"}), json!({"value": "same"}), json!({"value": "different"}), json!({"value": "one"}), json!({"value": "several"}), json!({"value": "keep"}), json!({"value": "split"}), json!("fixed"), json!({"value": {"x": 1}}), json!({})] {
                if r.chance(0.3) {
                    options.push(extra);
                }
            }
            if !r.chance(0.05) {
                c.insert("options".into(), Value::Array(options));
            }
            if r.chance(0.7) {
                let learn = match r.below(5) {
                    0 => json!(0),
                    1 => json!({"same": r.of(&[json!("a"), json!(""), Value::Null, json!("b")])}),
                    _ => json!({
                        "shape": r.of(&[json!("name"), json!("name"), json!("name"), json!("list"), json!(""), json!({"a": 1}), json!(2)]),
                        "same": r.of(&[json!("a"), json!("b"), json!("")]),
                    }),
                };
                c.insert("learn".into(), learn);
            }
            if r.chance(0.2) {
                c.insert("answer".into(), truthyish(r));
            }
            Value::Object(c)
        })
        .collect()
}

/// A field of the wrong kind, now and then: a list for an object or the other way round.
fn maybe_bad(r: &mut Draw, good: Value, list: bool) -> Value {
    if r.chance(0.04) {
        if list {
            r.of(&[json!({}), json!("x"), json!(3)])
        } else {
            r.of(&[json!([]), json!("x"), json!(true)])
        }
    } else if r.chance(0.04) {
        Value::Null
    } else {
        good
    }
}

/// An object by card id: some cards' ids, with offers that are and are not there.
fn by_ids(r: &mut Draw, cards: &[Value], real: Option<&Value>) -> Value {
    let mut m = real.and_then(Value::as_object).cloned().unwrap_or_default();
    for c in cards {
        if r.chance(0.3) {
            let key = crate::js::text(c.get("id"));
            m.insert(
                key,
                r.of(&[
                    json!({"value": "fixed", "from": "pattern"}),
                    json!({"value": "a"}),
                    json!({}),
                    json!(0),
                    json!(""),
                    json!(1),
                    json!({"value": null}),
                ]),
            );
        }
    }
    if r.chance(0.3) {
        m.insert("gone|question".into(), json!({"value": "fixed"}));
    }
    if r.chance(0.1) {
        m.insert("undefined".into(), json!({"value": "fixed"}));
    }
    Value::Object(m)
}

fn remember(r: &mut Draw, cards: &[Value]) -> Vec<Value> {
    let kept: Vec<&Value> = cards.iter().filter(|_| r.chance(0.7)).collect();
    let mut out: Vec<Value> = kept
        .into_iter()
        .map(|c| {
            let mut e = json!({"answer": r.of(&[json!("fixed"), json!("a"), json!("recurring"), Value::Null]), "extra": 1});
            if let Some(id) = c.get("id") {
                e["key"] = id.clone();
            }
            if r.chance(0.1) {
                e.as_object_mut().unwrap().remove("answer");
            }
            e
        })
        .collect();
    if r.chance(0.2) {
        out.push(json!("not an entry"));
    }
    out
}

/// One random ask of this kind.
fn ask(r: &mut Draw, call: &str) -> Value {
    let f = focus(r);
    match call {
        "patternTemplates" => {
            let q = question(r);
            let question = if r.chance(0.05) {
                Value::Null
            } else {
                Value::from(q.clone())
            };
            let answer = answer_for(r, &q, "fixed");
            json!({"call": call, "question": question, "answer": answer})
        }
        "patterns" => {
            let rs = Value::Array(rows(r, f));
            json!({"call": call, "rows": maybe_bad(r, rs, true)})
        }
        "patternSuggestions" | "autoAnswers" => {
            let cs = cards(r, f);
            let mut remembered = serde_json::Map::new();
            for c in &cs {
                if r.chance(0.15) {
                    remembered.insert(crate::js::text(c.get("id")), json!("fixed"));
                }
            }
            let rs = Value::Array(rows(r, f));
            let rs = maybe_bad(r, rs, true);
            let undone: Vec<Value> = cs
                .iter()
                .filter(|_| r.chance(0.15))
                .filter_map(|c| c.get("id").cloned())
                .collect();
            json!({
                "call": call,
                "cards": maybe_bad(r, Value::Array(cs), true),
                "rows": rs,
                "remembered": maybe_bad(r, Value::Object(remembered), false),
                "undone": maybe_bad(r, Value::Array(undone), true),
            })
        }
        "builtInSuggestion" => {
            let mut cs = cards(r, f);
            let mut card = cs.pop().unwrap_or(Value::Null);
            if r.chance(0.5) {
                card["id"] = json!(format!("kind|{}|", name(r)));
            }
            json!({"call": call, "card": card})
        }
        "withLearning" | "staleAuto" | "autoAppliedIn" => {
            let cs = cards(r, f);
            let rs = rows(r, f);
            let req = json!({"call": "autoAnswers", "cards": cs, "rows": rs});
            let real_auto = super::ask_auto_answers(&req).ok();
            let real_s = super::ask_suggestions(&req).ok();
            let auto = by_ids(r, &cs, real_auto.as_ref());
            let suggestions = by_ids(r, &cs, real_s.as_ref());
            let rem = remember(r, &cs);
            json!({
                "call": call,
                "remember": maybe_bad(r, Value::Array(rem), true),
                "cards": maybe_bad(r, Value::Array(cs), true),
                "suggestions": maybe_bad(r, suggestions, false),
                "auto": maybe_bad(r, auto, false),
            })
        }
        "whose" => {
            let rs = rows(r, f);
            json!({"call": call, "row": rs.first().cloned().unwrap_or(Value::Null)})
        }
        "fromAnswers" => {
            let rs: Vec<Value> = rows(r, f)
                .into_iter()
                .map(|mut row| {
                    if row.is_object() && r.chance(0.8) {
                        let n = Value::from(name(r));
                        row["name"] = r.of(&[n, json!(7), Value::Null]);
                    }
                    row
                })
                .collect();
            let rs = maybe_bad(r, Value::Array(rs), true);
            json!({"call": call, "supporters": rs})
        }
        _ => unreachable!(),
    }
}

/// What the random asks reached, read from the typed answers: every rule must be reached.
#[derive(Default)]
struct Reached(BTreeSet<String>);

impl Reached {
    fn note(&mut self, call: &str, request: &Value, answer: &str) {
        let mut hit = |what: &str| {
            self.0.insert(what.to_string());
        };
        if answer.starts_with("error") {
            for f in [
                "rows",
                "cards",
                "remembered",
                "undone",
                "remember",
                "suggestions",
                "auto",
                "supporters",
            ] {
                if answer.contains(&format!("\"{f}\"")) {
                    hit(&format!("{call}: error {f}"));
                }
            }
            return;
        }
        let v: Value = serde_json::from_str(answer).unwrap();
        match call {
            "patternTemplates" | "patterns" => {
                for t in ["numbered", "meal", "spelling", "list", "together"] {
                    if answer.contains(&format!("\"template\":\"{t}\"")) {
                        hit(&format!("{call}: {t}"));
                    }
                }
                for a in ["|spelling", "|ending", "|letter"] {
                    if answer.contains(a) {
                        hit(&format!("{call}: alike {a}"));
                    }
                }
                if call == "patterns" {
                    for p in v.as_array().unwrap() {
                        hit(&format!("band {}", p["band"].as_str().unwrap()));
                        for m in p["progress"]["missing"].as_array().unwrap() {
                            hit(&format!("missing {}", m.as_str().unwrap()));
                        }
                        if !p["shape"].is_null() {
                            hit("a shared shape");
                        }
                        if p["disagree"].as_u64().unwrap() > 0 {
                            hit("a disagreeing answer");
                        }
                        if p["supporters"].as_array().unwrap().is_empty() {
                            hit("no supporters");
                        }
                    }
                    let rows = request["rows"].as_array().into_iter().flatten();
                    if rows
                        .clone()
                        .any(|r| r["key"].as_str().is_some_and(|k| k.starts_with("pattern|")))
                        && !v.as_array().unwrap().is_empty()
                    {
                        hit("a forgotten pattern beside patterns");
                    }
                }
            }
            "patternSuggestions" | "autoAnswers" | "builtInSuggestion" => {
                let list: Vec<&Value> = match &v {
                    Value::Object(m) if call != "builtInSuggestion" => m.values().collect(),
                    Value::Null => Vec::new(),
                    Value::Bool(_)
                    | Value::Number(_)
                    | Value::String(_)
                    | Value::Array(_)
                    | Value::Object(_) => vec![&v],
                };
                for s in list {
                    hit(&format!("{call}: band {}", s["band"].as_str().unwrap()));
                    hit(&format!(
                        "{call}: template {}",
                        s["template"].as_str().unwrap()
                    ));
                    let from = s["from"].as_str().unwrap();
                    if from.starts_with("answers for") {
                        hit("from: several people");
                    } else if from.contains(" on ") {
                        hit("from: one person, with days");
                    } else if from.contains("answers for") {
                        hit("from: one person");
                    }
                    if from.contains(" more") {
                        hit("from: and more");
                    }
                }
                if call == "autoAnswers" && v.as_object().unwrap().is_empty() {
                    let undone = request["undone"].as_array().is_some_and(|u| !u.is_empty());
                    if undone {
                        hit("autoAnswers: undone");
                    }
                }
            }
            "withLearning" => {
                for e in v.as_array().unwrap() {
                    if e.get("shape").is_some() {
                        hit("withLearning: shape");
                    }
                    if e.get("suggested").is_some() {
                        hit("withLearning: suggested");
                    }
                }
                let given = request["remember"].as_array().map_or(0, Vec::len);
                if v.as_array().unwrap().len() < given {
                    hit("withLearning: auto left out");
                }
            }
            "staleAuto" => {
                if !v.as_array().unwrap().is_empty() {
                    hit("staleAuto: stale");
                }
            }
            "autoAppliedIn" => {
                if !v.as_array().unwrap().is_empty() {
                    hit("autoAppliedIn: saved");
                }
            }
            "whose" => {
                let w = v.as_str().unwrap();
                hit(&format!(
                    "whose: {}",
                    if w == "your" {
                        "your"
                    } else if w.starts_with("a former") {
                        "former"
                    } else {
                        "named"
                    }
                ));
            }
            "fromAnswers" if answer.contains("answers for") => hit("fromAnswers: worded"),
            _ => {}
        }
    }
}

/// Counted by a run, and not one every run must reach.
const NOT_REQUIRED: &[&str] = &[
    "autoAnswers: error cards",
    "autoAnswers: error remembered",
    "autoAnswers: error rows",
    "autoAnswers: template numbered",
    "autoAppliedIn: error auto",
    "autoAppliedIn: error remember",
    "builtInSuggestion: template knew",
    "fromAnswers: error supporters",
    "fromAnswers: worded",
    "patternSuggestions: template knew",
    "patterns: alike |ending",
    "patterns: alike |letter",
    "patterns: alike |spelling",
    "staleAuto: error auto",
    "staleAuto: error cards",
    "whose: named",
    "withLearning: error cards",
    "withLearning: error remember",
];

/// Everything the random asks must reach.
const MUST_REACH: &[&str] = &[
    "patternTemplates: numbered",
    "patternTemplates: meal",
    "patternTemplates: spelling",
    "patternTemplates: list",
    "patternTemplates: together",
    "patternTemplates: alike |spelling",
    "patternTemplates: alike |ending",
    "patternTemplates: alike |letter",
    "patterns: numbered",
    "patterns: meal",
    "patterns: spelling",
    "patterns: list",
    "patterns: together",
    "band established",
    "band suggest",
    "band ask",
    "missing more_answers",
    "missing another_import",
    "missing explicit",
    "a shared shape",
    "a disagreeing answer",
    "no supporters",
    "a forgotten pattern beside patterns",
    "patterns: error rows",
    "patternSuggestions: band established",
    "patternSuggestions: band suggest",
    "patternSuggestions: band knew",
    "patternSuggestions: template numbered",
    "patternSuggestions: template meal",
    "patternSuggestions: template spelling",
    "patternSuggestions: template list",
    "patternSuggestions: template together",
    "patternSuggestions: error cards",
    "patternSuggestions: error rows",
    "patternSuggestions: error remembered",
    "autoAnswers: band established",
    "autoAnswers: undone",
    "autoAnswers: error undone",
    "builtInSuggestion: band knew",
    "from: several people",
    "from: one person, with days",
    "from: one person",
    "from: and more",
    "withLearning: shape",
    "withLearning: suggested",
    "withLearning: auto left out",
    "withLearning: error suggestions",
    "withLearning: error auto",
    "staleAuto: stale",
    "autoAppliedIn: saved",
    "whose: your",
    "whose: former",
];

fn env_number(name: &str, default: u32) -> u32 {
    std::env::var(name)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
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
fn random_asks_answer_as_before_and_reach_every_rule() {
    let seeds = env_number("DIFF_SEEDS", 2000);
    let from = env_number("DIFF_FROM", 1);
    let mut reached = Reached::default();
    for seed in from..from + seeds {
        for (k, call) in CALLS.iter().enumerate() {
            let mut r = Draw(Mulberry32::new(
                seed.wrapping_mul(31).wrapping_add(k as u32),
            ));
            let request = ask(&mut r, call);
            let (o, w) = (old(&request), new(&request));
            assert!(o == w, "seed {seed}, {call}\n{}", parting(&o, &w));
            reached.note(call, &request, &w);
            if let Some(rows) = request["rows"]
                .as_array()
                .or_else(|| request["supporters"].as_array())
            {
                let (o, w) = helpers(rows);
                assert!(o == w, "seed {seed}, {call}, helpers\n{}", parting(&o, &w));
            }
        }
    }
    if from == 1 && seeds >= 2000 {
        let missed: Vec<&&str> = MUST_REACH
            .iter()
            .filter(|m| !reached.0.contains(**m))
            .collect();
        assert!(
            missed.is_empty(),
            "never reached: {missed:?}\nreached: {:?}",
            reached.0
        );
        // A name taken off MUST_REACH is seen here, not quietly unchecked.
        let unlisted: Vec<&String> = (reached.0.iter())
            .filter(|n| !MUST_REACH.contains(&n.as_str()) && !NOT_REQUIRED.contains(&n.as_str()))
            .collect();
        assert!(
            unlisted.is_empty(),
            "counted, but in neither MUST_REACH nor NOT_REQUIRED: {unlisted:?}"
        );
    }
}

/// Invariants that don't lean on the old code.
#[test]
fn invariants() {
    for seed in 1..400 {
        let mut r = Draw(Mulberry32::new(seed));
        let f = focus(&mut r);
        let rs = rows(&mut r, f);
        let cs = cards(&mut r, f);
        // The same ask, the same answer.
        let req = json!({"call": "autoAnswers", "cards": cs, "rows": rs});
        assert_eq!(new(&req), new(&req));
        for p in new_patterns(&rs) {
            let instances = p["instances"].as_array().unwrap();
            let supporters = p["supporters"].as_array().unwrap();
            assert!(instances.len() >= 2);
            assert_eq!(
                p["agree"].as_u64().unwrap() + p["disagree"].as_u64().unwrap(),
                instances.len() as u64
            );
            // The supporters are the newest answers, all saying the pattern's verdict.
            assert_eq!(supporters.as_slice(), &instances[..supporters.len()]);
            assert!(supporters.iter().all(|s| s["verdict"] == p["verdict"]));
            let missing = p["progress"]["missing"].as_array().unwrap();
            assert_eq!(p["band"] == "established", missing.is_empty());
        }
        let s: Value = serde_json::from_str(&new(
            &json!({"call": "patternSuggestions", "cards": cs, "rows": rs}),
        ))
        .unwrap();
        let a: Value = serde_json::from_str(&new(&req)).unwrap();
        // An answer filled in on its own is a steady suggestion that a name is fixed.
        for (k, auto) in a.as_object().unwrap() {
            let sug = &s[k];
            assert_eq!(sug["value"], "fixed");
            assert_eq!(sug["band"], "established");
            assert_eq!(auto["value"], sug["value"]);
        }
        // Every suggested value is one the card offers.
        for c in &cs {
            let key = crate::js::text(c.get("id"));
            if let Some(sug) = s.get(&key) {
                let offered = cs
                    .iter()
                    .filter(|c2| crate::js::text(c2.get("id")) == key)
                    .any(|c2| {
                        c2["options"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .any(|o| o.get("value") == Some(&sug["value"]))
                    });
                assert!(offered, "seed {seed}: {sug}");
            }
        }
    }
}

/// Convention point 3: with two fields of the wrong kind, the one the old door read first is
/// refused, for every pair of neighbouring fields.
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
            let answer = new(&req);
            assert!(
                answer.contains(&format!("\"{}\"", pair[0])),
                "{call} {pair:?}: {answer}"
            );
            assert_eq!(answer, old(&req));
        }
        let mut req = json!({"call": call});
        req[fields[0]] = wrong(fields[0]);
        assert!(new(&req).starts_with("error"), "{call}");
    }
}
