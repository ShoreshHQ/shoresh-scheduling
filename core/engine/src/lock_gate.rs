//! The one lock gate (LOCK-4.13, Apex `LockGate.firstKept`): what a person locked keeps what it
//! holds through every save of a generated week. A pure rule on one group's row of a day: the
//! part reads the row and its locks, asks, and refuses (in the screen's words) or saves.

use serde_json::{Value, json};

use crate::failure::{Failure, Problem};

/// A cell carrying on the item before it (`SlotIds.isCarryOn`).
fn carries_on(slot: &str) -> bool {
    slot.starts_with('^')
}

/// The first locked cell (its time block's position) a change from `was` to `now` would alter,
/// or None: locked before the change and holding anything else after it, or the last block of a
/// locked placement the change would make longer or shorter (the block after it carrying on into
/// it, or no longer). `locked` is the row's locks before the change, `"1"` locked, empty when
/// nothing in the day is locked.
pub fn first_kept(was: &[String], now: &[String], locked: &[String]) -> Option<usize> {
    let is_locked = |b: usize| locked.get(b).is_some_and(|l| l == "1");
    for (b, (after, before)) in now.iter().zip(was).enumerate() {
        if after == before {
            continue;
        }
        if is_locked(b) {
            return Some(b);
        }
        if (carries_on(after) || carries_on(before)) && b > 0 && is_locked(b - 1) {
            return Some(b - 1);
        }
    }
    None
}

fn missing(field: &'static str) -> Failure {
    Failure::Refused {
        problem: Problem {
            field: Some(field),
            ..Problem::of("requestMissing")
        },
    }
}

/// The request's list `name`, each cell text.
fn row(request: &Value, name: &'static str) -> Result<Vec<String>, Failure> {
    request
        .get(name)
        .and_then(Value::as_array)
        .ok_or_else(|| missing(name))?
        .iter()
        .map(|c| c.as_str().map(str::to_string).ok_or_else(|| missing(name)))
        .collect()
}

/// The door's `lockGate`: `{ was, now, locked }` answers `{ kept }`, the first locked block the
/// change would alter (from 0), or null. `was` and the locks (when any) cover every block of
/// `now`, or the request is refused: Apex would fail reading past them.
pub fn ask(request: &Value) -> Result<Value, Failure> {
    let (was, now, locked) = (
        row(request, "was")?,
        row(request, "now")?,
        row(request, "locked")?,
    );
    if was.len() < now.len() {
        return Err(missing("was"));
    }
    if !locked.is_empty() && locked.len() < now.len() {
        return Err(missing("locked"));
    }
    Ok(json!({ "kept": first_kept(&was, &now, &locked) }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn r(cells: &[&str]) -> Vec<String> {
        cells.iter().map(|c| (*c).to_string()).collect()
    }

    #[test]
    fn lock_4_13_a_locked_placement_made_longer_is_kept() {
        let was = r(&["", "A:a1", ""]);
        let now = r(&["", "A:a1", "^A:a1"]);
        assert_eq!(first_kept(&was, &now, &r(&["", "1", ""])), Some(1));
        assert_eq!(first_kept(&was, &now, &[]), None);
    }
}
