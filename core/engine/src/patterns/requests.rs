//! The door's asks on patterns and suggestions: each request read once, at the edge, into the
//! typed values the rest works with, then answered as JSON. A field that should be a list or an
//! object and is something else is a request error; the fields are read, and so refused, in the
//! order the old door read them (convention point 3).

use serde_json::{Map, Value};

use crate::failure::{Failure, Problem};
use crate::js::{text, truthy};

use super::answers::{Who, read_answers};
use super::cards::{ById, Card};
use super::dates::short_date;
use super::evaluate::evaluate;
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

fn cards(items: &[Value]) -> Vec<Card<'_>> {
    items.iter().map(Card::read).collect()
}

fn entries(items: &[Value]) -> Vec<Entry<'_>> {
    items.iter().map(Entry::read).collect()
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
    let answers = read_answers(list(request, "rows")?);
    Ok(Value::Array(
        super::patterns_of(&answers)
            .iter()
            .map(|g| output::pattern(g, &evaluate(g)))
            .collect(),
    ))
}

/// `patternSuggestions`: `{ cards, rows, remembered }` answers `suggestionsFor`.
pub fn ask_suggestions(request: &Value) -> Result<Value, Failure> {
    let cards = cards(list(request, "cards")?);
    let answers = read_answers(list(request, "rows")?);
    let remembered = ById(by_id(request, "remembered")?);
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
    let remembered = ById(by_id(request, "remembered")?);
    let undone = list(request, "undone")?;
    let suggestions = suggestions_for(&cards, &answers, &remembered);
    let auto = auto_answers_for(&cards, &suggestions, undone);
    Ok(output::by_card(auto, Said::AutoApplied))
}

/// `withLearning`: `{ remember, cards, suggestions, auto }` answers `withLearning`.
pub fn ask_with_learning(request: &Value) -> Result<Value, Failure> {
    let remember = entries(list(request, "remember")?);
    let cards = cards(list(request, "cards")?);
    let suggestions = ById(by_id(request, "suggestions")?);
    let auto = ById(by_id(request, "auto")?);
    Ok(Value::Array(with_learning(
        &remember,
        &cards,
        &suggestions,
        &auto,
    )))
}

/// `whose`: `{ row }` answers `whose`.
pub fn ask_whose(request: &Value) -> Value {
    Value::from(whose(&Who::read(
        request.get("row").unwrap_or(&Value::Null),
    )))
}

/// One answer a `fromAnswers` ask names, read once: its question in camp words when it has one
/// (`String(row.name)`), whose it was, and the day.
struct Supporter {
    name: Option<String>,
    who: Who,
    on: String,
}

impl Supporter {
    fn read(row: &Value) -> Self {
        Self {
            name: row.get("name").map(|n| text(Some(n))),
            who: Who::read(row),
            on: short_date(row.get("answeredOn")),
        }
    }

    fn named(&self) -> Named<'_> {
        Named {
            name: self.name.as_deref(),
            who: &self.who,
            on: &self.on,
        }
    }
}

/// `fromAnswers`: `{ supporters }` answers `fromAnswers`.
pub fn ask_from_answers(request: &Value) -> Result<Value, Failure> {
    let supporters = list(request, "supporters")?;
    let read: Vec<Supporter> = supporters.iter().take(SHOWN).map(Supporter::read).collect();
    let shown: Vec<Named<'_>> = read.iter().map(Supporter::named).collect();
    Ok(Value::from(from_answers(&shown, supporters.len())))
}

/// `staleAuto`: `{ auto, cards }` answers `staleAuto`.
pub fn ask_stale_auto(request: &Value) -> Result<Value, Failure> {
    let auto = ById(by_id(request, "auto")?);
    let cards = cards(list(request, "cards")?);
    Ok(Value::from(stale_auto(&auto, &cards)))
}

/// `autoAppliedIn`: `{ remember, auto }` answers `autoAppliedIn`.
pub fn ask_auto_applied_in(request: &Value) -> Result<Value, Failure> {
    let remember = entries(list(request, "remember")?);
    let auto = ById(by_id(request, "auto")?);
    Ok(Value::Array(auto_applied_in(&remember, &auto)))
}
