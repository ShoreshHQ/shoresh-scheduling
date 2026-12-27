//! Protocol step 1, read and check setup (`setup.js`; GEN-1.1 to GEN-1.10): the camp's records
//! read into plain shapes once, in one place, every list in a fixed order (sort order, then id by
//! code unit), so the order records arrive in can never change the week.
//!
//! Records are in the rulebook's neutral shape (`rulebook/README.md`, "A week case"): a field is
//! named as the setup screen names it, first letter small, never a platform's field name.

use std::cmp::Ordering;

use serde_json::Value;

use crate::grid::{Held, read_row};
use crate::js::{
    JsMap, compare_text, compare_values, js_space, num, number, or_empty, or_null, push_once,
    slice_end, text, to_number, truthy, whole_number,
};
use crate::order::sort_by;

/// Weekday names from Monday (1) to Sunday (7), as the setup screens store them.
pub(crate) const WEEKDAYS: [&str; 7] = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
];

/// A weekday's number from its name: 1 Monday ... 7 Sunday.
pub fn weekday_number(name: Option<&Value>) -> Option<u32> {
    let name = name.and_then(Value::as_str)?;
    let at = WEEKDAYS.iter().position(|day| *day == name)?;
    u32::try_from(at + 1).ok()
}

/// The records of a list (`records || []`).
pub fn list(records: Option<&Value>) -> &[Value] {
    records.and_then(Value::as_array).map_or(&[], Vec::as_slice)
}

/// A child list kept inside a record (`c/schema` childRows): a list, or `{ records: [...] }`.
pub fn child_rows<'a>(record: &'a Value, name: &str) -> &'a [Value] {
    match record.get(name) {
        Some(Value::Array(rows)) => rows,
        Some(other) => list(other.get("records")),
        None => &[],
    }
}

fn sort_value(record: &Value, field: Option<&str>) -> f64 {
    field
        .and_then(|f| number(record.get(f)))
        .unwrap_or(f64::INFINITY)
}

/// GEN-1.1: records with an id, in their sort order, then by id compared by code unit; records
/// with no sort order go last (`setup.js` inOrder).
pub fn in_order<'a>(records: Option<&'a Value>, sort_field: Option<&str>) -> Vec<&'a Value> {
    let mut out: Vec<&Value> = list(records)
        .iter()
        .filter(|r| r.is_object() && truthy(r.get("id")))
        .collect();
    sort_by(&mut out, |a, b| {
        let (x, y) = if sort_field.is_some() {
            (sort_value(a, sort_field), sort_value(b, sort_field))
        } else {
            (0.0, 0.0)
        };
        if x != y {
            return if x < y {
                Ordering::Less
            } else {
                Ordering::Greater
            };
        }
        compare_values(a.get("id"), b.get("id"))
    });
    out
}

fn is_digits(s: &str, n: std::ops::RangeInclusive<usize>) -> bool {
    n.contains(&s.len()) && s.bytes().all(|c| c.is_ascii_digit())
}

/// "09:30" is 570 minutes; anything else is nothing (`setup.js` minutes).
pub fn minutes(time: Option<&Value>) -> Option<f64> {
    let t = if truthy(time) {
        text(time)
    } else {
        String::new()
    };
    let (h, rest) = t.split_once(':')?;
    let m = rest.get(..2)?;
    if !is_digits(h, 1..=2) || !is_digits(m, 2..=2) {
        return None;
    }
    Some(h.parse::<f64>().ok()? * 60.0 + m.parse::<f64>().ok()?)
}

/// Days from 1970-01-01 to a date of the proleptic Gregorian calendar.
pub(crate) fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// The year, month and day that many days after 1970-01-01: the inverse of `days_from_civil`.
pub(crate) fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(month <= 2), month, day)
}

