//! The engine's notes on a week it built (`notes.js`; GEN-9.7, ADR 0010 "the engine's notes"):
//! kept with the saved week as codes and ids, never sentences, and worded only when shown, in the
//! camp's words and setup's names as they are then. Only what a fresh build makes and reads back:
//! reading notes kept on a record (`readNotes`, GEN-10.15) stays with the screens for now.

use serde_json::{Map, Value, json};

use crate::canonical::canonical;
use crate::js::{JsMap, text, truthy};
use crate::setup::{list, read_activities, read_groups, read_locations};
use crate::terms::Terms;
use crate::week_rules::OpenWhy;
use crate::words::{Named, blank_setup_note, floor_note, open_reason};

const NOTES_VERSION: u32 = 1;
/// Under the record field's 131,072 characters, with room to spare.
pub const NOTES_MAX: usize = 120_000;

/// The floor's note as kept, from what step 8's floor found (its `reason` a code, "frame" or
/// "emptier"); none when it found nothing to say.
fn floor_kept(floor: Option<&Value>) -> Value {
    let Some(f) = floor.filter(|f| truthy(f.get("reason"))) else {
        return Value::Null;
    };
    let mut kept = Map::new();
    kept.insert("kind".into(), f.get("reason").cloned().unwrap_or_default());
    kept.insert(
        "name".into(),
        if truthy(f.get("importedName")) {
            f.get("importedName").cloned().unwrap_or_default()
        } else {
            Value::Null
        },
    );
    // A count the floor didn't give is left out, as JSON.stringify leaves out undefined.
    for (to, from) in [("built", "built"), ("imported", "imported")] {
        if let Some(v) = f.get(from) {
            kept.insert(to.into(), v.clone());
        }
    }
    Value::Object(kept)
}

/// Length as JavaScript counts it (UTF-16 code units).
fn js_len(s: &str) -> usize {
    s.encode_utf16().count()
}

/// The notes to keep for a built week: its Open cells (`{ date, groupId, blockId, why,
/// shortGroupId?, shortActivityId? }`), the blank settings taken as 1 (`{ field, id }`) and the
/// floor as step 8 found it. The Open cells past [`NOTES_MAX`] are left out, last first, and counted.
pub fn notes_of(open_cells: &[Value], setup_blank: &[Value], floor: Option<&Value>) -> Value {
    let mut open: Vec<Value> = open_cells
        .iter()
        .map(|c| {
            let mut row = vec![
                c.get("date").cloned().unwrap_or_default(),
                c.get("groupId").cloned().unwrap_or_default(),
                c.get("blockId").cloned().unwrap_or_default(),
                c.get("why").cloned().unwrap_or_default(),
            ];
            if truthy(c.get("shortGroupId")) {
                row.push(c.get("shortGroupId").cloned().unwrap_or_default());
                row.push(c.get("shortActivityId").cloned().unwrap_or_default());
            }
            Value::Array(row)
        })
        .collect();
    let blank: Vec<Value> = setup_blank
        .iter()
        .map(|b| json!([b.get("field"), b.get("id")]))
        .collect();
    let floor = floor_kept(floor);
    let mut notes =
        json!({ "v": NOTES_VERSION, "open": open, "blank": blank, "floor": floor, "cut": 0 });
    // Measured once; each row left out takes its text and comma, and cut's count grows a digit.
    let mut rows = js_len(&canonical(&notes)).saturating_sub(1);
    let mut cut: usize = 0;
    while rows + cut.to_string().len() > NOTES_MAX {
        let Some(row) = open.pop() else { break };
        rows = rows.saturating_sub(js_len(&canonical(&row)) + 1);
        cut += 1;
    }
    if cut > 0 {
        notes =
            json!({ "v": NOTES_VERSION, "open": open, "blank": blank, "floor": floor, "cut": cut });
    }
    notes
}

fn names_of(records: Option<&Value>) -> JsMap<String> {
    let mut out = JsMap::new();
    for r in list(records) {
        let name = if truthy(r.get("name")) {
            text(r.get("name"))
        } else {
            String::new()
        };
        out.set(r.get("id").cloned().unwrap_or_default(), name);
    }
    out
}

/// What the notes say, for the Why list (`notes.js` whyOf): each Open cell's reason by
/// "date|groupId|blockId", and the lines with no cell. camp: the season's setup as it is now; a
/// row whose group, activity or place is gone is left out, and so is a blank setting filled in
/// since.
pub fn why_of(notes: &Value, camp: &Value, t: &Terms) -> Value {
    let groups = read_groups(camp.get("groups"));
    let activities = names_of(camp.get("activities"));
    let locations = names_of(camp.get("locations"));
    let mut open = Vec::new();
    for row in list(notes.get("open")) {
        let part = |i: usize| row.get(i).cloned().unwrap_or(Value::Null);
        let (group_id, why, short_group) = (part(1), text(Some(&part(3))), row.get(4));
        let named = if truthy(short_group) {
            short_group.cloned().unwrap_or_default()
        } else {
            group_id.clone()
        };
        let grp = groups.get(&named);
        if !groups.has(&group_id) || (!truthy(short_group) && grp.is_none()) {
            continue;
        }
        let n = Named {
            group: grp.map_or_else(String::new, |g| text(Some(&g.name))),
            activity: row
                .get(5)
                .and_then(|a| activities.get(a))
                .cloned()
                .unwrap_or_default(),
            ..Named::default()
        };
        let key = format!(
            "{}|{}|{}",
            text(Some(&part(0))),
            text(Some(&group_id)),
            text(Some(&part(2)))
        );
        // A Map: the same cell again keeps its first place and takes the later reason.
        let reason = OpenWhy::read(&why).map_or_else(String::new, |why| open_reason(why, &n, t));
        if let Some(old) = open
            .iter_mut()
            .find(|e: &&mut Value| e.get(0) == Some(&Value::from(key.as_str())))
        {
            *old = json!([key, reason]);
            continue;
        }
        open.push(json!([key, reason]));
    }
    let mut blank_now: Vec<String> = read_activities(camp.get("activities"), None, &Value::Null)
        .running
        .iter()
        .filter(|a| a.at_once_blank)
        .map(|a| format!("atOnce|{}", text(Some(&a.id))))
        .collect();
    blank_now.extend(
        read_locations(camp.get("locations"))
            .blank
            .iter()
            .map(|id| format!("fit|{}", text(Some(id)))),
    );
    let mut lines: Vec<String> = Vec::new();
    for b in list(notes.get("blank")) {
        let (field, id) = (text(b.get(0)), b.get(1).cloned().unwrap_or_default());
        let names = if field == "fit" {
            &locations
        } else {
            &activities
        };
        if let Some(name) = names.get(&id)
            && blank_now.contains(&format!("{field}|{}", text(Some(&id))))
        {
            lines.push(blank_setup_note(&field, name, t));
        }
    }
    if let Some(f) = notes.get("floor").filter(|f| f.is_object()) {
        let name = if truthy(f.get("name")) {
            text(f.get("name"))
        } else {
            String::new()
        };
        lines.push(floor_note(
            &text(f.get("kind")),
            &name,
            f.get("built"),
            f.get("imported"),
            t,
        ));
    }
    let cut = notes.get("cut").and_then(Value::as_u64).unwrap_or(0);
    if cut > 0 {
        let said = if cut == 1 {
            "cell's reason wasn't"
        } else {
            "cells' reasons weren't"
        };
        lines.push(format!(
            "{cut} more Open {said} kept with this {}.",
            t.s_in("Week")
        ));
    }
    json!({ "open": open, "notes": lines })
}
