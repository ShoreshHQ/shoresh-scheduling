//! Learned answers (MEMO-2.1, MEMO-4.4, MEMO-4.5, MEMO-8.1): the pure rules Apex keeps for what
//! a camp remembers, ported as they are. Which answers a remembered question may be changed to
//! (`LearnedChoices`), a forgotten pattern's marker (`LearnedAnswers.forgetPattern`, `markerOf`),
//! a remembered answer's key (`ImportAnswers.keyOf`), what saving answers keeps, replaces and adds
//! (`ImportAnswers.rememberEach` and its `write`), and the values a guess is kept as
//! (`SetupGuessValues`). Reading and saving the records stays with the part.
//!
//! Apex's text rules are kept: a length counts UTF-16 code units, `isBlank` is Java's white
//! space, `toLowerCase` is the English locale's, a list of text sorts by code unit, and map keys
//! and `equals` count capitals.

use serde_json::{Map, Value, json};

use crate::camp_words::java_space;
use crate::failure::{Failure, Problem};
use crate::js::compare_text;
use crate::order::sort_by;
use crate::sha256;

/// The pattern templates (`c/patterns` TEMPLATES, `LearnedAnswers.TEMPLATES`): a forgotten
/// pattern names one.
pub const TEMPLATES: [&str; 5] = ["numbered", "meal", "spelling", "list", "together"];

/// The longest antecedent a forgotten pattern's marker holds (`LearnedAnswers.MAX_ANTECEDENT`).
const MAX_ANTECEDENT: usize = 1000;

/// The most an answer holds (`ImportAnswer__c.Answer__c`, cut by `ImportAnswers.rowOf`), and the
/// longest who list kept as it is (`SetupGuessValues.ANSWER_ROOM`).
pub const ANSWER_ROOM: usize = 255;

/// The families whose answers are fixed words, and those words (`LearnedChoices.BY_FAMILY`).
/// "change" is apart: keep or change, except a time block's.
pub const FAMILIES: [(&str, &[&str]); 7] = [
    ("kind", &["fixed", "recurring", "activity"]),
    ("similar", &["a", "b", "different"]),
    ("ampm", &["morning", "evening"]),
    ("tueThu", &["Tuesday", "Thursday"]),
    ("dash", &["range", "list"]),
    ("programDay", &["add", "drop"]),
    ("list", &["one", "several"]),
];
const KEEP_OR_CHANGE: &[&str] = &["keep", "change"];

fn missing(field: &'static str) -> Failure {
    Failure::Refused {
        problem: Problem {
            field: Some(field),
            ..Problem::of("requestMissing")
        },
    }
}

/// The request's text field, or None when it is missing, null or not text.
fn text<'a>(request: &'a Value, name: &str) -> Option<&'a str> {
    request.get(name).and_then(Value::as_str)
}

fn required<'a>(request: &'a Value, name: &'static str) -> Result<&'a str, Failure> {
    text(request, name).ok_or_else(|| missing(name))
}

/// Apex `String.isBlank`: null, empty, or Java white space only.
fn is_blank(value: Option<&str>) -> bool {
    value.is_none_or(|v| v.chars().all(java_space))
}

fn utf16_len(value: &str) -> usize {
    value.encode_utf16().count()
}

/// Apex `left(n)`: the first n UTF-16 code units. A cut through a character written as two
/// units can't be held as Rust text; Apex would keep half of it (register 106).
fn left(value: &str, n: usize) -> String {
    let units: Vec<u16> = value.encode_utf16().take(n).collect();
    String::from_utf16_lossy(&units)
}

/// One part of a key, as `c/patterns` keyPart writes it (`LearnedAnswers.partOf`,
/// `SetupGuessValues.part`): "\" and "|" each after a "\"; nothing for none.
pub fn part(value: Option<&str>) -> String {
    value.map_or_else(String::new, |v| v.replace('\\', "\\\\").replace('|', "\\|"))
}

/// Whether one of a similar pair's two names is a name the camp has set up (MEMO-4.4). The
/// part of Salesforce that reads the camp's names decides it and passes it in; the core takes it
/// as it is. The screen shows a pair with a camp name one "same" (`learned_screen` `same_names::similar`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SimilarNames {
    /// Neither name is the camp's (or the question isn't about a pair): every spelling is offered.
    Neither,
    /// One name is the camp's: only the answer's own "same", and "different", are offered.
    OneIsCamps,
}

