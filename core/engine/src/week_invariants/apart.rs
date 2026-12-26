//! A random camp's ids made ones the door takes (GEN-1.13, 1.14), changing nothing else about it:
//! the camp keeps its shape, so it reaches what it reached.

use std::collections::BTreeMap;

use serde_json::{Value, json};

/// The camp with no "|" in an id, and no id or date missing or given twice where records and cells
/// are told apart by it. The second of an id is `a0~2` in every list, so a day's second `b0` is
/// still setup's second `b0`; a link to `b0` is the first one's.
pub(crate) fn apart(camp: &Value) -> Value {
    let mut camp = camp.clone();
    unbar(&mut camp);
    for list in [
        "groups",
        "timeBlocks",
        "activities",
        "locations",
        "fixedActivities",
        "recurringActivities",
    ] {
        records(camp.get_mut(list));
    }
    for week in ["days", "imported"] {
        let mut dates: BTreeMap<String, u32> = BTreeMap::new();
        for day in camp
            .get_mut(week)
            .and_then(Value::as_array_mut)
            .into_iter()
            .flatten()
        {
            let date = day.get("dateValue").and_then(Value::as_str);
            if let Some(date) = date.filter(|d| !d.is_empty()) {
                let n = dates.entry(date.to_owned()).or_insert(0);
                *n += 1;
                if *n > 1 {
                    // The same day of the month, that many years on.
                    let (year, rest) = date.split_at(4);
                    let year = year.parse::<u32>().unwrap() + *n - 1;
                    let later = format!("{year}{rest}");
                    day["dateValue"] = json!(later);
                }
            }
            for list in ["blocks", "groups"] {
                records(day.get_mut(list));
            }
        }
    }
    camp
}

/// Each record's id its own: a missing, null or blank one is `none`, the second alike `a0~2`.
fn records(list: Option<&mut Value>) {
    let mut seen: BTreeMap<String, u32> = BTreeMap::new();
    for record in list.and_then(Value::as_array_mut).into_iter().flatten() {
        let id = record.get("id").and_then(Value::as_str);
        let id = id.filter(|t| !t.is_empty()).unwrap_or("none").to_owned();
        let n = seen.entry(id.clone()).or_insert(0);
        *n += 1;
        record["id"] = json!(if *n > 1 { format!("{id}~{n}") } else { id });
    }
}

/// Every "|" as "-": in a camp made here, only ids hold one.
fn unbar(value: &mut Value) {
    match value {
        Value::String(text) => *text = text.replace('|', "-"),
        Value::Array(items) => items.iter_mut().for_each(unbar),
        Value::Object(fields) => fields.values_mut().for_each(unbar),
        Value::Null | Value::Bool(_) | Value::Number(_) => {}
    }
}
