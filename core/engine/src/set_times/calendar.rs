//! Dates, weekdays and clock times, each read once from its text.

use crate::setup::days_from_civil;

/// A day of the week, Monday first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(super) enum Weekday {
    Monday,
    Tuesday,
    Wednesday,
    Thursday,
    Friday,
    Saturday,
    Sunday,
}

impl Weekday {
    pub(super) const ALL: [Self; 7] = [
        Self::Monday,
        Self::Tuesday,
        Self::Wednesday,
        Self::Thursday,
        Self::Friday,
        Self::Saturday,
        Self::Sunday,
    ];

    pub(super) fn name(self) -> &'static str {
        match self {
            Self::Monday => "Monday",
            Self::Tuesday => "Tuesday",
            Self::Wednesday => "Wednesday",
            Self::Thursday => "Thursday",
            Self::Friday => "Friday",
            Self::Saturday => "Saturday",
            Self::Sunday => "Sunday",
        }
    }

    pub(super) fn named(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|day| day.name() == name)
    }
}

/// Days of the week ticked, in the order of the week whatever order they came in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Days(Vec<Weekday>);

impl Days {
    pub(super) fn of(ticked: &[Weekday]) -> Self {
        Self(
            Weekday::ALL
                .into_iter()
                .filter(|day| ticked.contains(day))
                .collect(),
        )
    }

    pub(super) fn has(&self, day: Weekday) -> bool {
        self.0.contains(&day)
    }

    pub(super) fn iter(&self) -> impl Iterator<Item = Weekday> + '_ {
        self.0.iter().copied()
    }
}

/// A calendar date, as days from 1970-01-01.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(super) struct Date(i64);

impl Date {
    /// A real date written "2026-07-06"; none for anything else.
    pub(super) fn read(text: &str) -> Option<Self> {
        let number = |at: std::ops::Range<usize>| -> Option<i64> { text.get(at)?.parse().ok() };
        let (year, month, day) = (number(0..4)?, number(5..7)?, number(8..10)?);
        let date = Self(days_from_civil(year, month, day));
        // Written back it is the same text only when every part was a real one.
        (date.text() == text).then_some(date)
    }

    /// The date as "2026-07-06" (the inverse of `days_from_civil`).
    pub(super) fn text(self) -> String {
        let z = self.0 + 719_468;
        let era = z.div_euclid(146_097);
        let doe = z.rem_euclid(146_097);
        let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        let mp = (5 * doy + 2) / 153;
        let day = doy - (153 * mp + 2) / 5 + 1;
        let month = if mp < 10 { mp + 3 } else { mp - 9 };
        let year = yoe + era * 400 + i64::from(month <= 2);
        format!("{year:04}-{month:02}-{day:02}")
    }

    /// Its place among all dates.
    pub(super) fn number(self) -> i64 {
        self.0
    }

    pub(super) fn weekday(self) -> Weekday {
        // 1970-01-01 was a Thursday. `rem_euclid(7)` picks one of the seven.
        match (self.0 + 3).rem_euclid(7) {
            0 => Weekday::Monday,
            1 => Weekday::Tuesday,
            2 => Weekday::Wednesday,
            3 => Weekday::Thursday,
            4 => Weekday::Friday,
            5 => Weekday::Saturday,
            _ => Weekday::Sunday,
        }
    }

    /// Every date from this one to the last, both included.
    pub(super) fn to(self, last: Self) -> impl Iterator<Item = Self> {
        (self.0..=last.0).map(Self)
    }
}

/// A time of day, in minutes after midnight.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub(super) struct Clock(u16);

impl Clock {
    /// A time written "09:45"; none for anything else.
    pub(super) fn read(text: &str) -> Option<Self> {
        let (hours, minutes) = text.split_once(':')?;
        let (hours, minutes): (u16, u16) = (hours.parse().ok()?, minutes.parse().ok()?);
        let time = Self(hours.checked_mul(60)?.checked_add(minutes)?);
        (hours < 24 && minutes < 60 && time.text() == text).then_some(time)
    }

    pub(super) fn minutes(self) -> i64 {
        i64::from(self.0)
    }

    pub(super) fn text(self) -> String {
        format!("{:02}:{:02}", self.0 / 60, self.0 % 60)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// WEEK-1.1: a date's weekday, across a leap day, a year's end and before 1970.
    #[test]
    fn week_1_1_dates_keep_their_weekday() {
        for (text, day) in [
            ("2026-07-06", Weekday::Monday),
            ("2026-07-05", Weekday::Sunday),
            ("2028-02-29", Weekday::Tuesday),
            ("1969-12-31", Weekday::Wednesday),
        ] {
            assert_eq!(Date::read(text).map(Date::weekday), Some(day), "{text}");
        }
        let turn: Vec<String> = Date::read("2027-12-30")
            .unwrap()
            .to(Date::read("2028-01-02").unwrap())
            .map(Date::text)
            .collect();
        assert_eq!(
            turn,
            ["2027-12-30", "2027-12-31", "2028-01-01", "2028-01-02"]
        );
    }

    #[test]
    fn only_real_dates_and_times_are_read() {
        for text in [
            "2026-02-29",
            "2026-13-01",
            "2026-7-6",
            "2026-07-06T",
            "",
            "+026-07-06",
        ] {
            assert_eq!(Date::read(text), None, "{text}");
        }
        assert_eq!(
            Clock::read("09:45").map(Clock::text).as_deref(),
            Some("09:45")
        );
        for text in ["9:45", "24:00", "09:60", "0945", "", "99999:00"] {
            assert_eq!(Clock::read(text), None, "{text}");
        }
    }
}