/// The request's `names` field, parsed once: none given is `Neither`.
fn similar_names(request: &Value) -> Result<SimilarNames, Failure> {
    match request.get("names") {
        None | Some(Value::Null) => Ok(SimilarNames::Neither),
        Some(Value::String(s)) if s == "neither" => Ok(SimilarNames::Neither),
        Some(Value::String(s)) if s == "oneIsCamps" => Ok(SimilarNames::OneIsCamps),
        Some(_) => Err(missing("names")),
    }
}

/// MEMO-4.4, `LearnedChoices.allowed`: the answers a remembered question may be changed to, or
/// None when it can only be forgotten. A question's family is its key up to the first "|".
/// Apex's blank question reads as no family; a blank one here is no family either, so no step
/// for it. "change" is compared capitals aside (Apex `==`), the time block's start and the other
/// families exactly (`startsWith`, a map key). A pair of similar names with one the camp's is
/// offered what the screen offers: the "same" it has now (its "a", else "b") and "different";
/// `current` is the answer it has now (`==` on "a" counts capitals here, as `kinds.js` does).
pub fn allowed(
    question: Option<&str>,
    current: Option<&str>,
    names: SimilarNames,
) -> Option<&'static [&'static str]> {
    let question = question.unwrap_or("");
    let family = question.split('|').next().unwrap_or("");
    if family.eq_ignore_ascii_case("change") {
        return if question.starts_with("change|block|") {
            None
        } else {
            Some(KEEP_OR_CHANGE)
        };
    }
    if family == "similar" && names == SimilarNames::OneIsCamps {
        return Some(if current == Some("a") {
            &["a", "different"]
        } else {
            &["b", "different"]
        });
    }
    FAMILIES
        .iter()
        .find(|(f, _)| *f == family)
        .map(|(_, words)| *words)
}

/// The door's `learnedAllows`: `{ question, current, answer, names }` answers `{ allowed }`,
/// whether "What Shoresh has learned" may change the question to that answer
/// (`LearnedChoices.allows`). `current` is the answer it has now; `names` is "neither" (or none
/// given) or "oneIsCamps", for a pair of similar names. A `names` of any other kind is refused.
pub fn allows(request: &Value) -> Result<Value, Failure> {
    let names = similar_names(request)?;
    let answer = text(request, "answer");
    let ok = allowed(text(request, "question"), text(request, "current"), names)
        .zip(answer)
        .is_some_and(|(words, a)| words.contains(&a));
    Ok(json!({ "allowed": ok }))
}

/// The door's `forgetPattern`: `{ template, antecedent }` answers `{ question }`, the marker
/// Forget pattern saves (MEMO-4.5, `LearnedAnswers.markerOf`: "pattern|<template>|<antecedent>",
/// each part escaped), or refuses `notAPattern` for a template off the fixed menu (MEMO-3.1) or
/// an antecedent blank or longer than 1,000.
pub fn forget_pattern(request: &Value) -> Result<Value, Failure> {
    let template = text(request, "template");
    let antecedent = text(request, "antecedent");
    let known = template.is_some_and(|t| TEMPLATES.contains(&t));
    match antecedent {
        Some(a) if known && !is_blank(Some(a)) && utf16_len(a) <= MAX_ANTECEDENT => Ok(json!({
            "question": format!("pattern|{}|{}", part(template), part(Some(a)))
        })),
        _ => Err(Failure::Refused {
            problem: Problem::of("notAPattern"),
        }),
    }
}

/// `ImportAnswers.keyOf`: the camp's id, ":", and the SHA-256 of the question's UTF-8 bytes.
pub fn key_of(camp_id: &str, question: &str) -> String {
    format!("{camp_id}:{}", sha256::hex(question.as_bytes()))
}

/// The door's `answerKey`: `{ campId, question }` answers `{ key }`.
pub fn answer_key(request: &Value) -> Result<Value, Failure> {
    Ok(json!({
        "key": key_of(required(request, "campId")?, required(request, "question")?)
    }))
}

