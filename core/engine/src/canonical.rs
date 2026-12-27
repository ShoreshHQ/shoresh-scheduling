//! A value as the rulebook compares it, byte for byte (`rulebook/js/canonical.js`): JSON with
//! every object's keys sorted by UTF-16 code unit and no spaces, written exactly as JavaScript's
//! `JSON.stringify` writes it, numbers and escapes included, so the same value gives the same
//! bytes from every engine on every machine.

use std::fmt::Write;

use serde_json::Value;

use crate::order::sort_by;

/// The bytes compared.
pub fn canonical(value: &Value) -> String {
    let mut out = String::new();
    write_value(&mut out, value);
    out
}

fn write_value(out: &mut String, value: &Value) {
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        // JavaScript reads every number as a double; write it back the way it does.
        Value::Number(n) => match n.as_f64() {
            Some(x) => out.push_str(&js_number(x)),
            None => out.push_str("null"),
        },
        Value::String(s) => write_string(out, s),
        Value::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write_value(out, item);
            }
            out.push(']');
        }
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            sort_by(&mut keys, |a, b| key_order(a, b));
            out.push('{');
            for (i, key) in keys.into_iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write_string(out, key);
                out.push(':');
                if let Some(v) = map.get(key) {
                    write_value(out, v);
                }
            }
            out.push('}');
        }
    }
}

/// The order `JSON.stringify` writes an object's keys in once `canonical.js` has sorted them:
/// keys that are array indexes ("0", "9", "10": no leading zero, under 2^32 - 1) first, in
/// numeric order, then every other key by UTF-16 code unit.
fn key_order(a: &str, b: &str) -> std::cmp::Ordering {
    match (array_index(a), array_index(b)) {
        (Some(x), Some(y)) => x.cmp(&y),
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (None, None) => a.encode_utf16().cmp(b.encode_utf16()),
    }
}

fn array_index(key: &str) -> Option<u32> {
    let n: u32 = key.parse().ok()?;
    (n != u32::MAX && n.to_string() == key).then_some(n)
}

/// A string as `JSON.stringify` writes it: `"` and `\` escaped, the five short escapes, every
/// other control character as `\u00xx`, everything else as it is.
fn write_string(out: &mut String, s: &str) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{08}' => out.push_str("\\b"),
            '\u{0c}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c < ' ' => {
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

/// A number as JavaScript writes it (ECMAScript Number::toString): the shortest digits that read
/// back the same, in plain form from 1e-7 up to 1e21 and as an exponent outside it.
pub fn js_number(x: f64) -> String {
    if !x.is_finite() {
        // JSON.stringify writes NaN and Infinity as null.
        return "null".into();
    }
    if x == 0.0 {
        return "0".into();
    }
    let sign = if x < 0.0 { "-" } else { "" };
    // Rust's shortest round-trip digits, as "d.ddde-7".
    let sci = format!("{:e}", x.abs());
    let (mantissa, exp) = sci.split_once('e').unwrap_or((sci.as_str(), "0"));
    let digits: String = mantissa.chars().filter(char::is_ascii_digit).collect();
    let n = exp.parse::<i64>().unwrap_or(0) + 1;
    let digits = halfway_to_even(x.abs(), digits, n);
    let k = digits.len() as i64;
    let body = if k <= n && n <= 21 {
        format!("{digits}{}", "0".repeat((n - k) as usize))
    } else if 0 < n && n <= 21 {
        match digits.split_at_checked(n as usize) {
            Some((int, frac)) => format!("{int}.{frac}"),
            None => digits,
        }
    } else if -6 < n && n <= 0 {
        format!("0.{}{digits}", "0".repeat((-n) as usize))
    } else {
        let e = n - 1;
        let e = if e >= 0 {
            format!("+{e}")
        } else {
            e.to_string()
        };
        match digits.split_at_checked(1) {
            Some((first, rest)) if !rest.is_empty() => format!("{first}.{rest}e{e}"),
            _ => format!("{digits}e{e}"),
        }
    };
    format!("{sign}{body}")
}

