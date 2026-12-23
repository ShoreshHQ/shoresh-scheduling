//! An answer's row (`view.js` learnedRow): one remembered answer as the screen lists it. Its
//! reader, [`Answer::read`], is the one place an answer's fields are read by name.

use serde_json::{Map, Value, json};

use crate::js::{text, truthy};
use crate::suggestions::short_date;
use crate::terms::Terms;

use super::describe::{Choice, Group, choices_json, describe};
use super::spell::Spell;

/// A forgotten pattern's key starts so (`PATTERN_PREFIX`).
const PATTERN_PREFIX: &str = "pattern|";

/// Who answered: you, someone by name, or someone no longer here.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Who {
    pub by_you: bool,
    /// Their name, when the row has one (`byName`, truthy).
    pub by_name: Option<String>,
}

impl Who {
    /// `byYou` and `byName` as a row has them.
    pub fn read(row: &Value) -> Self {
        let name = row.get("byName");
        Self {
            by_you: truthy(row.get("byYou")),
            by_name: truthy(name).then(|| text(name)),
        }
    }

    /// `whoOf`: "you", the person's name, or "a former user".
    pub fn words(&self) -> String {
        if self.by_you {
            "you".into()
        } else {
            self.by_name
                .clone()
                .unwrap_or_else(|| "a former user".into())
        }
    }
}

/// `String(value ?? "")` as `describe` reads its key and answer.
fn given(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) => String::new(),
        other => text(other),
    }
}

/// One remembered answer (`{ id, question, answer, byYou, byName, answeredOn }`). The id,
/// question and answer are kept as they came, for the row to give back.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Answer {
    pub id: Option<Value>,
    pub question: Option<Value>,
    pub answer: Option<Value>,
    pub who: Who,
    pub answered_on: Option<Value>,
}

impl Answer {
    pub fn read(row: &Value) -> Self {
        Self {
            id: row.get("id").cloned(),
            question: row.get("question").cloned(),
            answer: row.get("answer").cloned(),
            who: Who::read(row),
            answered_on: row.get("answeredOn").cloned(),
        }
    }
}

/// `whatLearned`: "Lunch is a fixed activity", else "name: answer".
fn what_learned(name: &str, answer: &str) -> String {
    match answer
        .strip_prefix("A ")
        .map(|r| ("a ", r))
        .or_else(|| answer.strip_prefix("An ").map(|r| ("an ", r)))
    {
        Some((a, r)) => format!("{name} is {a}{r}"),
        None => format!("{name}: {answer}"),
    }
}

/// An answer's row.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct LearnedRow {
    pub id: Option<Value>,
    pub question: Option<Value>,
    pub answer: Option<Value>,
    pub group: Group,
    pub name: String,
    pub title: String,
    pub who: String,
    pub choices: Vec<Choice>,
    pub forgotten: &'static str,
    pub answered_on: Value,
}

impl LearnedRow {
    pub fn to_json(&self) -> Value {
        let mut out = Map::new();
        for (k, v) in [
            ("id", &self.id),
            ("question", &self.question),
            ("answer", &self.answer),
        ] {
            if let Some(v) = v {
                out.insert(k.into(), v.clone());
            }
        }
        out.insert("group".into(), json!(self.group.as_str()));
        out.insert("name".into(), json!(self.name));
        out.insert("title".into(), json!(self.title));
        out.insert("who".into(), json!(self.who));
        out.insert("choices".into(), choices_json(&self.choices));
        out.insert("forgotten".into(), json!(self.forgotten));
        out.insert("answeredOn".into(), self.answered_on.clone());
        Value::Object(out)
    }
}

/// `learnedRow`: one answer as a row.
pub(crate) fn learned_row(row: &Answer, t: &Terms, spell: &Spell) -> LearnedRow {
    let kind = describe(
        &given(row.question.as_ref()),
        &given(row.answer.as_ref()),
        t,
        spell,
    );
    let who = row.who.words();
    let on = short_date(row.answered_on.as_ref());
    let who_line = match kind.group {
        Group::Deleted => format!("Deleted by {who} on {on}"),
        Group::Guessed => format!("Guessed in an import on {on}"),
        _ => format!("Answered by {who} on {on}"),
    };
    let answered_on = row
        .answered_on
        .clone()
        .filter(|v| truthy(Some(v)))
        .unwrap_or_else(|| json!(""));
    LearnedRow {
        id: row.id.clone(),
        question: row.question.clone(),
        answer: row.answer.clone(),
        group: kind.group,
        title: what_learned(&kind.name, &kind.answer),
        name: kind.name,
        who: who_line,
        choices: kind.choices,
        forgotten: kind.forgotten,
        answered_on,
    }
}

/// `describe`'s key or answer as the door sends it.
pub(super) fn given_text(v: Option<&Value>) -> String {
    given(v)
}

/// Whether a question is a forgotten pattern's marker (`isAnswer`'s opposite).
pub(crate) fn is_marker(question: Option<&Value>) -> bool {
    truthy(question) && text(question).starts_with(PATTERN_PREFIX)
}
