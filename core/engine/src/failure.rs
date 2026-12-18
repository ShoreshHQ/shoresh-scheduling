//! A failure is a value, never a thrown error or a panic (`docs/conversion/core-shape.md`,
//! section 2). Only the kinds this crate can meet so far are here; "unexplained" comes with the
//! first piece that keeps records.

use serde_json::{Map, Value};

/// What went wrong, as data with no words: the wording step (not ported yet) says it in the
/// camp's words.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Problem {
    /// What kind of problem, as a fixed name.
    pub says: &'static str,
    /// The request's field that was missing or wrong. Only for a request the door couldn't
    /// read, a programmer's mistake; a camp's problem names its records by id instead
    /// (`group`, `day`, ...: `docs/conversion/core-shape.md`, section 3).
    pub field: Option<&'static str>,
    /// What a camp's problem is about, as data (a term, the words a term holds now), written
    /// beside `says`.
    pub about: Map<String, Value>,
}

impl Problem {
    /// A problem of this kind about nothing more.
    pub fn of(says: &'static str) -> Self {
        Self {
            says,
            field: None,
            about: Map::new(),
        }
    }

    /// The same problem, also about `key`: `value`.
    #[must_use]
    pub fn with(mut self, key: &str, value: Value) -> Self {
        self.about.insert(key.into(), value);
        self
    }
}

/// A failure the core returns.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Failure {
    /// The core's own no (400 on a web door).
    Refused {
        /// Why.
        problem: Problem,
    },
    /// Someone else changed it since it was read (409 on a web door): nothing was saved.
    ChangedSince {
        /// What changed, and what it is now.
        problem: Problem,
    },
    /// Shoresh couldn't tell why (500 on a web door): where today's Apex fails with no answer
    /// of its own, kept so the core answers as Apex does; the part adds the support code.
    Unexplained,
}

impl Failure {
    /// The failure as the door sends it: `{"kind":"refused","problem":{"says":...}}`, or
    /// `"kind":"changedSince"`.
    pub fn to_json(&self) -> Value {
        let (kind, problem) = match self {
            Failure::Refused { problem } => ("refused", problem),
            Failure::ChangedSince { problem } => ("changedSince", problem),
            Failure::Unexplained => {
                let mut out = Map::new();
                out.insert("kind".into(), Value::from("unexplained"));
                return Value::Object(out);
            }
        };
        let mut p = problem.about.clone();
        p.insert("says".into(), Value::from(problem.says));
        if let Some(field) = problem.field {
            p.insert("field".into(), Value::from(field));
        }
        let mut out = Map::new();
        out.insert("kind".into(), Value::from(kind));
        out.insert("problem".into(), Value::Object(p));
        Value::Object(out)
    }
}
