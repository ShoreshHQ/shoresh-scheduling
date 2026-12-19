//! "What Shoresh has learned" as one row per answer, newest first (MEMO-7.2, MEMO-7.5, MEMO-7.6;
//! repo ADR 0023), ported from the screens' `c/learned` `history.js` historyLines. The rows come
//! from the camp's stored events (answered, changed, forgotten, undone, auto); a remembered answer
//! older than the events is read as answered when it was saved. The patterns' steps (became
//! Suggested, became Steady, demoted) are worked out by replaying the events in order and reading
//! the patterns ([`crate::patterns`]) after each save. Pure: the same history and answers always
//! give the same rows.
//!
//! JavaScript's `Map` and `Set` are kept where their order or keys count: a key is the value as
//! written, a missing one apart from null.

use std::collections::HashSet;

use serde_json::{Map, Value, json};

use crate::canonical::js_number;
use crate::js::{JsMap, MapKey, compare_text, num, text, truthy};
use crate::learned_screen::{PATTERN_PREFIX, Spell, learned_row, pattern_row, who_of};
use crate::patterns::{key_parts, patterns_of, time};
use crate::suggestions::short_date;
use crate::terms::Terms;

/// A map or set key as JavaScript tells keys apart: a missing value is not null.
fn key(value: Option<&Value>) -> String {
    value.map_or_else(|| "\u{0}undefined".into(), MapKey::lookup)
}

fn is_marker(question: Option<&Value>) -> bool {
    truthy(question) && text(question).starts_with(PATTERN_PREFIX)
}

fn what(e: &Value) -> String {
    e.get("what").map(|w| text(Some(w))).unwrap_or_default()
}

fn rank(band: &str) -> u8 {
    match band {
        "suggest" => 1,
        "established" => 2,
        _ => 0,
    }
}

/// `heldBy`: what holds now, in words.
fn held_by(row: &Value, group: &str) -> String {
    match group {
        "deleted" => format!("Deleted by {}", who_of(row)),
        "guessed" => "Guessed in an import".into(),
        _ if truthy(row.get("byYou")) => "Answered as before".into(),
        _ => format!("Answered as before \u{b7} {}", who_of(row)),
    }
}

/// `howOf`: a line's state, in words; `group` none for a pattern's line.
fn how_of(kind: &str, row: &Value, group: Option<&str>, count: u64) -> String {
    match kind {
        "changed" => match group {
            None | Some("deleted" | "guessed") => how_of("answered", row, group, count),
            Some(_) => format!("Set by {}", who_of(row)),
        },
        "answered" | "undone" => match group {
            None => format!("Undone by {}", who_of(row)),
            Some(g) => held_by(row, g),
        },
        "forgotten" => match group {
            Some("deleted") => "Can come back".into(),
            Some("guessed") => "No longer guessed".into(),
            _ => "Asks first".into(),
        },
        "auto" => format!(
            "Auto-applied in the {} import",
            short_date(row.get("answeredOn"))
        ),
        "suggested" => format!("Became Suggested (after {count} answers)"),
        "steady" => format!("Became Steady (after {count} answers)"),
        "demoted" => "Demoted (an answer disagreed)".into(),
        _ => String::new(),
    }
}

/// `allEvents`: the events, with a remembered answer that has none read as answered when it was
/// saved, in time order.
fn all_events(events: &[Value], answers: &[Value]) -> Vec<Value> {
    let mut known: HashSet<String> = HashSet::new();
    for e in events {
        let w = what(e);
        if (w == "answered" || w == "changed" || (w == "forgotten" && is_marker(e.get("question"))))
            && truthy(e.get("answerId"))
        {
            known.insert(key(e.get("answerId")));
        }
    }
    let mut all: Vec<Value> = events.to_vec();
    for a in answers {
        if known.contains(&key(a.get("id"))) {
            continue;
        }
        let mut o = a.as_object().cloned().unwrap_or_default();
        let w = if is_marker(a.get("question")) {
            "forgotten"
        } else if truthy(a.get("fromLearned")) {
            "changed"
        } else {
            "answered"
        };
        o.insert("what".into(), json!(w));
        match a.get("id") {
            Some(id) => o.insert("answerId".into(), id.clone()),
            None => o.remove("answerId"),
        };
        o.insert("older".into(), json!(true));
        all.push(Value::Object(o));
    }
    let older = |e: &Value| u8::from(!truthy(e.get("older")));
    all.sort_by(|a, b| {
        time(a)
            .partial_cmp(&time(b))
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| older(a).cmp(&older(b)))
            .then_with(|| compare_text(&text(a.get("id")), &text(b.get("id"))))
    });
    all
}

