//! A checked week written as JSON, as a week's answer and the step 9 cases hold it (`checks.js`
//! checkWeek's result): the one place the typed results get their names. Each line is
//! taken apart field by field, so a field added and not written here is an error, not a gap in the
//! answer.

use serde_json::{Map, Value, json};

use crate::js::{num, text};
use crate::setup::Activity;
use crate::week_rules::Rule;

use super::Checked;
use super::day::ShownDay;
use super::lines::{CellLine, LeadLine, WalkRow};
use super::still::{Cells, Short, Still};

/// What an answer has where nobody leads two activities at once, and no group changes area often.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum WhenNone {
    /// An empty list.
    Empty,
    /// Nothing at all (CORE-6.20, CORE-6.21).
    LeftOut,
}

fn codes(rules: &[Rule]) -> Vec<&'static str> {
    rules.iter().map(|r| r.code()).collect()
}

fn cell_line(l: &CellLine) -> Value {
    let CellLine {
        date,
        group,
        block,
        rules,
        text,
    } = l;
    json!({ "dateValue": date, "groupId": group, "blockId": block, "rules": codes(rules), "text": text })
}

fn lead_line(l: &LeadLine) -> Value {
    let LeadLine {
        date,
        block,
        staff,
        activities,
        text,
    } = l;
    json!({ "dateValue": date, "blockId": block, "staffId": staff, "activityIds": activities, "text": text })
}

impl WalkRow {
    /// The row as the screens read it.
    pub fn fields(&self) -> Map<String, Value> {
        let Self {
            group,
            name,
            days,
            text,
        } = self;
        let days: Vec<Value> = days
            .iter()
            .map(|(date, changes)| json!({ "dateValue": date, "changes": changes }))
            .collect();
        Map::from_iter([
            ("groupId".to_owned(), group.clone()),
            ("name".to_owned(), name.as_str().into()),
            ("total".to_owned(), self.total().into()),
            ("text".to_owned(), text.as_str().into()),
            ("days".to_owned(), days.into()),
        ])
    }
}

/// Lines still needed: what each says, and the same by record.
fn short_lines(lines: &[Short]) -> (Vec<&str>, Vec<Value>) {
    lines
        .iter()
        .map(|s| {
            let Short {
                activity,
                group,
                missing,
                by_day,
                text,
            } = s;
            let mut by =
                json!({ "activityId": activity, "groupId": group, "missing": num(*missing) });
            if let (Some(by_day), Some(by)) = (by_day, by.as_object_mut()) {
                by.insert("byDay".into(), Value::from(*by_day));
            }
            (text.as_str(), by)
        })
        .collect()
}

/// The week's dots, one entry per cell of each dotted placement (`engine.js` flagCells).
fn flags(days: &[ShownDay], checked: &Checked) -> Value {
    let mut flags = Vec::new();
    for p in &checked.placements {
        let (Some(dot), Some(day)) = (checked.dot(p), days.get(p.d)) else {
            continue;
        };
        for b in p.blocks() {
            flags.push(json!({
                "date": day.date_value,
                "groupId": day.group_value(&p.group_id),
                "blockId": day.blocks.get(b).map(|x| &x.id_value),
                "activityId": p.id,
                "bends": codes(&dot.rules),
                "reason": dot.reason,
            }));
        }
    }
    Value::Array(flags)
}

/// A checked week (its days beside it) as both answers hold it. The step 9 cases also hold the
/// reasons about whole placements, which `why.rs` adds.
pub fn write(checked: &Checked, days: &[ShownDay], when_none: WhenNone) -> Map<String, Value> {
    let Checked {
        placements: _,
        dots: _,
        whole: _,
        overlapping,
        leading,
        walks,
        still: Still { needed, spread },
        cells: Cells { filled, total },
    } = checked;
    let (needed, needed_by) = short_lines(needed);
    let (spread, spread_by) = short_lines(spread);
    let mut out = Map::new();
    let mut put = |name: &str, value| out.insert(name.into(), value);
    put("flags", flags(days, checked));
    put("overlapping", overlapping.iter().map(cell_line).collect());
    if !leading.is_empty() || when_none == WhenNone::Empty {
        put("leading", leading.iter().map(lead_line).collect());
    }
    if !walks.is_empty() || when_none == WhenNone::Empty {
        put(
            "walks",
            walks
                .iter()
                .map(|row| Value::Object(row.fields()))
                .collect(),
        );
    }
    put("stillNeeded", needed.into());
    put("stillNeededBy", needed_by.into());
    put("spread", spread.into());
    put("spreadBy", spread_by.into());
    put("cells", json!({ "filled": filled, "total": total }));
    out
}

/// What the activities checked ask of a week, as the step 9 cases hold it.
pub fn targets(acts: &[Activity]) -> Map<String, Value> {
    // The weekly minimums a short week lowered (WEEK-4.2), by activity id.
    let mut lowered = Map::new();
    for a in acts.iter().filter(|a| a.full_min != a.min) {
        lowered.insert(text(Some(&a.id)), num(a.min));
    }
    let mut out = Map::new();
    let mut put = |name: &str, value| out.insert(name.into(), value);
    put(
        "hasCoverageTargets",
        acts.iter().any(|a| a.min > 0.0).into(),
    );
    put(
        "hasSpreadTargets",
        acts.iter().any(|a| a.early.is_some()).into(),
    );
    put("activityIds", acts.iter().map(|a| a.id.clone()).collect());
    put("lowered", lowered.into());
    out
}
