//! What the port keeps of JavaScript's own rules, so the Rust engine reads a camp exactly as
//! today's engine does: which values count as "there" (truthy), how a value reads as text
//! (`String(value)`), how text is compared (UTF-16 code units, never locale: GEN-1.1), and a map
//! that keeps the order its keys first went in, as a JavaScript `Map` does.

use std::cmp::Ordering;

use serde_json::Value;

use crate::canonical::js_number;

/// Whether JavaScript counts the value as there: not missing, `null`, `false`, `0` or `""`.
pub fn truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|x| x != 0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// `value || null`.
pub fn or_null(value: Option<&Value>) -> Value {
    if truthy(value) {
        value.cloned().unwrap_or(Value::Null)
    } else {
        Value::Null
    }
}

/// `value || ""`.
pub fn or_empty(value: Option<&Value>) -> Value {
    if truthy(value) {
        value.cloned().unwrap_or_default()
    } else {
        Value::from("")
    }
}

/// `String(value)`: what JavaScript writes when it puts the value in text.
pub fn text(value: Option<&Value>) -> String {
    match value {
        None => "undefined".into(),
        Some(Value::Null) => "null".into(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(Value::Number(n)) => n.as_f64().map_or_else(|| "NaN".into(), js_number),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Array(items)) => items
            .iter()
            .map(|v| match v {
                Value::Null => String::new(),
                other => text(Some(other)),
            })
            .collect::<Vec<_>>()
            .join(","),
        Some(Value::Object(_)) => "[object Object]".into(),
    }
}

/// A number, when the value is one.
pub fn number(value: Option<&Value>) -> Option<f64> {
    value.and_then(Value::as_f64)
}

/// `setup.js` wholeNumber: a number rounded down, or nothing when it isn't a number.
pub fn whole_number(value: Option<&Value>) -> Option<f64> {
    number(value).map(f64::floor)
}

/// Text compared by UTF-16 code unit, as JavaScript's `<` compares strings (`c/terms`
/// compareText): never by locale.
pub fn compare_text(a: &str, b: &str) -> Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}

/// Two values compared as `compareText` compares them: each as `String(value)`.
pub fn compare_values(a: Option<&Value>, b: Option<&Value>) -> Ordering {
    compare_text(&text(a), &text(b))
}

/// A number as a JSON value, written back as JavaScript would.
pub fn num(x: f64) -> Value {
    serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number)
}

/// A map in the order its keys first went in, as JavaScript's `Map`: setting a key it has
/// already keeps the key's place and changes its value.
#[derive(Debug, Clone, PartialEq)]
pub struct JsMap<V> {
    entries: Vec<(Value, V)>,
}

impl<V> Default for JsMap<V> {
    fn default() -> Self {
        Self {
            entries: Vec::new(),
        }
    }
}

impl<V> JsMap<V> {
    /// An empty map.
    pub fn new() -> Self {
        Self::default()
    }

    /// Sets the key's value.
    pub fn set(&mut self, key: Value, value: V) {
        match self.entries.iter_mut().find(|(k, _)| *k == key) {
            Some(entry) => entry.1 = value,
            None => self.entries.push((key, value)),
        }
    }

    /// The key's value.
    pub fn get(&self, key: &Value) -> Option<&V> {
        self.entries.iter().find(|(k, _)| k == key).map(|(_, v)| v)
    }

    /// The key's value, to change.
    pub fn get_mut(&mut self, key: &Value) -> Option<&mut V> {
        self.entries
            .iter_mut()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v)
    }

    /// Whether the map has the key.
    pub fn has(&self, key: &Value) -> bool {
        self.get(key).is_some()
    }

    /// The entries in order.
    pub fn iter(&self) -> impl Iterator<Item = (&Value, &V)> {
        self.entries.iter().map(|(k, v)| (k, v))
    }

    /// The keys in order.
    pub fn keys(&self) -> impl Iterator<Item = &Value> {
        self.entries.iter().map(|(k, _)| k)
    }

    /// The values in order.
    pub fn values(&self) -> impl Iterator<Item = &V> {
        self.entries.iter().map(|(_, v)| v)
    }

    /// How many keys.
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    /// Whether it has no keys.
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }
}

/// A list without repeats, in the order each first went in, as JavaScript's `Set`.
pub fn push_once(list: &mut Vec<Value>, value: Value) {
    if !list.contains(&value) {
        list.push(value);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn truthy_as_javascript() {
        for v in [json!(null), json!(false), json!(0), json!(""), json!(0.0)] {
            assert!(!truthy(Some(&v)), "{v}");
        }
        for v in [json!(1), json!("0"), json!([]), json!({})] {
            assert!(truthy(Some(&v)), "{v}");
        }
        assert!(!truthy(None));
    }

    #[test]
    fn text_as_javascript() {
        assert_eq!(text(None), "undefined");
        assert_eq!(text(Some(&json!(null))), "null");
        assert_eq!(text(Some(&json!(2.0))), "2");
        assert_eq!(text(Some(&json!(1.5))), "1.5");
    }

    /// GEN-1.1: compared by UTF-16 code unit: an emoji (a surrogate pair) sorts before U+FF5E.
    #[test]
    fn gen_1_1_compares_by_code_unit() {
        assert_eq!(compare_text("B", "a"), Ordering::Less);
        assert_eq!(compare_text("\u{1F600}", "\u{FF5E}"), Ordering::Less);
        assert_eq!(compare_text("ab", "a"), Ordering::Greater);
    }

    #[test]
    fn a_map_keeps_first_place_and_last_value() {
        let mut m = JsMap::new();
        m.set(json!("b"), 1);
        m.set(json!("a"), 2);
        m.set(json!("b"), 3);
        let got: Vec<_> = m.iter().map(|(k, v)| (k.clone(), *v)).collect();
        assert_eq!(got, vec![(json!("b"), 3), (json!("a"), 2)]);
    }
}
