//! The door's asks on patterns and suggestions: each request read once, at the edge, into the
//! typed values the rest works with, then answered as JSON. A field that should be a list or an
//! object and is something else is a request error; the fields are read, and so refused, in the
//! order the old door read them (convention point 3).

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value};

use crate::failure::{Failure, Problem};
use crate::js::{text, truthy};

use super::answers::read_answers;
use super::cards::Card;
use super::output::{self, Said};
use super::remember::{Entry, auto_applied_in, stale_auto, with_learning};
use super::suggest::{auto_answers_for, built_in, suggestions_for};
use super::templates::templates_of;
use super::wording::{Named, SHOWN, from_answers, whose};

/// A request field that is missing its right shape.
pub(crate) fn missing(field: &'static str) -> Failure {
    Failure::Refused {
        problem: Problem {
            field: Some(field),
            ..Problem::of("requestMissing")
        },
    }
}

/// A request's list: missing or null is none; anything else but a list is a request error.
fn list<'a>(request: &'a Value, field: &'static str) -> Result<&'a [Value], Failure> {
    match request.get(field) {
        Some(Value::Array(items)) => Ok(items.as_slice()),
        Some(Value::Null) | None => Ok(&[]),
        Some(_) => Err(missing(field)),
    }
}

/// A request's object by id: missing or null is none; anything else but an object is a request
/// error.
fn by_id<'a>(
    request: &'a Value,
    field: &'static str,
) -> Result<Option<&'a Map<String, Value>>, Failure> {
    match request.get(field) {
        Some(Value::Object(map)) => Ok(Some(map)),
        Some(Value::Null) | None => Ok(None),
        Some(_) => Err(missing(field)),
    }
}

/// What was offered on each question, by key, as the screens send it back (the suggestions, or
/// the answers filled in on its own): every key, and for each offer that is there at all its
/// value.
pub struct Offered<'a> {
    keys: Vec<&'a str>,
    values: HashMap<&'a str, Option<&'a Value>>,
}

impl<'a> Offered<'a> {
    fn read(map: Option<&'a Map<String, Value>>) -> Self {
        let entries = map.into_iter().flatten();
        Self {
            keys: entries.clone().map(|(k, _)| k.as_str()).collect(),
            values: entries
                .filter(|(_, v)| truthy(Some(v)))
                .map(|(k, v)| (k.as_str(), v.get("value")))
                .collect(),
        }
    }

    /// Every key, in the object's order.
    pub fn keys(&self) -> impl Iterator<Item = &'a str> + '_ {
        self.keys.iter().copied()
    }

    /// The offer's value on this key (`offer.value`), when there is an offer.
    pub fn value_at(&self, key: &str) -> Option<Option<&'a Value>> {
        self.values.get(key).copied()
    }
}

fn cards(items: &[Value]) -> Vec<Card<'_>> {
    items.iter().map(Card::read).collect()
}

fn entries(items: &[Value]) -> Vec<Entry<'_>> {
    items.iter().map(Entry::read).collect()
}

fn keys(map: Option<&Map<String, Value>>) -> HashSet<&str> {
    map.into_iter().flatten().map(|(k, _)| k.as_str()).collect()
}

/// `patternTemplates`: `{ question, answer }` answers the templates the question belongs to
/// (`String(question || "")`).
pub fn ask_templates(request: &Value) -> Value {
    let q = request.get("question");
    let question = if truthy(q) { text(q) } else { String::new() };
    let answer = request.get("answer").and_then(Value::as_str);
    Value::Array(
        templates_of(&question, answer)
            .iter()
            .map(output::template)
            .collect(),
    )
}

/// `patterns`: `{ rows }`, the camp's remembered answers, answers every pattern of two questions
/// or more (`patternsOf`).
pub fn ask_patterns(request: &Value) -> Result<Value, Failure> {
    Ok(Value::Array(super::patterns_of(list(request, "rows")?)))
}

/// `patternSuggestions`: `{ cards, rows, remembered }` answers `suggestionsFor`.
pub fn ask_suggestions(request: &Value) -> Result<Value, Failure> {
    let cards = cards(list(request, "cards")?);
    let answers = read_answers(list(request, "rows")?);
    let remembered = keys(by_id(request, "remembered")?);
    let suggestions = suggestions_for(&cards, &answers, &remembered);
    Ok(output::by_card(suggestions.iter(), Said::Suggested))
}

/// `builtInSuggestion`: `{ card }` answers `builtInSuggestion`.
pub fn ask_built_in(request: &Value) -> Value {
    request
        .get("card")
        .filter(|c| c.is_object())
        .and_then(|c| built_in(&Card::read(c)))
        .map_or(Value::Null, |s| output::suggestion(&s, Said::Suggested))
}

/// `autoAnswers`: `{ cards, rows, remembered, undone }` answers `autoAnswersFor`.
pub fn ask_auto_answers(request: &Value) -> Result<Value, Failure> {
    let cards = cards(list(request, "cards")?);
    let answers = read_answers(list(request, "rows")?);
    let remembered = keys(by_id(request, "remembered")?);
    let undone = list(request, "undone")?;
    let suggestions = suggestions_for(&cards, &answers, &remembered);
    let auto = auto_answers_for(&cards, &suggestions, undone);
    Ok(output::by_card(
        auto.iter().map(|(k, s)| (k, *s)),
        Said::AutoApplied,
    ))
}

/// `withLearning`: `{ remember, cards, suggestions, auto }` answers `withLearning`.
pub fn ask_with_learning(request: &Value) -> Result<Value, Failure> {
    let remember = entries(list(request, "remember")?);
    let cards = cards(list(request, "cards")?);
    let suggestions = Offered::read(by_id(request, "suggestions")?);
    let auto = Offered::read(by_id(request, "auto")?);
    Ok(Value::Array(with_learning(
        &remember,
        &cards,
        &suggestions,
        &auto,
    )))
}

/// `whose`: `{ row }` answers `whose`.
pub fn ask_whose(request: &Value) -> Value {
    Value::from(whose(request.get("row").unwrap_or(&Value::Null)))
}

/// `fromAnswers`: `{ supporters }` answers `fromAnswers`.
pub fn ask_from_answers(request: &Value) -> Result<Value, Failure> {
    let supporters = list(request, "supporters")?;
    let shown: Vec<Named> = supporters.iter().take(SHOWN).map(Named::read).collect();
    Ok(Value::from(from_answers(&shown, supporters.len())))
}

/// `staleAuto`: `{ auto, cards }` answers `staleAuto`.
pub fn ask_stale_auto(request: &Value) -> Result<Value, Failure> {
    let auto = Offered::read(by_id(request, "auto")?);
    let cards = cards(list(request, "cards")?);
    Ok(Value::from(stale_auto(&auto, &cards)))
}

/// `autoAppliedIn`: `{ remember, auto }` answers `autoAppliedIn`.
pub fn ask_auto_applied_in(request: &Value) -> Result<Value, Failure> {
    let remember = entries(list(request, "remember")?);
    let auto = Offered::read(by_id(request, "auto")?);
    Ok(Value::Array(auto_applied_in(&remember, &auto)))
}