/// The door's `answersRemember` (MEMO-2.1, `ImportAnswers.rememberEach`): the camp's answers
/// `saved` (`[{ question, answer }]`, each question once) and the `answers` given
/// (`[[question, answer], ...]`, a later one for the same question winning, capitals counting)
/// answer the camp's answers after the save, by question in code-unit order, each
/// `{ question, answer, kept }`: kept is the same record as before, with who answered it and when.
/// An answer given the same as saved (every letter) leaves it; given otherwise replaces it, cut
/// to 255; a question not given is left; a new one is added. A saved answer may be none
/// (Salesforce keeps an empty answer as none): any answer given replaces it. A question saved
/// twice, or a row without its question or a given answer, is refused (Apex's key is unique).
pub fn remember(request: &Value) -> Result<Value, Failure> {
    let pair = |row: &Value, field: &'static str| -> Result<(String, Option<String>), Failure> {
        let (q, a) = match row {
            Value::Array(two) => match two.as_slice() {
                [q, a] => (q.as_str(), a.as_str()),
                _ => (None, None),
            },
            Value::Object(_) => (text(row, "question"), text(row, "answer")),
            Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => (None, None),
        };
        q.map(|q| (q.to_string(), a.map(str::to_string)))
            .ok_or_else(|| missing(field))
    };
    let list = |field: &'static str| {
        request
            .get(field)
            .and_then(Value::as_array)
            .ok_or_else(|| missing(field))
    };
    let mut rows: Vec<(String, Option<String>, bool)> = Vec::new();
    for row in list("saved")? {
        let (q, a) = pair(row, "saved")?;
        if rows.iter().any(|r| r.0 == q) {
            return Err(missing("saved"));
        }
        rows.push((q, a, true));
    }
    let mut given: Vec<(String, String)> = Vec::new();
    for row in list("answers")? {
        let (q, a) = pair(row, "answers")?;
        let a = left(&a.ok_or_else(|| missing("answers"))?, ANSWER_ROOM);
        match given.iter_mut().find(|g| g.0 == q) {
            Some(g) => g.1 = a,
            None => given.push((q, a)),
        }
    }
    for (q, a) in given {
        match rows.iter_mut().find(|r| r.0 == q) {
            Some(r) if r.1.as_deref() == Some(a.as_str()) => {}
            Some(r) => *r = (q, Some(a), false),
            None => rows.push((q, Some(a), false)),
        }
    }
    sort_by(&mut rows, |x, y| compare_text(&x.0, &y.0));
    let answers: Vec<Value> = rows
        .into_iter()
        .map(|(q, a, kept)| json!({ "question": q, "answer": a, "kept": kept }))
        .collect();
    Ok(json!({ "answers": answers }))
}

/// Apex `toLowerCase`, for the context user's English locale.
fn lower(value: &str) -> String {
    value.to_lowercase()
}

/// Apex `List<String>.sort()`: by UTF-16 code unit.
fn sorted(mut values: Vec<String>) -> Vec<String> {
    sort_by(&mut values, |a, b| compare_text(a, b));
    values
}

fn texts(request: &Value, field: &'static str) -> Result<Vec<String>, Failure> {
    request
        .get(field)
        .and_then(Value::as_array)
        .ok_or_else(|| missing(field))?
        .iter()
        .map(|v| v.as_str().map(str::to_string).ok_or_else(|| missing(field)))
        .collect()
}

/// `SetupGuessValues.wholeText`: a number's whole part (toward zero, kept to 32 bits as Apex
/// `intValue` keeps it), or nothing for none.
fn whole_text(value: Option<&Value>) -> Result<String, Failure> {
    match value {
        None | Some(Value::Null) => Ok(String::new()),
        Some(v) => {
            let n = v.as_f64().ok_or_else(|| missing("often"))?;
            // Wrapping on purpose: Apex keeps the low 32 bits of the whole part.
            #[allow(clippy::cast_possible_truncation)]
            let whole = (n.trunc() as i64) as i32;
            Ok(whole.to_string())
        }
    }
}

