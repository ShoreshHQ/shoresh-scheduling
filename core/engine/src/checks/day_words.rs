//! How the checks' lines say a day (`checks.js` dayWord, `c/dayNames` spokenWeekday): its
//! weekday's name, or "Day 3" in a season that numbers its days (WEEK-1.7).

/// Day names by weekday (1 Monday ... 7 Sunday).
const DAY_NAMES: [&str; 8] = [
    "",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
];

/// A weekday's name (1 Monday ... 7 Sunday); "" for none.
pub fn day_name(weekday: u32) -> &'static str {
    usize::try_from(weekday)
        .ok()
        .and_then(|w| DAY_NAMES.get(w))
        .copied()
        .unwrap_or("")
}

/// WEEK-1.7: a weekday in a season that numbers its days from `first_day`: "Day 3", restarting
/// every week, worked out as `c/dayNames` does in JavaScript (`%` keeps the dividend's sign, as
/// Rust's does; a first day that isn't a number says "Day NaN").
fn numbered(weekday: u32, first_day: f64) -> String {
    let n = (f64::from(weekday) - first_day + 7.0) % 7.0 + 1.0;
    let said = if n.is_nan() {
        "NaN".to_owned()
    } else {
        crate::canonical::js_number(n)
    };
    format!("Day {said}")
}

/// A day as the lines say it (`checks.js` dayWord), from its weekday: its name, or "Day 3" in a
/// season that numbers its days (`numbered_from`: the first day of its week, WEEK-1.7); "" when
/// its date is no date.
pub fn day_word(weekday: Option<u32>, numbered_from: Option<f64>) -> String {
    match (weekday, numbered_from) {
        (Some(w), Some(first)) => numbered(w, first),
        (Some(w), None) => day_name(w).to_owned(),
        (None, _) => String::new(),
    }
}

/// An early-week goal's weekday as a person reads it (`c/dayNames` spokenWeekday): "Day 3" in a
/// numbered season, else its name ("" for none).
pub fn spoken_weekday(weekday: u32, numbered_from: Option<f64>) -> String {
    match numbered_from {
        Some(first) if !day_name(weekday).is_empty() => numbered(weekday, first),
        _ => day_name(weekday).to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// WEEK-1.7: a numbered season says "Day n" from its first day; a named one says the name.
    #[test]
    fn week_1_7_days_are_named_or_numbered() {
        assert_eq!(day_word(Some(3), None), "Wednesday");
        assert_eq!(day_word(Some(3), Some(1.0)), "Day 3");
        assert_eq!(day_word(Some(1), Some(3.0)), "Day 6");
        assert_eq!(day_word(Some(1), Some(f64::NAN)), "Day NaN");
        assert_eq!(day_word(None, Some(1.0)), "");
        assert_eq!(spoken_weekday(2, Some(1.0)), "Day 2");
        assert_eq!(spoken_weekday(0, Some(1.0)), "");
        assert_eq!(spoken_weekday(9, None), "");
    }
}
