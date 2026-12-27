//! The edge for an import's questions: each card read once into a [`Card`], the objects a
//! request keys by question id ([`ById`]), and JavaScript's `===`, which the suggestions use to
//! match a card's values.

use serde_json::{Map, Value};

use crate::js::{text, truthy};

/// JavaScript's `a === b` for two JSON values: a list or an object is never the same.
pub fn same(a: Option<&Value>, b: Option<&Value>) -> bool {
    match (a, b) {
        (None, None) | (Some(Value::Null), Some(Value::Null)) => true,
        (Some(Value::Bool(x)), Some(Value::Bool(y))) => x == y,
        (Some(Value::String(x)), Some(Value::String(y))) => x == y,
        (Some(Value::Number(x)), Some(Value::Number(y))) => x.as_f64() == y.as_f64(),
        _ => false,
    }
}

/// One question of an import, read once.
pub struct Card<'a> {
    /// Its id as it came, for `===`.
    pub id: Option<&'a Value>,
    /// Its id as an object's key: `String(card.id)`.
    pub key: String,
    /// Its question as the templates read it: `String(card.id || "")`.
    pub question: String,
    /// The values its options offer (`card.options.map((o) => o.value)`).
    pub options: Vec<Option<&'a Value>>,
    /// What "the same" means on it, when it says (`card.learn.same`).
    pub learn_same: Option<&'a Value>,
    /// Its shape, when it has one (`card.learn.shape`).
    pub learn_shape: Option<&'a Value>,
    /// Whether it is answered already (`card.answer`).
    pub answered: bool,
}

impl<'a> Card<'a> {
    /// Reads a card once.
    pub fn read(raw: &'a Value) -> Self {
        let id = raw.get("id");
        let learn = raw.get("learn").filter(|l| truthy(Some(l)));
        Self {
            id,
            key: text(id),
            question: if truthy(id) { text(id) } else { String::new() },
            options: raw
                .get("options")
                .and_then(Value::as_array)
                .map(|options| options.iter().map(|o| o.get("value")).collect())
                .unwrap_or_default(),
            learn_same: learn.and_then(|l| l.get("same")),
            learn_shape: learn
                .and_then(|l| l.get("shape"))
                .filter(|s| truthy(Some(s))),
            answered: truthy(raw.get("answer")),
        }
    }

    /// Whether one of its options offers this value.
    pub fn offers(&self, value: &Value) -> bool {
        self.options.iter().any(|v| same(*v, Some(value)))
    }

    /// Whether it asks what kind a name is.
    pub fn asks_kind(&self) -> bool {
        self.question.starts_with("kind|")
    }
}

/// A request's object by question id: the answers remembered, or what was offered on each
/// question as the screens send it back (the suggestions, or the answers filled in on their
/// own).
pub struct ById<'a>(pub Option<&'a Map<String, Value>>);

impl<'a> ById<'a> {
    /// Every key, in the object's order.
    pub fn keys(&self) -> impl Iterator<Item = &'a str> {
        self.0.into_iter().flat_map(Map::keys).map(String::as_str)
    }

    /// Whether it has this key.
    pub fn contains(&self, key: &str) -> bool {
        self.0.is_some_and(|m| m.contains_key(key))
    }

    /// The offer's value on this key (`offer.value`), when there is an offer at all.
    pub fn value_at(&self, key: &str) -> Option<Option<&'a Value>> {
        self.0
            .and_then(|m| m.get(key))
            .filter(|v| truthy(Some(v)))
            .map(|v| v.get("value"))
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{Card, same};

    /// JavaScript's `===` on two values of one kind: numbers by value, and a whole number is one
    /// number however it is written.
    #[test]
    fn numbers_match_by_value() {
        assert!(same(Some(&json!(1)), Some(&json!(1))));
        assert!(same(Some(&json!(1)), Some(&json!(1.0))));
        assert!(same(Some(&json!(0.5)), Some(&json!(0.5))));
        assert!(!same(Some(&json!(1)), Some(&json!(2))));
        assert!(!same(Some(&json!(1)), Some(&json!("1"))));
    }

    /// JavaScript's `===` on true, false and null, and on a value that is not there.
    #[test]
    fn booleans_and_nothing_match_as_triple_equals() {
        assert!(same(Some(&json!(true)), Some(&json!(true))));
        assert!(same(Some(&json!(false)), Some(&json!(false))));
        assert!(!same(Some(&json!(true)), Some(&json!(false))));
        assert!(!same(Some(&json!(false)), Some(&json!(0))));
        assert!(same(Some(&json!(null)), Some(&json!(null))));
        assert!(!same(Some(&json!(null)), None));
        assert!(same(None, None));
        assert!(!same(Some(&json!(null)), Some(&json!(false))));
        assert!(!same(Some(&json!([])), Some(&json!([]))));
        assert!(!same(Some(&json!({})), Some(&json!({}))));
    }

    /// A question asks what kind a name is when its id starts "kind|" (`startsWith("kind|")`).
    #[test]
    fn only_kind_bar_asks_what_kind() {
        for (id, want) in [
            ("kind|Swim|", true),
            ("kind|", true),
            ("kind", false),
            ("kinds|Swim", false),
            ("a kind|Swim", false),
            ("Kind|Swim", false),
        ] {
            let raw = json!({ "id": id });
            assert_eq!(Card::read(&raw).asks_kind(), want, "{id}");
        }
    }
}