/// The door's guess values (MEMO-8.1, `SetupGuessValues`): what a guessed field held, as the
/// camp remembers it.
///
/// - `guessOften` `{ min, max, noMax }`: times a week, "2-3", "2-" (no most set), "2-none".
/// - `guessWho` `{ targets }`: "everyone", or the targets sorted and joined by "|", kept as
///   "sha256:<digest>" when longer than 255.
/// - `guessTarget` `{ program, name }`: "<program>/<name>", lower case.
/// - `guessPeriods` `{ times: [{ weekday, block }] }`: each "<weekday>/<time block>", lower case,
///   sorted, joined by "|" (a time block with no name reads "null", as Apex joins it).
/// - `keyPart` `{ value }`: one name in a key, escaped.
pub fn guess(call: &str, request: &Value) -> Result<Value, Failure> {
    let value = match call {
        "guessOften" => {
            let no_max = request
                .get("noMax")
                .and_then(Value::as_bool)
                .ok_or_else(|| missing("noMax"))?;
            let max = if no_max {
                "none".to_string()
            } else {
                whole_text(request.get("max"))?
            };
            format!("{}-{max}", whole_text(request.get("min"))?)
        }
        "guessWho" => {
            let targets = texts(request, "targets")?;
            if targets.is_empty() {
                "everyone".to_string()
            } else {
                let joined = sorted(targets).join("|");
                if utf16_len(&joined) <= ANSWER_ROOM {
                    joined
                } else {
                    format!("sha256:{}", sha256::hex(joined.as_bytes()))
                }
            }
        }
        "guessTarget" => lower(&format!(
            "{}/{}",
            text(request, "program").unwrap_or(""),
            text(request, "name").unwrap_or("")
        )),
        "guessPeriods" => {
            let times = request
                .get("times")
                .and_then(Value::as_array)
                .ok_or_else(|| missing("times"))?;
            let parts = times
                .iter()
                .map(|t| {
                    lower(&format!(
                        "{}/{}",
                        text(t, "weekday").unwrap_or(""),
                        text(t, "block").unwrap_or("null")
                    ))
                })
                .collect();
            sorted(parts).join("|")
        }
        _ => part(text(request, "value")),
    };
    let mut out = Map::new();
    out.insert("value".into(), Value::from(value));
    Ok(Value::Object(out))
}

/// The fields an import can guess, by the kind of record (`SetupGuessValues.FIELDS_OF`).
pub const GUESSED_FIELDS: [(&str, &[&str]); 4] = [
    ("Activity", &["often", "who"]),
    ("Location", &["fits"]),
    ("Group", &["division"]),
    ("LinkedChoice", &["periods"]),
];

