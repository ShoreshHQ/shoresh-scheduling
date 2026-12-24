//! What the port keeps of JavaScript's own rules, so the Rust engine reads a camp exactly as
//! today's engine does: which values count as "there" (truthy), how a value reads as text
//! (`String(value)`), how text is compared (UTF-16 code units, never locale: GEN-1.1), and a map
//! that keeps the order its keys first went in, as a JavaScript `Map` does.

use std::borrow::Borrow;
use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap};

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

/// Where `list.slice(0, end)` stops in a list this long: `end` cut to a whole number, NaN as 0,
/// a negative one counted from the end.
pub fn slice_end(end: f64, len: usize) -> usize {
    if end.is_nan() {
        return 0;
    }
    let end = end.trunc();
    #[allow(clippy::cast_precision_loss)]
    let len_f = len as f64;
    let at = if end < 0.0 {
        (len_f + end).max(0.0)
    } else {
        end.min(len_f)
    };
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let at = at as usize;
    at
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

/// What a [`JsMap`] looks its keys up by: the key as text, so two keys are the same key exactly
/// when JavaScript's `Map` would take them as the same (an id `"1"` and a number `1` differ).
pub trait MapKey {
    /// The key as the map looks it up.
    fn lookup(&self) -> String;
}

impl MapKey for Value {
    fn lookup(&self) -> String {
        match self {
            // The common case, kept cheap: an id is text.
            Value::String(s) => format!("\"{s}"),
            other => crate::canonical::canonical(other),
        }
    }
}

impl MapKey for String {
    fn lookup(&self) -> String {
        self.clone()
    }
}

impl MapKey for str {
    fn lookup(&self) -> String {
        self.to_owned()
    }
}

/// JavaScript's `Map`, the one map the engine keeps: entries in the order their keys first went
/// in, setting a key it has keeps the key's place, and a key taken out and put back goes last
/// (later steps walk the ledgers in that order). Quick to look up however large. Keyed by a
/// record's id as read (`Value`, the default) or by a ledger's text key (`String`, [`Ledger`]).
#[derive(Debug, Clone)]
pub struct JsMap<V, K = Value> {
    next: u64,
    order: BTreeMap<u64, (K, V)>,
    at: HashMap<String, u64>,
}

/// A build's ledger (`weekState.js`): a [`JsMap`] keyed by text such as `group|day|block`.
pub type Ledger<V> = JsMap<V, String>;

impl<V, K> Default for JsMap<V, K> {
    fn default() -> Self {
        Self {
            next: 0,
            order: BTreeMap::new(),
            at: HashMap::new(),
        }
    }
}

impl<V: PartialEq, K: PartialEq> PartialEq for JsMap<V, K> {
    fn eq(&self, other: &Self) -> bool {
        self.order.values().eq(other.order.values())
    }
}

impl<V, K: MapKey> JsMap<V, K> {
    /// An empty map.
    pub fn new() -> Self {
        Self::default()
    }

    /// Sets the key's value, keeping its place if it has one.
    pub fn set(&mut self, key: K, value: V) {
        let k = key.lookup();
        if let Some(v) = self.at.get(&k).and_then(|i| self.order.get_mut(i)) {
            v.1 = value;
            return;
        }
        self.at.insert(k, self.next);
        self.order.insert(self.next, (key, value));
        self.next += 1;
    }

    /// The key's value.
    pub fn get<Q>(&self, key: &Q) -> Option<&V>
    where
        K: Borrow<Q>,
        Q: MapKey + ?Sized,
    {
        self.at
            .get(&key.lookup())
            .and_then(|i| self.order.get(i))
            .map(|(_, v)| v)
    }

    /// The key's value, to change.
    pub fn get_mut<Q>(&mut self, key: &Q) -> Option<&mut V>
    where
        K: Borrow<Q>,
        Q: MapKey + ?Sized,
    {
        let i = *self.at.get(&key.lookup())?;
        self.order.get_mut(&i).map(|(_, v)| v)
    }

    /// Whether the map has the key.
    pub fn has<Q>(&self, key: &Q) -> bool
    where
        K: Borrow<Q>,
        Q: MapKey + ?Sized,
    {
        self.at.contains_key(&key.lookup())
    }

    /// Takes the key out.
    pub fn delete<Q>(&mut self, key: &Q)
    where
        K: Borrow<Q>,
        Q: MapKey + ?Sized,
    {
        if let Some(i) = self.at.remove(&key.lookup()) {
            self.order.remove(&i);
        }
    }
}

impl<V, K> JsMap<V, K> {
    /// The entries in order.
    pub fn iter(&self) -> impl Iterator<Item = (&K, &V)> {
        self.order.values().map(|(k, v)| (k, v))
    }

    /// The keys in order.
    pub fn keys(&self) -> impl Iterator<Item = &K> {
        self.order.values().map(|(k, _)| k)
    }

    /// The values in order.
    pub fn values(&self) -> impl Iterator<Item = &V> {
        self.order.values().map(|(_, v)| v)
    }

    /// How many keys.
    pub fn len(&self) -> usize {
        self.at.len()
    }

    /// Whether it has no keys.
    pub fn is_empty(&self) -> bool {
        self.at.is_empty()
    }
}

/// A list without repeats, in the order each first went in, as JavaScript's `Set`.
pub fn push_once(list: &mut Vec<Value>, value: Value) {
    if !list.contains(&value) {
        list.push(value);
    }
}

/// JavaScript's `Math.max` of two numbers: NaN when either is (Rust's `f64::max` drops it).
pub fn max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else {
        a.max(b)
    }
}

