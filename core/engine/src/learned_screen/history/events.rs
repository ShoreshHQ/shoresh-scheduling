//! The camp's stored events (answered, changed, forgotten, undone, auto), read once, and the
//! answer each leaves remembered. A remembered answer older than the events is read as answered
//! when it was saved (`allEvents`).

use std::collections::HashSet;

use serde_json::{Map, Value, json};

use crate::js::{MapKey, compare_text, text, truthy};
use crate::patterns::time;

use super::super::answer_row::{Answer, Who, is_marker};

/// A map or set key as JavaScript tells keys apart: a missing value is not null.
pub(super) fn key(value: Option<&Value>) -> String {
    value.map_or_else(|| "\u{0}undefined".into(), MapKey::lookup)
}

/// What an event did.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum What {
    Answered,
    Changed,
    Forgotten,
    Undone,
    Auto,
    /// Anything else: it changes nothing and shows no line.
    Other,
}

impl What {
    fn read(what: Option<&Value>) -> Self {
        match what.map(|w| text(Some(w))).as_deref() {
            Some("answered") => Self::Answered,
            Some("changed") => Self::Changed,
            Some("forgotten") => Self::Forgotten,
            Some("undone") => Self::Undone,
            Some("auto") => Self::Auto,
            _ => Self::Other,
        }
    }
}

/// `rowOf`: the answer an event leaves remembered, as the patterns read it.
#[derive(Debug, Clone)]
pub(super) struct Remembered {
    /// Its id is the event's `answerId`.
    pub answer: Answer,
    by_name: Option<Value>,
    saved_at: Option<Value>,
    /// Its shape when it has one, else null.
    shape: Value,
    from_suggestion: bool,
    from_learned: bool,
}

impl Remembered {
    /// The row as [`crate::patterns::patterns_of`] reads it.
    pub fn to_value(&self) -> Value {
        let mut o = Map::new();
        let a = &self.answer;
        for (k, v) in [
            ("id", &a.id),
            ("question", &a.question),
            ("answer", &a.answer),
            ("savedAt", &self.saved_at),
            ("byName", &self.by_name),
            ("answeredOn", &a.answered_on),
        ] {
            if let Some(v) = v {
                o.insert(k.into(), v.clone());
            }
        }
        o.insert("shape".into(), self.shape.clone());
        o.insert("fromSuggestion".into(), json!(self.from_suggestion));
        o.insert("fromLearned".into(), json!(self.from_learned));
        o.insert("byYou".into(), json!(a.who.by_you));
        Value::Object(o)
    }

    /// A remembered answer brought back by an undo: the answer as stored, under the undo's id.
    pub fn restored(&self, answer_id: Option<&Value>) -> Self {
        let mut row = self.clone();
        row.answer.id = answer_id.cloned();
        row.from_learned = false;
        row
    }
}

/// One event, read once.
#[derive(Debug, Clone)]
pub(super) struct Event {
    /// Its id, as text (`e:<id>` names its line; ties in time go by it).
    pub id: String,
    pub what: What,
    pub question: Option<Value>,
    /// Whether the question is a forgotten pattern's marker.
    pub marker: bool,
    pub answer_id: Option<Value>,
    /// When it was saved, in milliseconds (0 when it can't be read).
    pub time: f64,
    /// A remembered answer read as an event.
    older: bool,
    pub row: Remembered,
}

impl Event {
    fn new(v: &Value, what: What, answer_id: Option<Value>, older: bool) -> Self {
        let question = v.get("question").cloned();
        let shape = v.get("shape").filter(|s| truthy(Some(s))).cloned();
        let row = Remembered {
            answer: Answer {
                id: answer_id.clone(),
                question: question.clone(),
                answer: v.get("answer").cloned(),
                who: Who::read(v),
                answered_on: v.get("answeredOn").cloned(),
            },
            by_name: v.get("byName").cloned(),
            saved_at: v.get("savedAt").cloned(),
            shape: shape.unwrap_or(Value::Null),
            from_suggestion: truthy(v.get("fromSuggestion")),
            from_learned: what == What::Changed,
        };
        Self {
            id: text(v.get("id")),
            what,
            marker: is_marker(question.as_ref()),
            question,
            answer_id,
            time: time(v),
            older,
            row,
        }
    }

    /// A stored event.
    pub fn read(v: &Value) -> Self {
        Self::new(
            v,
            What::read(v.get("what")),
            v.get("answerId").cloned(),
            truthy(v.get("older")),
        )
    }

    /// The id it was saved under, when it has one (`e.answerId || null`).
    pub fn answer_id_or_null(&self) -> Value {
        self.answer_id
            .clone()
            .filter(|v| truthy(Some(v)))
            .unwrap_or(Value::Null)
    }
}

/// One remembered answer, read once: as an older event (`allEvents`), and as it is stored, under
/// no id, to bring back on an undo.
#[derive(Debug, Clone)]
pub(super) struct StoredAnswer {
    pub event: Event,
    pub stored: Remembered,
}

impl StoredAnswer {
    pub fn read(a: &Value) -> Self {
        let what = if is_marker(a.get("question")) {
            What::Forgotten
        } else if truthy(a.get("fromLearned")) {
            What::Changed
        } else {
            What::Answered
        };
        let event = Event::new(a, what, a.get("id").cloned(), true);
        let mut stored = event.row.clone();
        stored.answer.id = None;
        stored.from_learned = false;
        Self { event, stored }
    }
}

/// A time as a sort key: -0 and 0 alike, as JavaScript's `<` has them (a time is never NaN).
pub(super) fn order_key(time: f64) -> f64 {
    time + 0.0
}

/// `allEvents`: the events, with a remembered answer that has none read as answered when it was
/// saved, in time order.
pub(super) fn all_events(events: &[Value], answers: &[StoredAnswer]) -> Vec<Event> {
    let mut all: Vec<Event> = events.iter().map(Event::read).collect();
    let known: HashSet<String> = all
        .iter()
        .filter(|e| {
            matches!(e.what, What::Answered | What::Changed)
                || (e.what == What::Forgotten && e.marker)
        })
        .filter(|e| truthy(e.answer_id.as_ref()))
        .map(|e| key(e.answer_id.as_ref()))
        .collect();
    for a in answers {
        if !known.contains(&key(a.event.answer_id.as_ref())) {
            all.push(a.event.clone());
        }
    }
    all.sort_by(|a, b| {
        order_key(a.time)
            .total_cmp(&order_key(b.time))
            .then_with(|| u8::from(!a.older).cmp(&u8::from(!b.older)))
            .then_with(|| compare_text(&a.id, &b.id))
    });
    all
}
