//! `speller`: a key part as the camp writes that name now, from the open season's setup. This is
//! the setup's reader: the setup comes in Shoresh's terms (`rulebook/js/learnedScreenCalls.js`
//! maps the screens' records), each record `{ id, name }`, a time block also `startTime` and
//! `endTime` in minutes after midnight, a division also `noDivision`. It is read once, into three
//! lookups.

use std::collections::HashMap;

use serde_json::Value;

use crate::canonical::js_number;
use crate::js::{text, truthy};

use super::text::loose;

/// The names the camp has set up now, three ways to look them up.
#[derive(Default)]
pub struct Spell {
    by_loose: HashMap<String, String>,
    by_id: HashMap<String, String>,
    by_time: HashMap<String, String>,
}

/// A list in the setup, or none.
pub(super) fn list(value: Option<&Value>) -> &[Value] {
    value
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice)
}

/// A time block's time in minutes after midnight, as the part sends it (a number, or null when
/// it has none), rounded as `minutesOf` rounds the screens' milliseconds: halves up.
fn minutes_of(time: Option<&Value>) -> Option<f64> {
    let x = time.and_then(Value::as_f64)?;
    Some((x + 0.5).floor())
}

/// A number or null as a template string writes it.
fn number_text(x: Option<f64>) -> String {
    x.map_or_else(|| "null".into(), js_number)
}

/// `setupRecords`: the names the camp has set up now, in setup order.
fn setup_records(setup: &Value) -> Vec<&Value> {
    let programs = list(setup.get("programs"));
    let mut records: Vec<&Value> = programs.iter().filter_map(|p| p.get("program")).collect();
    for p in programs {
        for field in ["timeBlocks", "fixedActivities", "recurringActivities"] {
            records.extend(list(p.get(field)));
        }
    }
    for p in programs {
        for d in list(p.get("divisions")) {
            let division = d.get("division");
            // DIV-1.1: a holding record is no division of its own.
            let holds = truthy(division) && truthy(division.and_then(|x| x.get("noDivision")));
            if !holds && let Some(division) = division {
                records.push(division);
            }
            records.extend(list(d.get("groups")));
        }
    }
    for field in ["locationTypes", "locations", "activities", "weeks"] {
        records.extend(list(setup.get(field)));
    }
    records
        .into_iter()
        .filter(|r| truthy(Some(r)) && truthy(r.get("name")))
        .collect()
}

impl Spell {
    /// The speller of a setup (none: every part as stored).
    pub fn new(setup: Option<&Value>) -> Self {
        let mut spell = Self::default();
        let Some(setup) = setup.filter(|s| truthy(Some(s))) else {
            return spell;
        };
        for r in setup_records(setup) {
            let name = text(r.get("name"));
            // Ties: the first in setup order; an Id: the last.
            spell
                .by_loose
                .entry(loose(&name))
                .or_insert_with(|| name.clone());
            if let Some(Value::String(id)) = r.get("id").filter(|v| truthy(Some(v))) {
                spell.by_id.insert(id.clone(), name);
            }
        }
        for p in list(setup.get("programs")) {
            for b in list(p.get("timeBlocks")) {
                if truthy(b.get("name")) {
                    let key = format!(
                        "{}-{}",
                        number_text(minutes_of(b.get("startTime"))),
                        number_text(minutes_of(b.get("endTime")))
                    );
                    spell
                        .by_time
                        .entry(key)
                        .or_insert_with(|| text(b.get("name")));
                }
            }
        }
        spell
    }

    fn loose_name(&self, part: &str) -> Option<&str> {
        self.by_loose.get(&loose(part)).map(String::as_str)
    }

    /// The part as the camp writes it now: by Id, else by name, else as stored.
    pub fn spell(&self, part: &str) -> String {
        self.name_of(part)
            .or_else(|| self.loose_name(part))
            .unwrap_or(part)
            .to_string()
    }

    /// A record by its Id, or nothing: never shown as an Id.
    pub fn name_of(&self, id: &str) -> Option<&str> {
        self.by_id.get(id).map(String::as_str)
    }

    /// Whether a name is one the camp has set up (a missing name reads as "").
    pub(super) fn is_camp(&self, name: Option<&str>) -> bool {
        self.loose_name(name.unwrap_or("")).is_some()
    }

    /// The time block at these times (minutes after midnight).
    pub(super) fn block_at(&self, start: f64, end: Option<f64>) -> Option<&str> {
        let key = format!("{}-{}", js_number(start), number_text(end));
        self.by_time.get(&key).map(String::as_str)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn minutes_from_setup() {
        assert_eq!(minutes_of(Some(&json!(570))), Some(570.0));
        assert_eq!(minutes_of(Some(&json!(540.5))), Some(541.0));
        assert_eq!(minutes_of(Some(&json!(null))), None);
    }
}