/// The door's `guessOf` (MEMO-8.1, `SetupGuessValues.guessOf(question)`): what a guess's
/// question is about, `"<record id>|<field>"`, or null for any other question. A guess's question
/// is "guessed|<season>|<kind>|<program or set>|<name>|<field>|<record id>", split at every "|"
/// as Apex splits it (escapes not read; empty parts at the end dropped), seven parts at least.
/// `record` is what the platform says the question's last part names, `{ id, kind }`: the
/// record's id as the platform writes it (on Salesforce, the 18-character Id, as Apex writes an
/// Id in text) and its kind, or null when the part names no record.
/// The core never reads a kind from an id's shape (register 64).
pub fn guess_of(request: &Value) -> Value {
    let question = text(request, "question").unwrap_or("");
    let answer = |v: Option<String>| json!({ "guess": v });
    if !question.starts_with("guessed|") {
        return answer(None);
    }
    let mut parts: Vec<&str> = question.split('|').collect();
    while parts.last().is_some_and(|p| p.is_empty()) {
        parts.pop();
    }
    if parts.len() < 7 {
        return answer(None);
    }
    let field = parts.get(parts.len() - 2).copied().unwrap_or("");
    let record = request.get("record");
    let id = record.and_then(|r| text(r, "id"));
    let kind = record.and_then(|r| text(r, "kind"));
    let guessed = kind
        .and_then(|k| GUESSED_FIELDS.iter().find(|(name, _)| *name == k))
        .is_some_and(|(_, fields)| fields.contains(&field));
    answer(id.filter(|_| guessed).map(|id| format!("{id}|{field}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn memo_4_4_a_time_blocks_change_is_only_forgotten() {
        let neither = |q| allowed(Some(q), None, SimilarNames::Neither);
        assert_eq!(neither("change|block|Swim"), None);
        assert_eq!(neither("change|activity|Swim"), Some(KEEP_OR_CHANGE));
        assert_eq!(neither("Kind|Lunch"), None);
        assert_eq!(neither("   "), None);
        assert_eq!(neither("CHANGE|block|A"), Some(KEEP_OR_CHANGE));
    }

    #[test]
    fn memo_4_4_a_pair_with_the_camps_name_offers_what_the_screen_offers() {
        let camps = |current| {
            allowed(
                Some("similar|Swim|Swimmin"),
                current,
                SimilarNames::OneIsCamps,
            )
        };
        assert_eq!(camps(Some("a")), Some(&["a", "different"][..]));
        assert_eq!(camps(Some("b")), Some(&["b", "different"][..]));
        // As `kinds.js` reads it: anything but "a" (capitals count) is "b".
        assert_eq!(camps(Some("A")), Some(&["b", "different"][..]));
        assert_eq!(camps(Some("different")), Some(&["b", "different"][..]));
        assert_eq!(camps(None), Some(&["b", "different"][..]));
        // No camp name: every spelling, whatever it is now.
        assert_eq!(
            allowed(
                Some("similar|Swim|Swimmin"),
                Some("a"),
                SimilarNames::Neither
            ),
            Some(&["a", "b", "different"][..])
        );
        // Other families don't read it.
        assert_eq!(
            allowed(Some("ampm|7:00"), Some("a"), SimilarNames::OneIsCamps),
            Some(&["morning", "evening"][..])
        );
    }

    #[test]
    fn memo_4_4_names_are_neither_one_is_camps_or_refused() {
        let ask = |names: &str| {
            let request: Value = serde_json::from_str(&format!(
                r#"{{"question":"similar|a|b","current":"a","answer":"b","names":{names}}}"#
            ))
            .unwrap_or(Value::Null);
            allows(&request)
        };
        assert!(matches!(ask(r#""neither""#), Ok(v) if v == json!({"allowed": true})));
        assert!(matches!(ask("null"), Ok(v) if v == json!({"allowed": true})));
        assert!(matches!(ask(r#""oneIsCamps""#), Ok(v) if v == json!({"allowed": false})));
        for bad in [r#""OneIsCamps""#, r#""both""#, "true", "1"] {
            assert!(
                matches!(ask(bad), Err(Failure::Refused { problem }) if problem.field == Some("names")),
                "{bad}"
            );
        }
    }

    fn refused_field(request: &str) -> Option<&'static str> {
        let request: Value = serde_json::from_str(request).ok()?;
        let call = request.get("call").and_then(Value::as_str)?.to_string();
        let got = if call == "answersRemember" {
            remember(&request)
        } else {
            guess(&call, &request)
        };
        match got {
            Err(Failure::Refused { problem }) if problem.says == "requestMissing" => problem.field,
            _ => None,
        }
    }

    #[test]
    fn refusals_apex_has_no_case_for() {
        // Apex's key is unique: a question can't be saved twice.
        assert_eq!(
            refused_field(
                r#"{"call":"answersRemember","answers":[],"saved":[{"question":"q","answer":"a"},{"question":"q","answer":"b"}]}"#
            ),
            Some("saved")
        );
        // Apex can't cut a given answer of none (NullPointerException).
        assert_eq!(
            refused_field(r#"{"call":"answersRemember","saved":[],"answers":[["q",null]]}"#),
            Some("answers")
        );
        // Times a week are numbers, and no weekly maximum is said either way.
        assert_eq!(
            refused_field(r#"{"call":"guessOften","min":"2","max":3,"noMax":false}"#),
            Some("often")
        );
        assert_eq!(
            refused_field(r#"{"call":"guessOften","min":2,"max":"x","noMax":false}"#),
            Some("often")
        );
        assert_eq!(
            refused_field(r#"{"call":"guessOften","min":2,"max":3}"#),
            Some("noMax")
        );
    }

    #[test]
    fn apex_left_counts_code_units() {
        assert_eq!(left("abc", 2), "ab");
        assert_eq!(utf16_len("a\u{1F600}"), 3);
    }
}