/// ECMAScript Number::toString: when the shortest digits could round either way because the
/// number lies exactly halfway between them, the even one is chosen (Rust rounds such a tie up):
/// 0.094974517822265625 is written 0.09497451782226562, not ...563.
fn halfway_to_even(x: f64, digits: String, n: i64) -> String {
    // Every f64 has an exact decimal form of at most 767 significant digits.
    let exact = format!("{x:.800e}");
    let (mantissa, exp) = exact.split_once('e').unwrap_or((exact.as_str(), "0"));
    if exp.parse::<i64>().unwrap_or(0) + 1 != n {
        return digits;
    }
    let all: String = mantissa.chars().filter(char::is_ascii_digit).collect();
    let k = digits.len();
    let (Some(kept), Some(rest)) = (all.get(..k), all.get(k..)) else {
        return digits;
    };
    let tie = rest.starts_with('5') && rest.chars().skip(1).all(|c| c == '0');
    let even = kept.ends_with(['0', '2', '4', '6', '8']);
    if tie && even && kept != digits {
        kept.to_owned()
    } else {
        digits
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// A number exactly halfway between its two shortest forms is written with the even one, as
    /// JavaScript writes it (a tie-break draw, GEN-3.11, is such a number).
    #[test]
    #[allow(clippy::excessive_precision)]
    fn a_halfway_number_is_written_even() {
        assert_eq!(js_number(0.094_974_517_822_265_625), "0.09497451782226562");
        // The lower form odd: the even one is the upper.
        assert_eq!(
            js_number(0.000_001_788_139_343_261_718_75),
            "0.0000017881393432617188"
        );
        assert_eq!(
            js_number(0.000_003_457_069_396_972_656_25),
            "0.0000034570693969726562"
        );
        assert_eq!(
            js_number(-0.094_974_517_822_265_625),
            "-0.09497451782226562"
        );
        assert_eq!(js_number(0.5), "0.5");
        assert_eq!(js_number(1e21), "1e+21");
    }

    #[test]
    fn keys_sorted_by_code_unit_no_spaces() {
        // "Z" (0x5A) before "a" (0x61); U+FB01 after U+1F600's first code unit (0xD83D).
        let v = json!({"b": 1, "a": [true, null], "Z": "x", "\u{fb01}": 0, "\u{1f600}": 0});
        assert_eq!(
            canonical(&v),
            "{\"Z\":\"x\",\"a\":[true,null],\"b\":1,\"\u{1f600}\":0,\"\u{fb01}\":0}"
        );
    }

    /// Written by rulebook/js/canonical.js:
    /// `canonical({b:1,"10":1,"9":1,"09":1,"-1":1,"4294967295":1,"4294967294":1,a:1})`.
    #[test]
    fn array_index_keys_first_in_numeric_order_as_javascript_does() {
        let v = json!({"b":1,"10":1,"9":1,"09":1,"-1":1,"4294967295":1,"4294967294":1,"a":1});
        assert_eq!(
            canonical(&v),
            r#"{"9":1,"10":1,"4294967294":1,"-1":1,"09":1,"4294967295":1,"a":1,"b":1}"#
        );
    }

    #[test]
    fn numbers_as_javascript_writes_them() {
        let cases = [
            (1.0, "1"),
            (-0.0, "0"),
            (0.5, "0.5"),
            (123.456, "123.456"),
            (1e21, "1e+21"),
            (1e20, "100000000000000000000"),
            (1.5e-7, "1.5e-7"),
            (0.000001, "0.000001"),
            (-2.5e30, "-2.5e+30"),
            (0.1 + 0.2, "0.30000000000000004"),
        ];
        for (x, want) in cases {
            assert_eq!(js_number(x), want, "{x}");
        }
    }

    #[test]
    fn strings_escaped_as_javascript_does() {
        let v = json!("a\"b\\c\n\u{1}\u{7f}\u{2028}é");
        assert_eq!(canonical(&v), "\"a\\\"b\\\\c\\n\\u0001\u{7f}\u{2028}é\"");
    }
}
