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

/// JavaScript's whitespace and line terminators, as `Number()` and `trim()` strip them: Unicode
/// spaces and the byte-order mark, but not U+0085.
pub fn js_space(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}

/// A StrDecimalLiteral's digits: digits, at most one point with a digit on either side of it,
/// then an optional exponent with digits.
fn decimal_literal(s: &str) -> bool {
    let (mantissa, exponent) = match s.find(['e', 'E']) {
        Some(i) => (s.get(..i).unwrap_or_default(), s.get(i + 1..)),
        None => (s, None),
    };
    let (whole, fraction) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let digits = |t: &str| t.bytes().all(|c| c.is_ascii_digit());
    let mantissa_ok =
        digits(whole) && digits(fraction) && !(whole.is_empty() && fraction.is_empty());
    let exponent_ok = exponent.is_none_or(|e| {
        let e = e.strip_prefix(['+', '-']).unwrap_or(e);
        !e.is_empty() && digits(e)
    });
    mantissa_ok && exponent_ok
}

/// JavaScript's `Number(text)` (ECMAScript StringToNumber): spaces trimmed; nothing left is 0;
/// `Infinity` with an optional sign; `0x`, `0o`, `0b` with no sign; otherwise a decimal with an
/// optional sign. Anything else is NaN.
pub fn string_to_number(text: &str) -> f64 {
    let t = text.trim_matches(js_space);
    if t.is_empty() {
        return 0.0;
    }
    for (prefix, radix) in [
        ("0x", 16),
        ("0X", 16),
        ("0o", 8),
        ("0O", 8),
        ("0b", 2),
        ("0B", 2),
    ] {
        if let Some(rest) = t.strip_prefix(prefix) {
            if rest.is_empty() || !rest.chars().all(|c| c.is_digit(radix)) {
                return f64::NAN;
            }
            return u128::from_str_radix(rest, radix).map_or_else(
                |_| {
                    rest.chars().fold(0.0, |n, c| {
                        n * f64::from(radix) + f64::from(c.to_digit(radix).unwrap_or(0))
                    })
                },
                |n| {
                    #[allow(clippy::cast_precision_loss)]
                    let x = n as f64;
                    x
                },
            );
        }
    }
    let (sign, unsigned) = match t.strip_prefix('-') {
        Some(rest) => (-1.0, rest),
        None => (1.0, t.strip_prefix('+').unwrap_or(t)),
    };
    if unsigned == "Infinity" {
        return sign * f64::INFINITY;
    }
    if !decimal_literal(unsigned) {
        return f64::NAN;
    }
    // Rust reads decimal text correctly rounded, as JavaScript does; past the largest double it
    // is infinity, as there.
    unsigned.parse::<f64>().map_or(f64::NAN, |x| sign * x)
}

/// JavaScript's `Number(value)` for a JSON value: a number as it is, `true` 1, `false` and
/// `null` 0, text by [`string_to_number`]; a list or object NaN (the values a count holds).
pub fn to_number(value: &Value) -> f64 {
    match value {
        Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Value::Bool(b) => f64::from(u8::from(*b)),
        Value::Null => 0.0,
        Value::String(s) => string_to_number(s),
        _ => f64::NAN,
    }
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

    /// `Number(text)` as Node gives it, case by case.
    #[test]
    fn string_to_number_as_javascript() {
        let nan = f64::NAN;
        let inf = f64::INFINITY;
        let cases: [(&str, f64); 34] = [
            ("", 0.0),
            ("  ", 0.0),
            (" 12 ", 12.0),
            ("\t\n3\u{a0}", 3.0),
            ("1.5", 1.5),
            ("-2", -2.0),
            (".5", 0.5),
            ("5.", 5.0),
            ("+.5", 0.5),
            (".", nan),
            ("1e3", 1000.0),
            ("1E-2", 0.01),
            ("1e", nan),
            ("0x10", 16.0),
            ("0X1f", 31.0),
            ("-0x10", nan),
            ("0b101", 5.0),
            ("0o17", 15.0),
            ("0b2", nan),
            ("Infinity", inf),
            ("-Infinity", -inf),
            ("+Infinity", inf),
            ("infinity", nan),
            ("inf", nan),
            ("NaN", nan),
            ("1_000", nan),
            ("12px", nan),
            ("0012", 12.0),
            ("\u{feff}7", 7.0),
            ("1.7976931348623159e308", inf),
            ("0x", nan),
            ("00x1", nan),
            ("1e400", inf),
            ("\u{2028}7", 7.0),
        ];
        for (text, want) in cases {
            let got = string_to_number(text);
            assert!(
                got.to_bits() == want.to_bits() || (got.is_nan() && want.is_nan()),
                "{text:?}: {got}"
            );
        }
        assert_eq!(to_number(&json!(true)), 1.0);
        assert_eq!(to_number(&json!(null)), 0.0);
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
