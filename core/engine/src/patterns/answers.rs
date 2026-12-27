//! The edge for a camp's remembered answers: each row read once into an [`Answer`]. The row
//! itself is kept beside, because a pattern's examples are the rows as they came.

use serde_json::Value;

use crate::js::{text, truthy};

use super::dates::{saved_at, short_date};

/// A forgotten pattern's key starts so (`PATTERN_PREFIX`).
const PATTERN_PREFIX: &str = "pattern|";

/// Who answered: you, someone by name, or someone no longer here.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Who {
    /// `byYou`, as JavaScript reads its truth.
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

/// `String(value || "")`: the text of a value that is truthy, else "".
pub fn text_or_empty(value: Option<&Value>) -> String {
    if truthy(value) {
        text(value)
    } else {
        String::new()
    }
}

/// One remembered answer, read once.
#[derive(Debug)]
pub struct Answer<'a> {
    /// The row as it came, for a pattern's examples to give back; none for an answer that never
    /// was a row (the learned screen's replay), which writes no examples.
    pub raw: Option<&'a Value>,
    /// Its question: `String(row.key ?? row.question ?? "")`.
    pub question: String,
    /// The answer, when it is text: the only kind a template reads.
    pub answer: Option<&'a str>,
    /// When it was saved, in milliseconds: `Date.parse(row.savedAt || "") || 0`.
    pub at: i64,
    /// From an import, not taken over from earlier answers (`!row.fromLearned`).
    pub imported: bool,
    /// Picked by the person, not by taking a suggestion (`!row.fromSuggestion`).
    pub explicit: bool,
    /// The question's shape, when there is one (`row.shape || ""`, the blank as none).
    pub shape: Option<&'a Value>,
    /// Whose answer.
    pub who: Who,
    /// The day it was answered as text (`answeredOn || ""`).
    pub answered_on: String,
    /// The day it was answered, shortly ("Jul 3"), or "".
    pub on: String,
}

impl<'a> Answer<'a> {
    /// Reads a row once.
    pub fn read(raw: &'a Value) -> Self {
        let given = |k: &str| raw.get(k).filter(|v| !v.is_null());
        Self {
            raw: Some(raw),
            question: given("key")
                .or_else(|| given("question"))
                .map_or_else(String::new, |v| text(Some(v))),
            answer: raw.get("answer").and_then(Value::as_str),
            at: saved_at(raw.get("savedAt")),
            imported: !truthy(raw.get("fromLearned")),
            explicit: !truthy(raw.get("fromSuggestion")),
            shape: raw.get("shape").filter(|s| truthy(Some(s))),
            who: Who::read(raw),
            answered_on: text_or_empty(raw.get("answeredOn")),
            on: short_date(raw.get("answeredOn")),
        }
    }

    /// Whether this row is a forgotten pattern's marker (MEMO-4.5).
    pub fn forgets(&self) -> bool {
        self.question.starts_with(PATTERN_PREFIX)
    }
}

/// The rows that are answers at all (`rows.filter(Boolean)`), each read once.
pub fn read_answers(rows: &[Value]) -> Vec<Answer<'_>> {
    rows.iter()
        .filter(|r| truthy(Some(r)))
        .map(Answer::read)
        .collect()
}

/// `time`: when a row was saved, as `Date.parse(row.savedAt || "") || 0`.
#[allow(clippy::cast_precision_loss)]
pub fn time(row: &Value) -> f64 {
    // Within Date's range, so exact as a float.
    saved_at(row.get("savedAt")) as f64
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::Answer;

    /// A row forgets a pattern only when its question starts "pattern|" (`startsWith`).
    #[test]
    fn a_forgotten_pattern_starts_the_question() {
        for (key, want) in [
            ("pattern|numbered", true),
            ("pattern|", true),
            ("pattern", false),
            ("kind|pattern|numbered", false),
            ("x pattern|meal", false),
            ("Pattern|meal", false),
        ] {
            let raw = json!({ "key": key });
            assert_eq!(Answer::read(&raw).forgets(), want, "{key}");
        }
    }
}