/// 1 for Monday ... 7 for Sunday, from "YYYY-MM-DD", the same in every time zone (`setup.js`
/// weekdayOf, which reads it as `Date.UTC` does: a month or day past its end runs on, and a year
/// 0 to 99 is 1900 to 1999).
pub fn weekday_of(date: Option<&Value>) -> Option<u32> {
    let t = if truthy(date) {
        text(date)
    } else {
        String::new()
    };
    let (y, m, d) = (t.get(0..4)?, t.get(5..7)?, t.get(8..10)?);
    if !is_digits(y, 4..=4)
        || t.get(4..5)? != "-"
        || !is_digits(m, 2..=2)
        || t.get(7..8)? != "-"
        || !is_digits(d, 2..=2)
    {
        return None;
    }
    let mut year: i64 = y.parse().ok()?;
    if (0..=99).contains(&year) {
        year += 1900;
    }
    let month0: i64 = m.parse::<i64>().ok()? - 1;
    let day: i64 = d.parse().ok()?;
    let year = year + month0.div_euclid(12);
    let month = month0.rem_euclid(12) + 1;
    let days = days_from_civil(year, month, 1) + day - 1;
    // 1970-01-01 was a Thursday (4).
    let wd = u32::try_from((days + 4).rem_euclid(7)).ok()?;
    Some(if wd == 0 { 7 } else { wd })
}

/// GEN-3.12: the days ("YYYY-MM-DD") an early-week goal "by" a weekday counts: the first N days
/// of this week's run, N being the named day's place counted from the camp's normal first day of
/// the week (Monday when not given). In date order.
///
/// The arithmetic is JavaScript's (`setup.js` earlyDates): `firstDay || 1` read as a number,
/// `%` keeping the dividend's sign, and the count cut as `slice` cuts it, so a first day the
/// setup screen can't give (9, "3", 1.5, text) gives today's answer, never a panic.
pub fn early_dates(dates: &[String], by_day: u32, first_day: &Value) -> Vec<String> {
    let mut days: Vec<String> = dates
        .iter()
        .filter(|d| weekday_of(Some(&Value::from(d.as_str()))).is_some())
        .cloned()
        .collect();
    sort_by(&mut days, |a, b| compare_text(a, b));
    if days.is_empty() || by_day == 0 {
        return Vec::new();
    }
    let first = if truthy(Some(first_day)) {
        to_number(first_day)
    } else {
        1.0
    };
    let end = (f64::from(by_day) - first + 7.0) % 7.0 + 1.0;
    let take = slice_end(end, days.len());
    days.into_iter().take(take).collect()
}

/// One box of When it runs (GEN-3.14): a time block id and a weekday.
pub fn off_key(block_id: &str, weekday: u32) -> String {
    format!("{block_id}|{weekday}")
}

/// An activity as the engine reads it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Activity {
    /// Its id.
    pub id: Value,
    /// Its name (`""` when blank).
    pub name: Value,
    /// Its place's id, or null.
    pub location_id: Value,
    /// GEN-1.8: its length in blocks, at least 1.
    pub span: f64,
    /// GEN-1.8: its weekly minimum this week, at least 0 (WEEK-4.2: a short week's).
    pub min: f64,
    /// Its weekly minimum as set up.
    pub full_min: f64,
    /// GEN-1.7: its weekly maximum; none for "No weekly max".
    pub max: Option<f64>,
    /// GEN-1.5, GEN-1.7: groups at once, at least 1; none for "No group limit".
    pub at_once: Option<f64>,
    /// GEN-1.5: groups at once was left blank, so it counts as 1.
    pub at_once_blank: bool,
    /// Same division only.
    pub same_division: bool,
    /// Its sort order, when it has one.
    pub sort_order: Value,
    /// "high" or "low".
    pub priority: &'static str,
    /// GEN-1.10: an early-week goal: a count and a weekday.
    pub early: Option<(f64, u32)>,
    /// GEN-3.14: the boxes When it runs leaves out ([`off_key`]), in the order read.
    pub off: Vec<String>,
    /// Who leads it: (staff member's id, name).
    pub leaders: Vec<(Value, Value)>,
    /// Its area of camp, as a build works with it (sameness, ADR 0031 piece C).
    pub area: Option<String>,
}

/// The activities read, and how many there are before closures.
#[derive(Debug, Clone)]
pub struct Catalog {
    /// Every activity, closed or not.
    pub total: usize,
    /// GEN-1.2: those running this week.
    pub running: Vec<Activity>,
    /// The activities and places closed this week (ELECT-4.13), for what an elective takes up.
    pub closed_ids: Vec<Value>,
}

fn off_times(record: &Value) -> Vec<String> {
    let mut off: Vec<Value> = Vec::new();
    for row in child_rows(record, "offTimes") {
        let weekday = weekday_number(row.get("day"));
        if let (true, Some(w)) = (truthy(row.get("timeBlock")), weekday) {
            push_once(
                &mut off,
                Value::from(off_key(&text(row.get("timeBlock")), w)),
            );
        }
    }
    off.iter().map(|v| text(Some(v))).collect()
}