/// `rowOf`: the answer an event leaves remembered, as the patterns read it.
fn row_of(e: &Value) -> Value {
    let mut o = Map::new();
    let mut copy = |to: &str, from: &str| {
        if let Some(v) = e.get(from) {
            o.insert(to.into(), v.clone());
        }
    };
    copy("id", "answerId");
    copy("question", "question");
    copy("answer", "answer");
    copy("savedAt", "savedAt");
    copy("byName", "byName");
    copy("answeredOn", "answeredOn");
    let shape = e.get("shape").filter(|s| truthy(Some(s))).cloned();
    o.insert("shape".into(), shape.unwrap_or(Value::Null));
    o.insert(
        "fromSuggestion".into(),
        json!(truthy(e.get("fromSuggestion"))),
    );
    o.insert("fromLearned".into(), json!(what(e) == "changed"));
    o.insert("byYou".into(), json!(truthy(e.get("byYou"))));
    Value::Object(o)
}

fn pattern_id(p: &Value) -> String {
    format!(
        "pattern:{}:{}",
        text(p.get("template")),
        text(p.get("antecedent"))
    )
}

fn marker_id(question: Option<&Value>) -> String {
    let parts = key_parts(&text(question));
    let part = |i: usize| parts.get(i).cloned().unwrap_or_else(|| "undefined".into());
    format!("pattern:{}:{}", part(1), part(2))
}

/// `e.answerId || null`.
fn answer_id_or_null(e: &Value) -> Value {
    e.get("answerId")
        .filter(|v| truthy(Some(v)))
        .cloned()
        .unwrap_or(Value::Null)
}

/// One line, with its time kept for ordering.
struct Line {
    fields: Map<String, Value>,
    time: f64,
    derived: bool,
}

impl Line {
    fn get(&self, k: &str) -> Option<&Value> {
        self.fields.get(k)
    }
}

