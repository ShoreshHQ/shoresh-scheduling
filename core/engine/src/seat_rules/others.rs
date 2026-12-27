//! The door's `othersAt` (`ElectivePlaceOthers.addAt`, ELECT-5.13): other programs' groups at the
//! places the run's bunks use during an elective set's time block.

use std::collections::HashMap;

use serde_json::{Value, json};

use crate::failure::Failure;
use crate::js::compare_text;

use super::fields::{list, missing, opt_int, opt_str, or_null, rows};
use crate::order::sort_by;

/// Minutes after midnight of "09:00" (`ElectivePlaceOthers.minutesOf`): one or two digits, a
/// colon, two digits, then anything but a line's end; None when it isn't a time.
fn minutes_of(clock: Option<&str>) -> Option<i64> {
    let (hours, rest) = clock?.split_once(':')?;
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit());
    let minutes = rest.get(..2)?;
    let after = rest.get(2..)?;
    let line_end = |c: char| matches!(c, '\n' | '\r' | '\u{85}' | '\u{2028}' | '\u{2029}');
    if hours.len() > 2 || !digits(hours) || !digits(minutes) || after.chars().any(line_end) {
        return None;
    }
    Some(hours.parse::<i64>().ok()? * 60 + minutes.parse::<i64>().ok()?)
}

/// From and to, in minutes, when both are times and it ends after it starts.
type Span = (i64, i64);

/// A place's spans inside the block (from, to, groups) and the names there.
type Use<'a> = (Vec<(i64, i64, i64)>, Vec<&'a str>);

/// Another program's entry: its place, groups, names, and times (None when either isn't one).
struct Entry<'a> {
    place: Option<&'a str>,
    groups: i64,
    names: Vec<&'a str>,
    times: Option<Span>,
}

struct Ask<'a> {
    /// The set's block, None when it has no times.
    block: Option<Span>,
    /// Each place the run's bunks use and its groups, a later row of a place replacing an
    /// earlier one, in the order first given.
    here: Vec<(Option<&'a str>, i64)>,
    entries: Vec<Entry<'a>>,
}

fn read(request: &Value) -> Result<Ask<'_>, Failure> {
    let block = request.get("block").ok_or_else(|| missing("block"))?;
    let start = minutes_of(opt_str(block.get("start"), "block")?);
    let finish = minutes_of(opt_str(block.get("end"), "block")?);
    let block = match (start, finish) {
        (Some(s), Some(f)) if f > s => Some((s, f)),
        _ => None,
    };
    let mut here: Vec<(Option<&str>, i64)> = Vec::new();
    let mut at: HashMap<Option<&str>, usize> = HashMap::new();
    for h in list(request, "here")? {
        let place = opt_str(h.get("place"), "here")?;
        let groups = opt_int(h.get("groups"), "here")?.ok_or_else(|| missing("here"))?;
        match at.get(&place).and_then(|&i| here.get_mut(i)) {
            Some(row) => row.1 = groups,
            None => {
                at.insert(place, here.len());
                here.push((place, groups));
            }
        }
    }
    let mut entries = Vec::new();
    for e in list(request, "entries")? {
        let place = opt_str(e.get("place"), "entries")?;
        let groups = opt_int(e.get("groups"), "entries")?.unwrap_or(0);
        let names = rows(e.get("names"), "entries")?
            .iter()
            .map(|n| Ok(or_null(opt_str(Some(n), "entries")?)))
            .collect::<Result<_, Failure>>()?;
        let begins = minutes_of(opt_str(e.get("start"), "entries")?);
        let ends = minutes_of(opt_str(e.get("end"), "entries")?);
        entries.push(Entry {
            place,
            groups,
            names,
            times: begins.zip(ends),
        });
    }
    Ok(Ask {
        block,
        here,
        entries,
    })
}

/// The most groups there at any one moment: some span's start is always such a moment.
fn most_at_once(spans: &[(i64, i64, i64)]) -> i64 {
    spans
        .iter()
        .map(|at| {
            spans
                .iter()
                .filter(|s| s.0 <= at.0 && at.0 < s.1)
                .map(|s| s.2)
                .sum::<i64>()
        })
        .fold(0, i64::max)
}

/// Each place gains the most other groups there at any one moment of the block, with what they
/// do there by name; nothing when the block has no times. Answers `{ places: [{ place, groups,
/// inUseBy }] }` by place.
pub fn others_at(request: &Value) -> Result<Value, Failure> {
    let Ask {
        block,
        mut here,
        entries,
    } = read(request)?;
    let mut at: HashMap<&str, Use> = HashMap::new();
    for (place, _) in &here {
        if let Some(place) = place {
            at.insert(place, (Vec::new(), Vec::new()));
        }
    }
    if let Some((b0, b1)) = block {
        for e in &entries {
            let Some((begins, ends)) = e.times else {
                continue;
            };
            // A place of no id isn't one the run's bunks use (Apex's map holds no null key).
            let Some((spans, names)) = e.place.and_then(|p| at.get_mut(p)) else {
                continue;
            };
            if !(begins < b1 && b0 < ends) {
                continue;
            }
            spans.push((begins.max(b0), ends.min(b1), e.groups));
            for n in &e.names {
                if !names.contains(n) {
                    names.push(n);
                }
            }
        }
    }
    sort_by(&mut here, |a, b| compare_text(or_null(a.0), or_null(b.0)));
    let places: Vec<Value> = here
        .iter()
        .map(|(place, groups)| {
            let (most, mut names) = place
                .and_then(|p| at.get(p))
                .map_or((0, Vec::new()), |(spans, names)| {
                    (most_at_once(spans), names.clone())
                });
            sort_by(&mut names, |a, b| compare_text(a, b));
            json!({ "place": place, "groups": groups + most, "inUseBy": names })
        })
        .collect();
    Ok(json!({ "places": places }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn times_as_apex_reads_them() {
        assert_eq!(minutes_of(Some("09:00")), Some(540));
        assert_eq!(minutes_of(Some("9:30 AM")), Some(570));
        assert_eq!(minutes_of(Some("123:00")), None);
        assert_eq!(minutes_of(Some("9:3")), None);
        assert_eq!(minutes_of(Some("9:30\n")), None);
        assert_eq!(minutes_of(None), None);
    }
}