fn leaders_of(record: &Value) -> Vec<(Value, Value)> {
    child_rows(record, "leaders")
        .iter()
        .filter_map(|row| {
            let staff = row.get("staffMember")?;
            // A staff member held whole ({ id, name }) or by its id alone.
            let (id, name) = if staff.is_object() {
                (staff.get("id"), or_empty(staff.get("name")))
            } else {
                (Some(staff), Value::from(""))
            };
            truthy(id).then(|| (id.cloned().unwrap_or_default(), name))
        })
        .collect()
}

/// GEN-1.2, 1.5, 1.7, 1.8, 1.10: the activities, and those that run this week (none closed this
/// week, nor at a place closed this week).
pub fn read_activities(
    records: Option<&Value>,
    week_exceptions: Option<&Value>,
    week_id: &Value,
) -> Catalog {
    let mut closed_activities = Vec::new();
    let mut closed_locations = Vec::new();
    for row in in_order(week_exceptions, None) {
        // A row with no week is for no week (`undefined !== weekId`).
        if row.get("week") != Some(week_id) {
            continue;
        }
        if truthy(row.get("activity")) {
            push_once(
                &mut closed_activities,
                row.get("activity").cloned().unwrap_or_default(),
            );
        }
        if truthy(row.get("location")) {
            push_once(
                &mut closed_locations,
                row.get("location").cloned().unwrap_or_default(),
            );
        }
    }
    let all: Vec<Activity> = in_order(records, Some("sortOrder"))
        .into_iter()
        .map(|r| {
            let count = whole_number(r.get("earlyWeekCount"));
            let by_day = weekday_number(r.get("earlyWeekByDay"));
            let no_group_limit = truthy(r.get("noGroupLimit"));
            let min = whole_number(r.get("timesPerWeekMin"))
                .unwrap_or(0.0)
                .max(0.0);
            Activity {
                id: r.get("id").cloned().unwrap_or_default(),
                name: or_empty(r.get("name")),
                location_id: or_null(r.get("location")),
                span: whole_number(r.get("length")).unwrap_or(1.0).max(1.0),
                min,
                full_min: min,
                max: if truthy(r.get("noWeeklyMax")) {
                    None
                } else {
                    whole_number(r.get("timesPerWeekMax"))
                },
                at_once: if no_group_limit {
                    None
                } else {
                    Some(whole_number(r.get("groupsAtOnce")).unwrap_or(1.0).max(1.0))
                },
                at_once_blank: !no_group_limit && whole_number(r.get("groupsAtOnce")).is_none(),
                same_division: truthy(r.get("sameDivisionOnly")),
                sort_order: number(r.get("sortOrder")).map_or(Value::Null, num),
                priority: if r.get("priority").and_then(Value::as_str) == Some("High") {
                    "high"
                } else {
                    "low"
                },
                early: match (count, by_day) {
                    (Some(c), Some(d)) if c > 0.0 => Some((c, d)),
                    _ => None,
                },
                off: off_times(r),
                leaders: leaders_of(r),
                area: None,
            }
        })
        .collect();
    let total = all.len();
    let running = all
        .into_iter()
        .filter(|a| {
            !closed_activities.contains(&a.id)
                && !(truthy(Some(&a.location_id)) && closed_locations.contains(&a.location_id))
        })
        .collect();
    let mut closed_ids = closed_activities;
    closed_ids.extend(closed_locations);
    Catalog {
        total,
        running,
        closed_ids,
    }
}

/// A group as the engine reads it.
#[derive(Debug, Clone, PartialEq)]
pub struct Group {
    /// Its id.
    pub id: Value,
    /// Its name.
    pub name: Value,
    /// Its division's id, or null.
    pub division: Value,
    /// Its availability (all day, morning only, afternoon only), or null.
    pub availability: Value,
}

/// The groups, by id, in their sort order.
pub fn read_groups(records: Option<&Value>) -> JsMap<Group> {
    let mut groups = JsMap::new();
    for r in in_order(records, Some("sortOrder")) {
        let id = r.get("id").cloned().unwrap_or_default();
        groups.set(
            id.clone(),
            Group {
                id,
                name: or_empty(r.get("name")),
                division: or_null(r.get("division")),
                availability: or_null(r.get("availability")),
            },
        );
    }
    groups
}

