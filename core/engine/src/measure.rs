//! The week's measure (`measure.js` measureWeek; wiki decisions 38 and 41, CORE-6.4): what the
//! counter, its dropdown and the drawer all show, worked out once from the week checked so they
//! can never disagree: cells placed of the cells to fill, activities under their weekly goal and
//! over their limit, what needs a look, priorities met and spread across the week. Counts only:
//! reported, never chased.

use serde_json::{Map, Value, json};

use crate::checks::{Checked, ShownDay};
use crate::js::{num, text};
use crate::setup::Activity;
use crate::week_rules::rule;

/// An activity as the screens list it for the measure.
pub struct Listed<'a> {
    /// The activity as read.
    pub act: &'a Activity,
    /// The groups it isn't set up for.
    pub not_for: &'a [String],
}

fn rows(list: Vec<Value>, count: f64) -> Value {
    json!({ "count": num(count), "rows": list })
}

/// The measure of a checked week. list: each activity checked, in order; days: the week's days.
#[allow(clippy::cast_precision_loss)]
pub fn measure_week(checked: &Checked, list: &[Listed<'_>], days: &[ShownDay]) -> Value {
    let get = |k: &str| checked.rest.get(k).cloned().unwrap_or(Value::Null);
    let cells = get("cells");
    let filled = cells.get("filled").and_then(Value::as_f64).unwrap_or(0.0);
    let total = cells.get("total").and_then(Value::as_f64).unwrap_or(0.0);
    let lowered = get("lowered");
    let mut group_ids: Vec<&str> = Vec::new();
    for day in days {
        for g in &day.groups {
            if !group_ids.contains(&g.id.as_str()) {
                group_ids.push(&g.id);
            }
        }
    }
    let acts: Vec<_> = checked
        .placements
        .iter()
        .filter(|p| p.is_activity())
        .collect();
    // Each group and activity: its placements, and the days they are on, in the order met.
    let mut counts: Vec<(String, f64, Vec<usize>)> = Vec::new();
    for p in &acts {
        let key = format!("{}|{}", p.group_id, p.id);
        match counts.iter_mut().find(|(k, _, _)| *k == key) {
            Some((_, n, ds)) => {
                *n += 1.0;
                if !ds.contains(&p.d) {
                    ds.push(p.d);
                }
            }
            None => counts.push((key, 1.0, vec![p.d])),
        }
    }
    let count = |g: &str, id: &str| {
        let key = format!("{g}|{id}");
        counts
            .iter()
            .find(|(k, _, _)| *k == key)
            .map_or(0.0, |(_, n, _)| *n)
    };
    let (mut spread_days, mut spread_sessions) = (0.0, 0.0);
    for (_, n, ds) in &counts {
        if *n > 1.0 {
            spread_days += ds.len() as f64;
            spread_sessions += n;
        }
    }
    let mut met = [(0.0, 0.0), (0.0, 0.0)];
    let (mut under, mut under_n) = (Vec::new(), 0.0);
    let (mut over, mut over_n) = (Vec::new(), 0.0);
    let mut by_activity = Vec::new();
    for l in list {
        let a = l.act;
        let id = text(Some(&a.id));
        let eligible: Vec<&str> = group_ids
            .iter()
            .copied()
            .filter(|g| !l.not_for.iter().any(|n| n == g))
            .collect();
        // `Math.max(0, Number(lowered[id] ?? minPerWeek) || 0)`.
        let min = match lowered.get(&id) {
            None | Some(Value::Null) => a.full_min,
            Some(v) => js_to_number(v),
        };
        let min = if min.is_nan() { 0.0 } else { min.max(0.0) };
        let placed: f64 = group_ids.iter().map(|g| count(g, &id)).sum();
        let goal = min * eligible.len() as f64;
        let got: f64 = eligible.iter().map(|g| count(g, &id).min(min)).sum();
        let short = goal - got;
        if min > 0.0 {
            let Some(tally) = met.get_mut(usize::from(a.priority != "high")) else {
                continue;
            };
            tally.1 += eligible.len() as f64;
            tally.0 += eligible.iter().filter(|g| count(g, &id) >= min).count() as f64;
        }
        if short > 0.0 {
            under_n += short;
            let groups = eligible.iter().filter(|g| count(g, &id) < min).count();
            under.push(json!({ "id": a.id, "name": a.name, "placed": num(got), "goal": num(goal), "groups": groups }));
        }
        let mut extra = 0.0;
        match a.max {
            Some(0.0) => {
                // Placed by hand only (LOCK-4.12): only the placements the check calls over.
                let mut flagged: Vec<(&str, f64)> = Vec::new();
                for p in acts.iter().filter(|p| {
                    p.id == id
                        && checked
                            .bends
                            .iter()
                            .any(|(k, r)| *k == p.key && r.contains(&rule::WEEKLY_MAX))
                }) {
                    match flagged.iter_mut().find(|(g, _)| *g == p.group_id) {
                        Some((_, n)) => *n += 1.0,
                        None => flagged.push((&p.group_id, 1.0)),
                    }
                }
                if !flagged.is_empty() {
                    extra = flagged.iter().map(|(_, n)| n).sum();
                    over_n += extra;
                    over.push(json!({ "id": a.id, "name": a.name, "placed": num(extra), "goal": 0, "groups": flagged.len() }));
                }
            }
            Some(max) => {
                let past: Vec<&str> = group_ids
                    .iter()
                    .copied()
                    .filter(|g| count(g, &id) > max)
                    .collect();
                if !past.is_empty() {
                    let has: f64 = past.iter().map(|g| count(g, &id)).sum();
                    let may = max * past.len() as f64;
                    extra = has - may;
                    over_n += extra;
                    over.push(json!({ "id": a.id, "name": a.name, "placed": num(has), "goal": num(may), "groups": past.len() }));
                }
            }
            None => {}
        }
        // A Map: an id met again keeps its first place and takes the later numbers.
        let entry = json!([a.id, { "placed": num(placed), "goal": num(goal), "short": num(short), "extra": num(extra) }]);
        match by_activity
            .iter_mut()
            .find(|e: &&mut Value| e.get(0) == Some(&a.id))
        {
            Some(old) => *old = entry,
            None => by_activity.push(entry),
        }
    }
    let list_of = |k: &str| get(k).as_array().cloned().unwrap_or_default();
    let mut look: Vec<Value> = Vec::new();
    for c in list_of("overlapping") {
        look.push(json!({
            "key": format!("overlap|{}|{}|{}", text(c.get("dateValue")), text(c.get("groupId")), text(c.get("blockId"))),
            "kind": "overlapping", "text": c.get("text").cloned(), "groupId": c.get("groupId").cloned(),
            "dateValue": c.get("dateValue").cloned(), "blockId": c.get("blockId").cloned(),
        }));
    }
    for c in list_of("leading") {
        look.push(json!({
            "key": format!("leading|{}|{}|{}", text(c.get("dateValue")), text(c.get("blockId")), text(c.get("staffId"))),
            "kind": "leading", "text": c.get("text").cloned(), "dateValue": c.get("dateValue").cloned(), "blockId": c.get("blockId").cloned(),
        }));
    }
    for c in list_of("walks") {
        let (d, g) = (text(c.get("dateValue")), text(c.get("groupId")));
        look.push(json!({
            "key": format!("walks|{d}|{g}|{}", text(c.get("changes"))),
            "same": format!("walks|{d}|{g}"), "size": c.get("changes").cloned(), "kind": "walks",
            "text": c.get("text").cloned(), "groupId": c.get("groupId").cloned(), "dateValue": c.get("dateValue").cloned(),
        }));
    }
    if get("hasSpreadTargets") == Value::Bool(true) {
        let by = list_of("spreadBy");
        for (i, line) in list_of("spread").into_iter().enumerate() {
            let e = by.get(i).cloned().unwrap_or(Value::Null);
            let part = |k: &str| e.get(k).map_or_else(String::new, |v| text(Some(v)));
            let key = [
                "spread".to_owned(),
                part("groupId"),
                part("activityId"),
                part("missing"),
                part("byDay"),
            ]
            .join("|");
            let same = [
                "spread".to_owned(),
                part("groupId"),
                part("activityId"),
                part("byDay"),
            ]
            .join("|");
            look.push(json!({
                "key": key,
                "same": same,
                "size": e.get("missing").cloned(), "kind": "spread", "text": line,
                "groupId": e.get("groupId").cloned(), "activityId": e.get("activityId").cloned(),
            }));
        }
    }
    let priorities: Vec<Value> = ["high", "low"]
        .iter()
        .zip(met)
        .filter(|(_, (_, t))| *t > 0.0)
        .map(|(p, (m, t))| json!({ "priority": p, "met": num(m), "total": num(t) }))
        .collect();
    let off_target = under_n > 0.0 || over_n > 0.0 || !look.is_empty();
    let mut out = Map::new();
    out.insert("placed".into(), num(filled));
    out.insert("total".into(), num(total));
    out.insert("stillNeeded".into(), num((total - filled).max(0.0)));
    out.insert(
        "hasGoals".into(),
        Value::from(list.iter().any(|l| l.act.full_min > 0.0)),
    );
    out.insert(
        "hasLimits".into(),
        Value::from(list.iter().any(|l| l.act.max.is_some())),
    );
    out.insert("under".into(), rows(under, under_n));
    out.insert("over".into(), rows(over, over_n));
    out.insert("priorities".into(), Value::Array(priorities));
    out.insert(
        "spread".into(),
        json!({ "days": num(spread_days), "sessions": num(spread_sessions) }),
    );
    out.insert("look".into(), Value::Array(look));
    out.insert("byActivity".into(), Value::Array(by_activity));
    out.insert("offTarget".into(), Value::from(off_target));
    Value::Object(out)
}

/// JavaScript's `Number(value)`.
fn js_to_number(v: &Value) -> f64 {
    match v {
        Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Value::Bool(b) => f64::from(u8::from(*b)),
        Value::Null => 0.0,
        Value::String(t) => {
            let t = t.trim();
            if t.is_empty() {
                0.0
            } else if t
                .bytes()
                .all(|c| c.is_ascii_digit() || matches!(c, b'.' | b'-' | b'+' | b'e' | b'E'))
            {
                t.parse().unwrap_or(f64::NAN)
            } else {
                f64::NAN
            }
        }
        Value::Array(_) | Value::Object(_) => f64::NAN,
    }
}
