//! What an import saves with its answers (`patterns.js` withLearning, staleAuto,
//! autoAppliedIn): each answer's shape and whether it took the card's suggestion (MEMO-3.2), the
//! answers Shoresh filled in on its own left out of learning (MEMO-5.1, MEMO-7.5).

use serde_json::{Map, Value};

use crate::js::{compare_text, text};

use super::cards::{Card, same};
use super::requests::Offered;

/// One answer to remember, read once; the entry itself is kept, as it is saved as it came.
pub struct Entry<'a> {
    /// The entry as it came.
    pub raw: &'a Value,
    /// Its question's key as it came, for `===`.
    pub key_raw: Option<&'a Value>,
    /// Its key as an object's key: `String(entry.key)`.
    pub key: String,
    /// Its answer.
    pub answer: Option<&'a Value>,
}

impl<'a> Entry<'a> {
    /// Reads an entry once.
    pub fn read(raw: &'a Value) -> Self {
        let key_raw = raw.get("key");
        Self {
            raw,
            key_raw,
            key: text(key_raw),
            answer: raw.get("answer"),
        }
    }

    /// Whether the offer on its key (a suggestion, or an answer filled in on its own) is the
    /// answer it gives.
    fn took(&self, offered: &Offered<'_>) -> bool {
        offered
            .value_at(&self.key)
            .is_some_and(|v| same(v, self.answer))
    }
}

/// `withLearning`: the answers to remember, each with the question's shape and whether it agreed
/// with its card's suggestion (MEMO-3.2); the answers Shoresh filled in on its own left out
/// (MEMO-5.1).
pub fn with_learning(
    remember: &[Entry<'_>],
    cards: &[Card<'_>],
    suggestions: &Offered<'_>,
    auto: &Offered<'_>,
) -> Vec<Value> {
    remember
        .iter()
        .filter(|entry| !entry.took(auto))
        .map(|entry| {
            let mut out = entry.raw.as_object().cloned().unwrap_or_default();
            // A Map by card id: the last card with the id.
            let shape = cards
                .iter()
                .rev()
                .find(|c| same(c.id, entry.key_raw))
                .and_then(|c| c.learn_shape);
            if let Some(shape) = shape {
                out.insert("shape".into(), shape.clone());
            }
            if entry.took(suggestions) {
                out.insert("suggested".into(), Value::Bool(true));
            }
            Value::Object(out)
        })
        .collect()
}

/// `staleAuto`: the answers Shoresh filled in on its own whose question this import no longer
/// asks, by question key in code-unit order.
pub fn stale_auto(auto: &Offered<'_>, cards: &[Card<'_>]) -> Vec<String> {
    let mut out: Vec<String> = auto
        .keys()
        .filter(|id| {
            !cards
                .iter()
                .any(|c| c.id.and_then(Value::as_str) == Some(*id))
        })
        .map(str::to_string)
        .collect();
    out.sort_by(|a, b| compare_text(a, b));
    out
}

/// `autoAppliedIn`: the answers Shoresh filled in on its own that this import saves (MEMO-5.1,
/// MEMO-7.5), each `{ key, answer }`, in key order.
pub fn auto_applied_in(remember: &[Entry<'_>], auto: &Offered<'_>) -> Vec<Value> {
    let mut saved: Vec<&Entry<'_>> = remember.iter().filter(|e| e.took(auto)).collect();
    saved.sort_by(|a, b| compare_text(&a.key, &b.key));
    saved
        .into_iter()
        .map(|e| {
            let mut o = Map::new();
            if let Some(key) = e.key_raw {
                o.insert("key".into(), key.clone());
            }
            if let Some(answer) = e.answer {
                o.insert("answer".into(), answer.clone());
            }
            Value::Object(o)
        })
        .collect()
}