/// GEN-1.9: who each activity is set up for, by activity id: none of its rows means every
/// group; a row names a group or a whole division. Group ids in the groups' order.
pub fn read_eligibility(
    activities: &[Activity],
    rows: Option<&Value>,
    groups: &JsMap<Group>,
) -> JsMap<Vec<Value>> {
    let mut by_activity: JsMap<Vec<&Value>> = JsMap::new();
    for row in in_order(rows, None) {
        let key = row.get("activity").cloned().unwrap_or_default();
        match by_activity.get_mut(&key) {
            Some(list) => list.push(row),
            None => by_activity.set(key, vec![row]),
        }
    }
    let mut eligibility = JsMap::new();
    for act in activities {
        let own = by_activity.get(&act.id);
        let set: Vec<Value> = groups
            .values()
            .filter(|g| {
                own.is_none_or(|rows| {
                    rows.iter().any(|row| {
                        row.get("group") == Some(&g.id)
                            || (truthy(row.get("division"))
                                && row.get("division") == Some(&g.division))
                    })
                })
            })
            .map(|g| g.id.clone())
            .collect();
        eligibility.set(act.id.clone(), set);
    }
    eligibility
}

/// Part of day by time block id.
pub fn read_parts_of_day(records: Option<&Value>) -> JsMap<Value> {
    let mut parts = JsMap::new();
    for r in in_order(records, Some("sortOrder")) {
        parts.set(
            r.get("id").cloned().unwrap_or_default(),
            or_null(r.get("partOfDay")),
        );
    }
    parts
}

/// A place's area of camp as compared (ADR 0031 piece C): capitals and spacing aside; none when
/// blank.
pub fn area_key(area: Option<&Value>) -> Option<String> {
    let t = if truthy(area) {
        text(area)
    } else {
        String::new()
    };
    let words: Vec<&str> = t.split(js_space).filter(|w| !w.is_empty()).collect();
    let key = words.join(" ").to_lowercase();
    (!key.is_empty()).then_some(key)
}

/// The places as the engine reads them.
#[derive(Debug, Clone, Default)]
pub struct Places {
    /// GEN-1.6: how many groups fit in each at once (at least 1).
    pub fit: JsMap<f64>,
    /// Each one's name.
    pub names: JsMap<Value>,
    /// GEN-1.6: those whose groups that fit is blank, in order.
    pub blank: Vec<Value>,
    /// Each one's area of camp, when it has one.
    pub areas: JsMap<String>,
}

/// The places, in their sort order.
pub fn read_locations(records: Option<&Value>) -> Places {
    let mut p = Places::default();
    for r in in_order(records, Some("sortOrder")) {
        let id = r.get("id").cloned().unwrap_or_default();
        let fit = whole_number(r.get("groupsThatFit"));
        p.fit.set(id.clone(), fit.unwrap_or(1.0).max(1.0));
        p.names.set(id.clone(), or_empty(r.get("name")));
        if fit.is_none() {
            p.blank.push(id.clone());
        }
        if let Some(area) = area_key(r.get("area")) {
            p.areas.set(id, area);
        }
    }
    p
}

/// Where each fixed and recurring activity takes place, by id.
pub fn read_set_time_locations(fixed: Option<&Value>, recurring: Option<&Value>) -> JsMap<Value> {
    let mut where_ = JsMap::new();
    for r in in_order(fixed, None)
        .into_iter()
        .chain(in_order(recurring, None))
    {
        where_.set(
            r.get("id").cloned().unwrap_or_default(),
            or_null(r.get("location")),
        );
    }
    where_
}

/// A time block of a day.
#[derive(Debug, Clone, PartialEq)]
pub struct Block {
    /// Its id (missing when the day's frame has none).
    pub id: Option<Value>,
    /// Its name.
    pub name: Option<Value>,
    /// Its start, in minutes from midnight.
    pub start: Option<f64>,
    /// Its end, in minutes from midnight.
    pub end: Option<f64>,
    /// Its part of day, or null.
    pub part_of_day: Value,
}

impl Block {
    /// Its id, as a key (null when missing).
    pub fn key(&self) -> Value {
        self.id.clone().unwrap_or_default()
    }
}

