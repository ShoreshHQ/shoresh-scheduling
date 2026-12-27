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

    /// Answers `Date.parse` gave for the same text (node, UTC; register 113 leaves out the text it
    /// reads in the machine's time zone or by its legacy rules).
    #[test]
    fn date_times_at_the_edges_as_javascript_reads_them() {
        let cases: [(&str, Option<i64>); 26] = [
            ("2026-07-01T24:00:00Z", Some(1_782_950_400_000)),
            ("2026-07-01T24:00:01Z", None),
            ("2026-07-01T24:01:00Z", None),
            ("2026-07-01T24:00:00.001Z", None),
            ("2026-07-01T23:59:59Z", Some(1_782_950_399_000)),
            ("2026-07-01T23:60:00Z", None),
            ("2026-07-01T23:59:60Z", None),
            ("2026-07-01T23:59:59.999Z", Some(1_782_950_399_999)),
            ("2026-07-01T12:00:00+23:59", Some(1_782_820_860_000)),
            ("2026-07-01T12:00:00+24:00", None),
            ("2026-07-01T12:00:00+23:60", None),
            ("2026-07-01T12:00:00-05:30", Some(1_782_927_000_000)),
            ("2026-07-01T12:00:00.5Z", Some(1_782_907_200_500)),
            ("2026-07-01T12:00:00.123456Z", Some(1_782_907_200_123)),
            ("2026-07-01T12:00:00.Z", None),
            ("2026-07-01T12:00:00z", Some(1_782_907_200_000)),
            ("2026-07-01t12:00:00Z", Some(1_782_907_200_000)),
            ("2026-07-01T12:00:00Zx", None),
            ("2026-00-10", None),
            ("2026-12-31", Some(1_798_675_200_000)),
            ("2026-12-32", None),
            ("2026-01-00", None),
            ("2026-13-01", None),
            ("2026-07", Some(1_782_864_000_000)),
            ("2026", Some(1_767_225_600_000)),
            ("+275760-09-13T00:00:01Z", None),
        ];
        for (text, want) in cases {
            assert_eq!(parse_ms(text), want, "{text}");
        }
        assert_eq!(parse_ms("+275760-09-13T00:00:00Z"), Some(MAX_MS));
        assert_eq!(parse_ms("-271821-04-20T00:00:00Z"), Some(-MAX_MS));
        assert_eq!(parse_ms("-271821-04-19T23:59:59Z"), None);
        assert_eq!(parse_ms("+002026-07-01"), Some(1_782_864_000_000));
        assert_eq!(parse_ms("-000001-01-01"), Some(-62_198_755_200_000));
        assert_eq!(parse_ms("1969-12-31T23:59:59.999Z"), Some(-1));
    }

    /// Every day from 1960 to 2105 against a calendar walked by hand (month lengths and the leap
    /// rule), as text, as the start of the day and as its last millisecond.
    #[test]
    #[allow(clippy::cast_precision_loss)]
    fn every_day_reads_as_the_calendar_says() {
        let leap = |y: i64| y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
        let mut days: i64 = -3653; // 1960-01-01, 3,653 days before 1970-01-01
        for y in 1960..=2105_i64 {
            for (m, length) in [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
                .into_iter()
                .enumerate()
            {
                let length = length + i64::from(m == 1 && leap(y));
                for d in 1..=length {
                    let start = days * 86_400_000;
                    let text = format!("{y:04}-{:02}-{d:02}", m + 1);
                    assert_eq!(parse_ms(&text), Some(start), "{text}");
                    assert_eq!(month_day(start as f64), (m, d), "{text} start");
                    assert_eq!(month_day((start + 86_399_999) as f64), (m, d), "{text} end");
                    assert_eq!(short_date(Some(&json!(text))), format!("{} {d}", MONTHS[m]));
                    days += 1;
                }
            }
        }
    }

    /// `shortDate` reads a text of the shape 0000-00-00 as it stands, however the day reads in the
    /// calendar; text of another shape goes through `Date`.
    #[test]
    fn short_dates_by_shape() {
        for (text, want) in [
            ("2026-02-30", "Feb 30"),
            ("2026-04-31", "Apr 31"),
            ("2026-12-31", "Dec 31"),
            ("2026x07-03", ""),
            ("2026-07x03", ""),
            ("2026-07-0x", ""),
            ("2026-07-03x", ""),
            ("2026-13-03", ""),
        ] {
            assert_eq!(short_date(Some(&json!(text))), want, "{text}");
        }
    }

    /// Answers `Date.parse` gives for these (node): a sign or an hour past 24 is no date-time, a
    /// number's fraction is cut off toward zero, and the largest time is the end of the range.
    /// The signs and the year -000000 are no ISO text; the legacy reading JavaScript then tries is
    /// left out (register 113), so they read as none.
    #[test]
    fn signs_hours_and_the_end_of_the_range() {
        for text in [
            "2026-+5-01",
            "2026-07-+5",
            "20+6-07-01",
            "2026-07-01T+5:00:00Z",
            "2026-07-01T-5:00:00Z",
            "2026-07-01T12:+5:00Z",
            "2026-07-01T12:00:00+-5:00",
            "2026-07-01T25:00:00Z",
            "-000000-01-01",
            "-5",
            "+5",
        ] {
            assert_eq!(parse_ms(text), None, "{text}");
        }
        assert_eq!(parse_ms("+000000-01-01"), Some(-62_167_219_200_000));
        for (value, want) in [
            (json!(8.64e15), "Sep 13"),
            (json!(8.64e15 + 2.0), ""),
            (json!(-8.64e15), "Apr 20"),
            (json!(-0.5), "Jan 1"),
            (json!(0.5), "Jan 1"),
            (json!(-1.5), "Dec 31"),
            (json!(86_399_999.9), "Jan 1"),
            (json!(-86_400_000.5), "Dec 31"),
            (json!(1e300), ""),
        ] {
            assert_eq!(short_date(Some(&value)), want, "{value}");
        }
    }
}
