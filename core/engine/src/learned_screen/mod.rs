//! "What Shoresh has learned" in camp words (MEMO-6.7, MEMO-6.8, MEMO-7.2; repo ADR 0021, 0023),
//! ported from the screens' `c/learned`. One file per job:
//!
//! - [`spell`]: a key part as the camp writes that name now (`speller`), read from the setup.
//! - [`describe`], [`families`], [`same_names`], [`values`]: what each remembered question is
//!   and its answer's words (`kinds.js`).
//! - [`answer_row`], [`pattern_row`]: an answer's row and a pattern's row (`view.js`).
//! - [`history`]: the running list of rows, newest first (`history.js`).
//! - [`search`]: what was typed in search (`matches`); [`built_in`]: what Shoresh knew before the
//!   camp's first answer (`builtIn.js`).
//! - [`text`]: text as the screens' JavaScript writes it.
//!
//! The door's requests are read here, once, and each answer and event by its own reader;
//! the rest works on typed values, a pattern as the patterns work it out ([`crate::patterns`]).
//! JavaScript's own rules are kept: text compares by UTF-16 code unit, `trim` and `\s` are
//! JavaScript's white space, and a part a key leaves out reads "undefined" where JavaScript
//! writes it into text. A key whose family, or an answer, is a name every JavaScript object
//! already holds ("constructor", "toString", "__proto__") is read as any other here
//! (register 130).

mod answer_row;
mod built_in;
mod describe;
mod families;
mod history;
mod pattern_row;
mod same_names;
mod search;
mod spell;
mod text;
mod values;

#[cfg(test)]
mod differential;
#[cfg(test)]
mod reference;
#[cfg(test)]
mod replay;
#[cfg(test)]
mod requests;

use serde_json::Value;

use crate::patterns::{patterns_of, read_answers};
use crate::terms::Terms;

use answer_row::{Answer, given, is_marker, learned_row};
use pattern_row::{Pattern, pattern_row};
use spell::{Spell, list};

fn terms_of(request: &Value) -> Terms {
    Terms::new(request.get("terms"))
}

fn spell_of(request: &Value) -> Spell {
    Spell::new(request.get("setup"))
}

/// The door's `learnedDescribe`: `{ question, answer, terms, setup }`.
pub fn ask_describe(request: &Value) -> Value {
    describe::describe(
        &given(request.get("question")),
        &given(request.get("answer")),
        &terms_of(request),
        &spell_of(request),
    )
    .to_json()
}

/// The door's `learnedRow`: `{ row, terms, setup }`.
pub fn ask_row(request: &Value) -> Value {
    let row = Answer::read(request.get("row").unwrap_or(&Value::Null));
    learned_row(&row, &terms_of(request), &spell_of(request)).to_json()
}

/// The door's `learnedPatternRows`: `{ rows, terms }`, every pattern of the rows as its row.
pub fn ask_pattern_rows(request: &Value) -> Value {
    let t = terms_of(request);
    let answers = read_answers(list(request.get("rows")));
    patterns_of(&answers)
        .iter()
        .map(|g| pattern_row(&Pattern::of(g), &t).to_json())
        .collect()
}

/// The door's `learnedBuiltIn`: `{ terms }`.
pub fn ask_built_in(request: &Value) -> Value {
    Value::Array(built_in::built_in_rows(&terms_of(request)))
}

/// The door's `learnedMatches`: `{ row, query }`.
pub fn ask_matches(request: &Value) -> Value {
    Value::Bool(search::matches(request.get("row"), request.get("query")))
}

/// The door's `learnedIsAnswer`: `{ row }`: a forgotten pattern's marker is no answer.
pub fn ask_is_answer(request: &Value) -> Value {
    let row = request.get("row").unwrap_or(&Value::Null);
    Value::Bool(!is_marker(row.get("question")))
}

/// The door's `learnedHistory`: `{ events, answers, terms, setup }`.
pub fn ask_history(request: &Value) -> Value {
    Value::Array(history::history_lines(
        list(request.get("events")),
        list(request.get("answers")),
        &terms_of(request),
        &spell_of(request),
    ))
}