/// A day of the week to build.
#[derive(Debug, Clone, PartialEq)]
pub struct Day {
    /// Its place in date order, from 0.
    pub index: usize,
    /// "YYYY-MM-DD".
    pub date: Value,
    /// 1 Monday ... 7 Sunday.
    pub weekday: Option<u32>,
    /// Its time blocks, in the grid's order.
    pub blocks: Vec<Block>,
    /// Each group's cells, a cell per time block.
    pub cells: JsMap<Vec<Option<Held>>>,
    /// The day as it was sent (`frame`): what a written week keeps of it (`engine.js` writeDays).
    pub frame: Value,
}

/// The week's days in date order, each with its own frame (`setup.js` readDays).
pub fn read_days(days: &[&Value], parts: &JsMap<Value>) -> Vec<Day> {
    let mut sorted: Vec<&Value> = days
        .iter()
        .copied()
        .filter(|d| d.is_object() && truthy(d.get("dateValue")))
        .collect();
    sort_by(&mut sorted, |a, b| {
        compare_values(a.get("dateValue"), b.get("dateValue"))
    });
    sorted
        .into_iter()
        .enumerate()
        .map(|(index, day)| {
            let blocks: Vec<Block> = list(day.get("blocks"))
                .iter()
                .map(|b| {
                    let id = b.get("id").cloned();
                    Block {
                        part_of_day: parts
                            .get(id.as_ref().unwrap_or(&Value::Null))
                            .cloned()
                            .filter(|_| id.is_some())
                            .unwrap_or(Value::Null),
                        id,
                        name: b.get("name").cloned(),
                        start: minutes(b.get("startTime")),
                        end: minutes(b.get("endTime")),
                    }
                })
                .collect();
            let rows = list(day.get("rows"));
            let mut cells = JsMap::new();
            for (g, group) in list(day.get("groups")).iter().enumerate() {
                let mut row = read_row(rows.get(g), day.get("items"));
                row.resize(blocks.len(), None);
                cells.set(group.get("id").cloned().unwrap_or_default(), row);
            }
            Day {
                index,
                date: day.get("dateValue").cloned().unwrap_or_default(),
                weekday: weekday_of(day.get("dateValue")),
                blocks,
                cells,
                frame: (*day).clone(),
            }
        })
        .collect()
}

