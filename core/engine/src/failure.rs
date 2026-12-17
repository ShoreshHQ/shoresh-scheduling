//! A failure is a value, never a thrown error or a panic (`docs/conversion/core-shape.md`,
//! section 2). Only the kind this crate can meet so far is here; "changed since" and
//! "unexplained" come with the first piece that keeps records.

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
}

/// A failure the core returns.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Failure {
    /// The core's own no (400 on a web door).
    Refused {
        /// Why.
        problem: Problem,
    },
}

impl Failure {
    /// The failure as the door sends it: `{"kind":"refused","problem":{"says":...}}`.
    pub fn to_json(&self) -> Value {
        let Failure::Refused { problem } = self;
        let mut p = Map::new();
        p.insert("says".into(), Value::from(problem.says));
        if let Some(field) = problem.field {
            p.insert("field".into(), Value::from(field));
        }
        let mut out = Map::new();
        out.insert("kind".into(), Value::from("refused"));
        out.insert("problem".into(), Value::Object(p));
        Value::Object(out)
    }
}
