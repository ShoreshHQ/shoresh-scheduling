//! The checks' answer written as the step 9 cases and the screens read it (`checks.js`
//! checkWeek's result, beyond the dots): the one place the typed results become JSON.

use serde_json::{Map, Value, json};

use crate::js::num;
use crate::week_rules::Rule;

use super::lines::{CellLine, LeadLine, WalkLine};
use super::model::CheckModel;
use super::still::{Short, Still};

/// The lines, targets and counts of a checked week.
pub struct Rest<'c> {
    /// Each group's cell with a rule its block shares.
    pub overlapping: Vec<CellLine<'c>>,
    /// Who leads two activities at once.
    pub leading: Vec<LeadLine<'c>>,
    /// Walks between areas.
    pub walks: Vec<WalkLine<'c>>,
    /// What is still to place.
    pub still: Still<'c>,
    /// Cells filled, and cells to fill.
    pub cells: (usize, usize),
}

/// Rules by their codes.
pub fn codes(rules: &[Rule]) -> Vec<&'static str> {
    rules.iter().map(|r| r.code()).collect()
}

fn short(s: &Short<'_>) -> Value {
    let mut out = json!({
        "activityId": s.act.raw.id,
        "groupId": s.group,
        "missing": num(s.missing),
    });
    if let (Some(by_day), Some(o)) = (s.by_day, out.as_object_mut()) {
        o.insert("byDay".into(), Value::from(by_day));
    }
    out
}

/// The rest of the answer, as JSON (overlapping, leading, walks, still needed, spread, cells,
/// hasCoverageTargets, hasSpreadTargets, activityIds, lowered).
pub fn write(rest: Rest<'_>, m: &CheckModel<'_>) -> Map<String, Value> {
    let overlapping = rest
        .overlapping
        .iter()
        .map(|l| {
            json!({
                "dateValue": l.day.date_value,
                "groupId": l.day.group_value(l.group_id),
                "blockId": l.day.block_value(l.b),
                "rules": codes(&l.rules),
                "text": l.text,
            })
        })
        .collect();
    let leading = rest
        .leading
        .iter()
        .map(|l| {
            json!({
                "dateValue": l.day.date_value,
                "blockId": l.day.block_value(l.b),
                "staffId": l.staff,
                "activityIds": l.activities,
                "text": l.text,
            })
        })
        .collect();
    let walks = rest
        .walks
        .iter()
        .map(|l| {
            json!({
                "dateValue": l.day.date_value,
                "groupId": l.day.group_value(l.group_id),
                "changes": l.changes,
                "text": l.text,
            })
        })
        .collect();
    let still = rest.still;
    let mut out = Map::new();
    out.insert("overlapping".into(), Value::Array(overlapping));
    out.insert("leading".into(), Value::Array(leading));
    out.insert("walks".into(), Value::Array(walks));
    out.insert("stillNeeded".into(), json!(still.needed));
    out.insert("spread".into(), json!(still.spread));
    out.insert(
        "stillNeededBy".into(),
        still.needed_by.iter().map(short).collect(),
    );
    out.insert(
        "spreadBy".into(),
        still.spread_by.iter().map(short).collect(),
    );
    out.insert(
        "cells".into(),
        json!({ "filled": rest.cells.0, "total": rest.cells.1 }),
    );
    let acts = || m.activities.iter().map(|a| a.raw);
    out.insert(
        "hasCoverageTargets".into(),
        Value::from(acts().any(|a| a.min > 0.0)),
    );
    out.insert(
        "hasSpreadTargets".into(),
        Value::from(acts().any(|a| a.early.is_some())),
    );
    out.insert("activityIds".into(), acts().map(|a| a.id.clone()).collect());
    let mut lowered = Map::new();
    for a in m.activities.iter().filter(|a| a.raw.full_min != a.raw.min) {
        lowered.insert(a.id.clone(), num(a.raw.min));
    }
    out.insert("lowered".into(), Value::Object(lowered));
    out
}