/// WEEK-4.2: each activity's weekly minimum for this week. A week with fewer days than the
/// camp's normal week keeps every minimum unless the camp chose to shrink them; shrunk, it is
/// round(min x days / normal days), never below 1 when it was 1 or more, never above it.
pub fn short_week_minimums(
    acts: Vec<Activity>,
    short_week: Option<&Value>,
    week_days: usize,
) -> Vec<Activity> {
    let normal = short_week
        .and_then(|s| s.get("campDays"))
        .filter(|v| truthy(Some(v)))
        .and_then(Value::as_f64)
        .unwrap_or(0.0);
    #[allow(clippy::cast_precision_loss)]
    let days = week_days as f64;
    let shrink = truthy(short_week.and_then(|s| s.get("shrink"))) && days > 0.0 && days < normal;
    acts.into_iter()
        .map(|mut a| {
            a.full_min = a.min;
            if shrink && a.min >= 1.0 {
                // JavaScript's Math.round: halves up.
                let rounded = (a.min * days / normal + 0.5).floor();
                a.min = a.min.min(rounded.max(1.0));
            }
            a
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn minutes_as_javascript_reads_them() {
        assert_eq!(minutes(Some(&json!("09:30"))), Some(570.0));
        assert_eq!(minutes(Some(&json!("9:05:00"))), Some(545.0));
        assert_eq!(minutes(Some(&json!("930"))), None);
        assert_eq!(minutes(None), None);
    }

    #[test]
    fn weekdays_as_date_utc_reads_them() {
        assert_eq!(weekday_of(Some(&json!("2026-07-06"))), Some(1));
        assert_eq!(weekday_of(Some(&json!("2026-07-12"))), Some(7));
        // A month past its end runs on, as Date.UTC does: 2026-13-01 is 2027-01-01, a Friday.
        assert_eq!(weekday_of(Some(&json!("2026-13-01"))), Some(5));
        assert_eq!(weekday_of(Some(&json!("July 6"))), None);
    }

    /// Every day from 1900 to 2100 counted up by hand, leap days included, is the day number
    /// `days_from_civil` gives, and `civil_from_days` gives the date back.
    #[test]
    fn the_calendar_counts_both_ways_over_1900_to_2100() {
        let leap = |y: i64| (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
        let (mut y, mut m, mut d, mut days) = (1900, 1, 1, -25_567);
        while y <= 2100 {
            assert_eq!(days_from_civil(y, m, d), days, "{y}-{m}-{d}");
            assert_eq!(civil_from_days(days), (y, m, d), "day {days}");
            let length = match m {
                2 if leap(y) => 29,
                2 => 28,
                4 | 6 | 9 | 11 => 30,
                _ => 31,
            };
            days += 1;
            d += 1;
            if d > length {
                (m, d) = (m + 1, 1);
            }
            if m > 12 {
                (y, m) = (y + 1, 1);
            }
        }
    }

    /// Dates written out by hand: the day numbers are counted from 1970-01-01.
    #[test]
    fn known_days_and_weekday_names() {
        assert_eq!(days_from_civil(1970, 1, 1), 0);
        assert_eq!(days_from_civil(2000, 2, 29), 11_016);
        assert_eq!(days_from_civil(2026, 7, 6), 20_640);
        assert_eq!(civil_from_days(-1), (1969, 12, 31));
        assert_eq!(civil_from_days(11_017), (2000, 3, 1));
        // A month or day past its end runs on, as the callers pass them.
        assert_eq!(days_from_civil(2026, 13, 1), days_from_civil(2027, 1, 1));
        assert_eq!(days_from_civil(2026, 2, 30), days_from_civil(2026, 3, 2));
        assert_eq!(weekday_number(Some(&json!("Monday"))), Some(1));
        assert_eq!(weekday_number(Some(&json!("Sunday"))), Some(7));
        assert_eq!(weekday_number(Some(&json!("monday"))), None);
        assert_eq!(weekday_number(Some(&json!(1))), None);
        assert_eq!(weekday_number(None), None);
    }

    /// GEN-3.12: by Tuesday is the first 2 days of a Monday camp's week, 3 of a Sunday camp's.
    #[test]
    fn gen_3_12_early_days_count_the_first_days_of_the_run() {
        let week: Vec<String> = ["2026-07-08", "2026-07-09", "2026-07-10"]
            .iter()
            .map(|s| (*s).to_string())
            .collect();
        assert_eq!(
            early_dates(&week, 2, &json!(1)),
            ["2026-07-08", "2026-07-09"]
        );
        assert_eq!(early_dates(&week, 2, &json!(7)).len(), 3);
    }

    /// GEN-1.1: sort order, then id by code unit; no sort order last.
    #[test]
    fn gen_1_1_records_in_sort_order_then_id() {
        let records = json!([
            { "id": "b", "sortOrder": 1 },
            { "id": "z" },
            { "id": "a", "sortOrder": 1 },
            { "id": "Z", "sortOrder": 0 },
            { "name": "no id" }
        ]);
        let ids: Vec<String> = in_order(Some(&records), Some("sortOrder"))
            .iter()
            .map(|r| text(r.get("id")))
            .collect();
        assert_eq!(ids, ["Z", "a", "b", "z"]);
    }

    /// GEN-1.5, GEN-1.8: blank groups at once is 1 and said; length at least 1, minimum at least 0.
    #[test]
    fn gen_1_5_and_1_8_blank_and_out_of_range_settings() {
        let records = json!([{ "id": "a", "length": 0, "timesPerWeekMin": -2 }]);
        let c = read_activities(Some(&records), None, &Value::Null);
        let a = &c.running[0];
        assert_eq!(
            (a.span, a.min, a.at_once, a.at_once_blank),
            (1.0, 0.0, Some(1.0), true)
        );
    }

    /// GEN-1.10: a count with no weekday is no goal.
    #[test]
    fn gen_1_10_a_goal_needs_a_count_and_a_weekday() {
        let records = json!([
            { "id": "a", "earlyWeekCount": 1 },
            { "id": "b", "earlyWeekCount": 1, "earlyWeekByDay": "Sunday" }
        ]);
        let c = read_activities(Some(&records), None, &Value::Null);
        assert_eq!(c.running[0].early, None);
        assert_eq!(c.running[1].early, Some((1.0, 7)));
    }

    #[test]
    fn areas_compare_without_capitals_or_spacing() {
        assert_eq!(
            area_key(Some(&json!(" Lake  Front "))),
            Some("lake front".into())
        );
        assert_eq!(area_key(Some(&json!("  "))), None);
    }
}
