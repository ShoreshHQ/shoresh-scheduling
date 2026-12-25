//! The engine's notes on a week it built (`notes.js`; GEN-9.7, ADR 0010 "the engine's notes"):
//! kept with the saved week as codes and ids, never sentences, and worded only when shown, in the
//! camp's words and setup's names as they are then. Only what a fresh build makes and reads back:
//! reading notes kept on a record (`readNotes`, GEN-10.15) stays with the screens for now.

use serde_json::{Value, json};

use crate::canonical::canonical;
use crate::js::{JsMap, text, truthy};
use crate::setup::{list, read_activities, read_groups, read_locations};
use crate::terms::Terms;
use crate::week_rules::OpenWhy;
use crate::words::{FloorNote, Named, blank_setup_note, floor_note, open_reason};

const NOTES_VERSION: u32 = 1;
/// Under the record field's 131,072 characters, with room to spare.
pub const NOTES_MAX: usize = 120_000;

/// An Open cell as a week's notes keep it. Here and below, values are as the week has them, null
/// when it leaves one out, to be written back.
pub struct OpenNote {
    date: Value,
    group: Value,
    block: Value,
    why: Value,
    /// The group the cell was left Open for, or would be left short, and the activity.
    short: Option<(Value, Value)>,
}

impl OpenNote {
    /// One of a week's `openCells`.
    pub fn read(cell: &Value) -> Self {
        let of = |name: &str| cell.get(name).cloned().unwrap_or_default();
        let short = truthy(cell.get("shortGroupId"));
        Self {
            date: of("date"),
            group: of("groupId"),
            block: of("blockId"),
            why: of("why"),
            short: short.then(|| (of("shortGroupId"), of("shortActivityId"))),
        }
    }

    /// Why it is Open; none for a reason this engine doesn't know.
    pub fn why(&self) -> Option<OpenWhy> {
        OpenWhy::read(&text(Some(&self.why)))
    }

    /// The group its reason names, and the activity, when it names one.
    pub fn named(&self) -> (&Value, Option<&Value>) {
        match &self.short {
            Some((group, activity)) => (group, Some(activity)),
            None => (&self.group, None),
        }
    }

    fn json(&self) -> Value {
        let (date, group, block, why) = (&self.date, &self.group, &self.block, &self.why);
        match &self.short {
            Some((short, activity)) => json!([date, group, block, why, short, activity]),
            None => json!([date, group, block, why]),
        }
    }
}

/// What a week's notes keep: codes and ids.
pub struct Notes {
    /// The Open cells, but those past [`NOTES_MAX`].
    open: Vec<OpenNote>,
    /// The settings left blank and taken as 1: the setting's code and its record's id.
    blank: Vec<(Value, Value)>,
    /// What the floor found, when it has something to say.
    pub floor: Option<FloorNote>,
    /// How many Open cells were left out.
    cut: usize,
}

/// Length as JavaScript counts it (UTF-16 code units).
fn js_len(s: &str) -> usize {
    s.encode_utf16().count()
}

impl Notes {
    /// The notes to keep for a built week: its Open cells, the blank settings taken as 1
    /// (`{ field, id }`) and the floor as step 8 found it. The Open cells past [`NOTES_MAX`] are
    /// left out, last first, and counted.
    pub fn of(open: Vec<OpenNote>, setup_blank: &[Value], floor: Option<&Value>) -> Self {
        let blank = setup_blank.iter().map(|b| {
            let of = |name: &str| b.get(name).cloned().unwrap_or_default();
            (of("field"), of("id"))
        });
        let mut notes = Self {
            open,
            blank: blank.collect(),
            floor: floor.and_then(FloorNote::read),
            cut: 0,
        };
        // Measured once; each row left out takes its text and comma, and cut's count grows a digit.
        let mut rows = js_len(&canonical(&notes.json())).saturating_sub(1);
        while rows + notes.cut.to_string().len() > NOTES_MAX {
            let Some(row) = notes.open.pop() else { break };
            rows = rows.saturating_sub(js_len(&canonical(&row.json())) + 1);
            notes.cut += 1;
        }
        notes
    }

    /// The notes as they are kept with the week.
    pub fn json(&self) -> Value {
        let open: Vec<Value> = self.open.iter().map(OpenNote::json).collect();
        let floor = self.floor.as_ref().map(FloorNote::json);
        json!({ "v": NOTES_VERSION, "open": open, "blank": self.blank, "floor": floor, "cut": self.cut })
    }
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
pub fn why_of(notes: &Notes, camp: &Value, t: &Terms) -> Value {
    let groups = read_groups(camp.get("groups"));
    let activities = names_of(camp.get("activities"));
    let locations = names_of(camp.get("locations"));
    // The same cell again keeps its first place and takes the later reason.
    let mut open: JsMap<String, String> = JsMap::new();
    for cell in &notes.open {
        let (group, activity) = cell.named();
        let named = groups.get(group);
        if !groups.has(&cell.group) || (cell.short.is_none() && named.is_none()) {
            continue;
        }
        let n = Named {
            group: named.map_or_else(String::new, |g| text(Some(&g.name))),
            activity: activity
                .and_then(|a| activities.get(a))
                .cloned()
                .unwrap_or_default(),
            ..Named::default()
        };
        let [date, group, block] =
            [&cell.date, &cell.group, &cell.block].map(|part| text(Some(part)));
        let reason = cell.why().map(|why| open_reason(why, &n, t));
        open.set(
            format!("{date}|{group}|{block}"),
            reason.unwrap_or_default(),
        );
    }
    let open: Vec<_> = open.iter().collect();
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
    for (field, id) in &notes.blank {
        let field = text(Some(field));
        let names = if field == "fit" {
            &locations
        } else {
            &activities
        };
        if let Some(name) = names.get(id)
            && blank_now.contains(&format!("{field}|{}", text(Some(id))))
        {
            lines.push(blank_setup_note(&field, name, t));
        }
    }
    lines.extend(notes.floor.as_ref().map(|floor| floor_note(floor, t)));
    let cut = notes.cut;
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

#[cfg(test)]
mod tests {
    use super::*;

    fn cell(block: usize, why: &str) -> OpenNote {
        OpenNote::read(&json!({
            "date": "2026-07-06", "groupId": "g1", "blockId": format!("b{block}"), "why": why,
        }))
    }

    /// A cell listed twice keeps its first place and says the later reason.
    #[test]
    fn a_cell_listed_twice_says_the_later_reason() {
        let open = vec![cell(0, "overlap"), cell(1, "searched"), cell(0, "budget")];
        let camp = json!({ "groups": [{ "id": "g1", "name": "Bunk 1" }] });
        let said = why_of(&Notes::of(open, &[], None), &camp, &Terms::default());
        assert_eq!(
            said["open"],
            json!([
                [
                    "2026-07-06|g1|b0",
                    "Shoresh couldn't finish checking every way to fill this"
                ],
                [
                    "2026-07-06|g1|b1",
                    "Everything that fits this day is already placed"
                ],
            ])
        );
    }
}