/// JavaScript's `Math.min` of two numbers: NaN when either is.
pub fn min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else {
        a.min(b)
    }
}

/// JavaScript's `x || 0` for a number that may be missing: 0 for missing, 0 or NaN.
pub fn or_zero(x: Option<f64>) -> f64 {
    x.filter(|v| *v != 0.0 && !v.is_nan()).unwrap_or(0.0)
}

/// A sort comparator written `x || y || ...` in JavaScript, each term a difference: the first
/// term that is neither 0 nor NaN decides; none, and the two are equal. Only the old week build, in
/// tests, still sorts by it.
#[cfg(test)]
pub fn compare_by(terms: &[f64]) -> Ordering {
    terms
        .iter()
        .find(|t| **t != 0.0 && !t.is_nan())
        .map_or(Ordering::Equal, |t| {
            if *t < 0.0 {
                Ordering::Less
            } else {
                Ordering::Greater
            }
        })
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

    /// JavaScript's `||` comparator: 0 and NaN pass to the next term.
    #[test]
    fn compare_by_reads_like_javascript() {
        assert_eq!(compare_by(&[0.0, f64::NAN, -2.0]), Ordering::Less);
        assert_eq!(compare_by(&[f64::NAN]), Ordering::Equal);
        assert!(max(0.0, f64::NAN).is_nan());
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

    /// `Number(value)` and `slice`'s end, as JavaScript reads them.
    #[test]
    fn numbers_and_slices_as_javascript() {
        for (v, want) in [
            (json!("3"), 3.0_f64),
            (json!(" 1.5 "), 1.5),
            (json!("0x1A"), 26.0),
            (json!(""), 0.0),
            (json!(true), 1.0),
        ] {
            assert_eq!(to_number(&v).to_bits(), want.to_bits(), "{v}");
        }
        for v in [
            json!("abc"),
            json!("inf"),
            json!("nan"),
            json!({}),
            json!([1, 2]),
        ] {
            assert!(to_number(&v).is_nan(), "{v}");
        }
        assert_eq!(slice_end(f64::NAN, 4), 0);
        assert_eq!(slice_end(1.5, 4), 1);
        assert_eq!(slice_end(-3.0, 4), 1);
        assert_eq!(slice_end(-9.0, 4), 0);
        assert_eq!(slice_end(9.0, 4), 4);
    }

    /// A key taken out and put back goes last; an id and a number of the same text differ.
    #[test]
    fn a_key_put_back_goes_last() {
        let mut m: Ledger<u32> = Ledger::new();
        m.set("x".into(), 1);
        m.set("y".into(), 2);
        m.delete("x");
        m.set("x".into(), 3);
        let got: Vec<_> = m.iter().map(|(k, v)| (k.clone(), *v)).collect();
        assert_eq!(got, vec![("y".to_owned(), 2), ("x".to_owned(), 3)]);
        let mut ids = JsMap::new();
        ids.set(json!("1"), 'a');
        ids.set(json!(1), 'b');
        assert_eq!(ids.len(), 2);
    }
}