/// `historyLines`: the rows, newest first, one per question and pattern.
pub fn history_lines(events: &[Value], answers: &[Value], t: &Terms, spell: &Spell) -> Vec<Value> {
    let mut state: JsMap<Value, String> = JsMap::new();
    let mut by_answer: JsMap<Value, String> = JsMap::new();
    let mut titles: JsMap<String, String> = JsMap::new();
    let mut bands: JsMap<(String, u64), String> = JsMap::new();
    let mut live: JsMap<Value, String> = JsMap::new();
    for a in answers {
        live.set(key(a.get("id")), a.clone());
    }
    let mut lines: Vec<Line> = Vec::new();
    let ordered = all_events(events, answers);
    let mut at = 0;
    while at < ordered.len() {
        let step = ordered.get(at).map_or(0.0, time);
        let mut end = at;
        while ordered.get(end).is_some_and(|e| time(e) == step) {
            end += 1;
        }
        let group = ordered.get(at..end).unwrap_or_default();
        at = end;
        let mut markers: HashSet<String> = HashSet::new();
        for e in group {
            let row = row_of(e);
            let question = e.get("question");
            let marker = is_marker(question);
            let w = what(e);
            let mut source = e.clone();
            let id_key = key(e.get("answerId"));
            match w.as_str() {
                "answered" | "changed" => {
                    state.set(key(question), row.clone());
                    by_answer.set(id_key, row.clone());
                }
                "forgotten" if marker => {
                    state.set(key(question), row.clone());
                    by_answer.set(id_key, row.clone());
                    markers.insert(marker_id(question));
                }
                "forgotten" => state.delete(&key(question)),
                "undone" => {
                    let back = if truthy(e.get("answerId")) {
                        by_answer
                            .get(&id_key)
                            .cloned()
                            .or_else(|| {
                                live.get(&id_key).map(|a| {
                                    let mut o = a.as_object().cloned().unwrap_or_default();
                                    if let Some(id) = e.get("answerId") {
                                        o.insert("answerId".into(), id.clone());
                                    }
                                    o.remove("what");
                                    row_of(&Value::Object(o))
                                })
                            })
                            .or_else(|| (!marker).then(|| row.clone()))
                    } else {
                        None
                    };
                    if let Some(back) = back {
                        source = back.clone();
                        state.set(key(question), back.clone());
                        by_answer.set(id_key, back);
                    } else {
                        state.delete(&key(question));
                    }
                    if marker {
                        markers.insert(marker_id(question));
                    }
                }
                _ => {}
            }
            if !matches!(
                w.as_str(),
                "answered" | "changed" | "undone" | "forgotten" | "auto"
            ) {
                continue;
            }
            let mut f = Map::new();
            f.insert("key".into(), json!(format!("e:{}", text(e.get("id")))));
            f.insert("kind".into(), json!(w));
            f.insert("when".into(), json!(short_date(e.get("answeredOn"))));
            f.insert("time".into(), num(step));
            if let Some(q) = question {
                f.insert("question".into(), q.clone());
            }
            if marker {
                let id = marker_id(question);
                let title = titles
                    .get(&id)
                    .filter(|s| !s.is_empty())
                    .cloned()
                    .unwrap_or_else(|| {
                        key_parts(&text(question))
                            .get(2)
                            .cloned()
                            .unwrap_or_default()
                    });
                f.insert("title".into(), json!(title));
                f.insert("how".into(), json!(how_of(&w, e, None, 0)));
                f.insert("answerId".into(), answer_id_or_null(e));
                f.insert("pattern".into(), json!(id));
            } else {
                let shown = learned_row(&row, t, spell);
                let g = shown
                    .get("group")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                f.insert(
                    "title".into(),
                    shown.get("title").cloned().unwrap_or_default(),
                );
                f.insert("how".into(), json!(how_of(&w, &source, Some(g), 0)));
                f.insert(
                    "answerId".into(),
                    if w == "auto" {
                        Value::Null
                    } else {
                        answer_id_or_null(e)
                    },
                );
                f.insert("group".into(), json!(g));
            }
            lines.push(Line {
                fields: f,
                time: step,
                derived: false,
            });
        }
        if group.iter().all(|e| what(e) == "auto") {
            continue;
        }
        // The patterns after this save, as the next import would read them.
        let mut now: JsMap<(String, u64), String> = JsMap::new();
        let first = group.first().cloned().unwrap_or_default();
        let rows: Vec<Value> = state.values().cloned().collect();
        for p in patterns_of(&rows) {
            let id = pattern_id(&p);
            let shown = pattern_row(&p, t);
            let title = text(shown.get("title"));
            titles.set(id.clone(), title.clone());
            let progress = p.get("progress");
            let band = text(progress.and_then(|x| x.get("band")));
            let disagree = p
                .get("disagree")
                .and_then(Value::as_u64)
                .unwrap_or_default();
            now.set(id.clone(), (band.clone(), disagree));
            let (was_band, was_disagree) = bands
                .get(&id)
                .cloned()
                .unwrap_or_else(|| ("none".into(), 0));
            let (before, after) = (rank(&was_band), rank(&band));
            let kind = if after > before {
                Some(if band == "established" {
                    "steady"
                } else {
                    "suggested"
                })
            } else if after < before && !markers.contains(&id) && disagree > was_disagree {
                // Only an answer this save added that disagrees demotes (MEMO-4.1).
                Some("demoted")
            } else {
                None
            };
            if let Some(kind) = kind {
                let count = progress
                    .and_then(|x| x.get("agreeing"))
                    .and_then(Value::as_u64)
                    .unwrap_or_default();
                let mut f = Map::new();
                f.insert("key".into(), json!(format!("p:{id}:{}", js_number(step))));
                f.insert("kind".into(), json!(kind));
                f.insert("title".into(), json!(title));
                f.insert("how".into(), json!(how_of(kind, &first, None, count)));
                f.insert("when".into(), json!(short_date(first.get("answeredOn"))));
                f.insert("time".into(), num(step));
                f.insert("pattern".into(), json!(id));
                f.insert(
                    "template".into(),
                    p.get("template").cloned().unwrap_or_default(),
                );
                f.insert(
                    "antecedent".into(),
                    p.get("antecedent").cloned().unwrap_or_default(),
                );
                f.insert("derived".into(), json!(true));
                lines.push(Line {
                    fields: f,
                    time: step,
                    derived: true,
                });
            }
        }
        bands = now;
    }
    finish(lines, answers, t, spell)
}

