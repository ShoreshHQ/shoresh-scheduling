//! Dates as the screens read and say them: `Date.parse` for the date-time text an answer is
//! saved with, and `c/terms` shortDate ("Jul 3").

use serde_json::Value;

use crate::js::{text, truthy};

/// The largest time JavaScript's `Date` holds, in milliseconds either side of 1970.
const MAX_MS: i64 = 8_640_000_000_000_000;

const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

fn digits_value(s: &str) -> Option<i64> {
    (!s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
        .then(|| s.parse().ok())
        .flatten()
}

/// Days from 1970-01-01 to the date (proleptic Gregorian).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// `Date.parse` for ECMAScript's date-time string format (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`,
/// then `THH:mm`, `:ss`, `.sss`, `Z` or `±HH:mm`; a six-digit year with a sign; as V8 reads it,
/// a day up to 31 in any month, running on into the next, and `t`, `z` in small letters), the
/// format the part sends (an Apex Datetime written as JSON), in whole milliseconds. A date-time
/// with no offset is read as UTC here, where JavaScript reads it in the machine's time zone, and
/// the other text JavaScript's engines also try to read is none here (register 113).
pub(super) fn parse_ms(s: &str) -> Option<i64> {
    let (year, rest) = if let Some(r) = s.strip_prefix('+').or_else(|| s.strip_prefix('-')) {
        let y = digits_value(r.get(..6)?)?;
        if s.starts_with('-') && y == 0 {
            return None;
        }
        (if s.starts_with('-') { -y } else { y }, r.get(6..)?)
    } else {
        (digits_value(s.get(..4)?)?, s.get(4..)?)
    };
    let (mut month, mut day, mut rest) = (1, 1, rest);
    if let Some(r) = rest.strip_prefix('-') {
        let (m, r) = two(r)?;
        month = m;
        rest = r;
        if let Some(r) = rest.strip_prefix('-') {
            let (d, r) = two(r)?;
            day = d;
            rest = r;
        }
    }
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let (mut ms, mut offset) = (0i64, 0i64);
    if let Some(r) = rest.strip_prefix(['T', 't']) {
        let (h, r) = two(r)?;
        let (mi, mut r) = two(r.strip_prefix(':')?)?;
        let mut sec = 0;
        if let Some(t) = r.strip_prefix(':') {
            let (sv, t) = two(t)?;
            sec = sv;
            r = t;
            if let Some(t) = r.strip_prefix('.') {
                let n = t.bytes().take_while(u8::is_ascii_digit).count();
                if n == 0 {
                    return None;
                }
                let frac = t.get(..n)?;
                let three: String = frac.chars().chain("000".chars()).take(3).collect();
                ms = digits_value(&three)?;
                r = t.get(n..)?;
            }
        }
        if h > 24 || mi > 59 || sec > 59 || (h == 24 && (mi > 0 || sec > 0 || ms > 0)) {
            return None;
        }
        if r == "Z" || r == "z" {
            r = "";
        } else if let Some(sign) = r.chars().next().filter(|c| *c == '+' || *c == '-') {
            let (oh, t) = two(r.get(1..)?)?;
            let (om, t) = two(t.strip_prefix(':')?)?;
            if oh > 23 || om > 59 {
                return None;
            }
            offset = (oh * 60 + om) * if sign == '+' { 1 } else { -1 };
            r = t;
        }
        if !r.is_empty() {
            return None;
        }
        ms += ((h * 60 + mi - offset) * 60 + sec) * 1000;
    } else if !rest.is_empty() {
        return None;
    }
    let t = days_from_civil(year, month, day) * 86_400_000 + ms;
    (t.abs() <= MAX_MS).then_some(t)
}

/// Two digits at the start of the text, and the rest.
fn two(t: &str) -> Option<(i64, &str)> {
    Some((digits_value(t.get(..2)?)?, t.get(2..)?))
}

/// When a row was saved, as `Date.parse(row.savedAt || "") || 0`, in milliseconds.
pub fn saved_at(saved: Option<&Value>) -> i64 {
    if truthy(saved) {
        parse_ms(&text(saved)).unwrap_or(0)
    } else {
        0
    }
}

/// The month (0 to 11) and day of a time in milliseconds since 1970, in UTC. The day count is
/// worked out in floating point, as before, so a time a moment before midnight far from 1970
/// lands where it always did.
#[allow(clippy::cast_possible_truncation)]
fn month_day(ms: f64) -> (usize, i64) {
    let days = (ms / 86_400_000.0).floor() as i64;
    // Howard Hinnant's civil_from_days.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (usize::try_from(m - 1).unwrap_or_default(), d)
}

/// A time as `new Date(value)` reads it, in milliseconds since 1970, or none when it can't be
/// read: text by [`parse_ms`], a number within `Date`'s range less its fraction, `true` as 1.
#[allow(clippy::cast_precision_loss)]
fn ms_of(value: &Value) -> Option<f64> {
    match value {
        // Within Date's range, so exact as a float.
        Value::String(s) => parse_ms(s).map(|ms| ms as f64),
        Value::Number(n) => n.as_f64().filter(|x| x.abs() <= 8.64e15).map(f64::trunc),
        Value::Bool(true) => Some(1.0),
        Value::Null | Value::Bool(false) | Value::Array(_) | Value::Object(_) => None,
    }
}

/// `c/terms` shortDate: "2026-07-03" is "Jul 3", never shifted by a time zone; a moment in time
/// the day it was, here in UTC where a browser takes its own time zone (register 115); "" when
/// it can't be read.
pub fn short_date(value: Option<&Value>) -> String {
    let Some(value) = value.filter(|v| truthy(Some(v))) else {
        return String::new();
    };
    let given = text(Some(value));
    let b = given.as_bytes();
    if b.len() == 10
        && b.get(4) == Some(&b'-')
        && b.get(7) == Some(&b'-')
        && b.iter()
            .enumerate()
            .all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
    {
        let month: usize = given.get(5..7).and_then(|m| m.parse().ok()).unwrap_or(0);
        let day: u32 = given.get(8..10).and_then(|d| d.parse().ok()).unwrap_or(0);
        return match month.checked_sub(1).and_then(|m| MONTHS.get(m)) {
            Some(name) if day != 0 => format!("{name} {day}"),
            _ => String::new(),
        };
    }
    let Some(ms) = ms_of(value) else {
        return String::new();
    };
    let (month, day) = month_day(ms);
    MONTHS
        .get(month)
        .map_or_else(String::new, |name| format!("{name} {day}"))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn iso_dates_as_javascript_reads_them() {
        assert_eq!(parse_ms("1970-01-01T00:00:00.000Z"), Some(0));
        assert_eq!(parse_ms("2026-07-01"), Some(1_782_864_000_000));
        // V8 takes a day past the month's end on into the next month.
        assert_eq!(parse_ms("2026-02-30"), Some(1_772_409_600_000));
        assert_eq!(parse_ms("2026-02-32"), None);
        assert_eq!(
            parse_ms("2026-07-01T12:00:00+02:00"),
            Some(1_782_900_000_000)
        );
    }

    #[test]
    fn short_dates() {
        assert_eq!(short_date(Some(&json!("2026-07-03"))), "Jul 3");
        assert_eq!(short_date(Some(&json!("2026-13-03"))), "");
        assert_eq!(short_date(Some(&json!("2026-07-00"))), "");
        assert_eq!(short_date(Some(&json!("2026-07-03T12:00:00Z"))), "Jul 3");
        assert_eq!(short_date(Some(&json!(-1))), "Dec 31");
        assert_eq!(short_date(None), "");
    }
}