/// `finish`: newest first, each question's and pattern's newest line, and the rows that act on
/// what is now.
fn finish(lines: Vec<Line>, answers: &[Value], t: &Terms, spell: &Spell) -> Vec<Value> {
    let mut indexed: Vec<(usize, Line)> = lines.into_iter().enumerate().collect();
    indexed.sort_by(|(i, a), (j, b)| {
        b.time
            .partial_cmp(&a.time)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| u8::from(!a.derived).cmp(&u8::from(!b.derived)))
            .then_with(|| {
                compare_text(
                    a.get("title").and_then(Value::as_str).unwrap_or_default(),
                    b.get("title").and_then(Value::as_str).unwrap_or_default(),
                )
            })
            .then_with(|| i.cmp(j))
    });
    let mut kept: HashSet<String> = HashSet::new();
    let mut sorted: Vec<Line> = Vec::new();
    for (_, line) in indexed {
        // One row per question and per pattern: its newest line.
        let id = line
            .get("pattern")
            .filter(|v| truthy(Some(v)))
            .or_else(|| line.get("question"));
        if !truthy(id) {
            sorted.push(line);
            continue;
        }
        let k = key(id);
        if kept.contains(&k) {
            continue;
        }
        kept.insert(k);
        sorted.push(line);
    }
    let mut live: JsMap<Value, String> = JsMap::new();
    for a in answers {
        if !is_marker(a.get("question")) {
            live.set(key(a.get("id")), learned_row(a, t, spell));
        }
    }
    let mut patterns: JsMap<Value, String> = JsMap::new();
    for p in patterns_of(answers) {
        patterns.set(key(Some(&json!(pattern_id(&p)))), pattern_row(&p, t));
    }
    let mut seen: HashSet<String> = HashSet::new();
    for line in &mut sorted {
        let kind = text(line.get("kind"));
        let answer_key = key(line.get("answerId"));
        let pattern_key = key(line.get("pattern"));
        if matches!(kind.as_str(), "answered" | "changed" | "undone") && live.has(&answer_key) {
            if !seen.contains(&answer_key) {
                let row = live.get(&answer_key).cloned().unwrap_or_default();
                line.fields.insert("current".into(), json!(true));
                line.fields.insert("answer".into(), row);
            }
            seen.insert(answer_key);
        } else if line.derived && patterns.has(&pattern_key) {
            if !seen.contains(&pattern_key) {
                let row = patterns.get(&pattern_key).cloned().unwrap_or_default();
                line.fields.insert("current".into(), json!(true));
                line.fields.insert("patternNow".into(), row);
            }
            seen.insert(pattern_key);
        }
    }
    sorted
        .into_iter()
        .map(|l| Value::Object(l.fields))
        .collect()
}
