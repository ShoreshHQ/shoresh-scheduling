//! A whole Generate (`engine.js` generateWeek): step 1 reads the camp, each build runs steps 2 to
//! 8.10-8.18 (built again without the repair's leniency when it used it, GEN-8.4), step 8's floor
//! weighs a build from the imported week (GEN-8.19 to 8.23), and step 9 says the week kept in the
//! camp's words. [`generate`] answers what `generateWeek` answers, as the rulebook's week cases
//! hold it.

use serde_json::{Map, Value, json};

use crate::checks::ShownDay;
use crate::js::{num, text};
use crate::read::{Model, Stop, read_setup, split_replaced};
use crate::terms::{Terms, article};
use crate::week_reference::steps::{RUN_WORK, Run, floor};
use crate::why::{flag_cells, open_reason};
use crate::words::{blank_setup_note, floor_note};

/// GEN-1.3, GEN-1.4, GEN-1.11: why a setup can't be built, in camp words (`engine.js` stopWords).
fn stop_words(says: Stop, t: &Terms) -> String {
    match says {
        "noneRunning" => format!("No {} run this {}.", t.p_in("Activity"), t.s_in("Week")),
        "noneSetUp" => format!("No {} are set up yet.", t.p_in("Activity")),
        "everyDaySpecial" => format!(
            "Every day this {} is {}, so there is nothing to generate.",
            t.s_in("Week"),
            article(&t.s_in("SpecialDay"))
        ),
        "noDays" => format!("This {} has no days to build.", t.s_in("Week")),
        _ => "That option can't be built.".into(),
    }
}

/// A cell key's group, day and block, as `weekState.js` splitKey reads it: the first three parts
/// between "|", the day as a number.
fn split_key(k: &str) -> (String, Option<usize>, String) {
    let mut it = k.split('|');
    let g = it.next().unwrap_or_default().to_owned();
    let d = it.next().and_then(|d| d.parse::<usize>().ok());
    let b = it.next().unwrap_or_default().to_owned();
    (g, d, b)
}

/// The date of day d, as JavaScript reads `days[d].date` (a day that isn't there: undefined,
/// which JSON leaves out; written here as null only where it can't happen).
fn date_of(model: &Model, d: Option<usize>) -> Value {
    d.and_then(|d| model.days.get(d))
        .map_or(Value::Null, |day| day.date.clone())
}

/// The week a camp's Generate builds, as `generateWeek` answers it, with the run's rule checks
/// over every build (`ruleChecks`, which the week cases leave out).
pub fn generate(camp: &Value) -> Value {
    generate_within(camp, RUN_WORK)
}

/// [`generate`] with the most work the run may do (GEN-8.8; `generateWeekSteps`' runWork).
pub fn generate_within(camp: &Value, run_work: u64) -> Value {
    let t = Terms::new(camp.get("campWords"));
    let model = match read_setup(camp) {
        Ok(model) => model,
        Err(says) => return json!({ "ok": false, "error": stop_words(says, &t) }),
    };
    let mut run = Run::new(camp, run_work);
    let (found, chosen) = floor(&mut run, &model);
    let rule_checks = run.rule_checks;
    let t = run.terms();

    // GEN-8.23: what the floor found, its reason said in camp words.
    let name = found.get("importedName").cloned().unwrap_or(Value::Null);
    let reason = match found.get("reason").and_then(Value::as_str) {
        Some(kind) => Value::from(floor_note(
            kind,
            &if crate::js::truthy(Some(&name)) {
                text(Some(&name))
            } else {
                String::new()
            },
            found.get("built"),
            found.get("imported"),
            t,
        )),
        None => Value::Null,
    };
    let mut floor_out = found.as_object().cloned().unwrap_or_default();
    floor_out.insert("reason".into(), reason);

    let days: Vec<ShownDay> = chosen.built.iter().map(ShownDay::read).collect();
    let checked = &chosen.checked;
    let rest = &checked.rest;
    let get = |k: &str| rest.get(k).cloned().unwrap_or(Value::Null);

    // The days with the replaced ones put back as they were, in date order (withReplaced).
    let (_, replaced) = split_replaced(camp);
    let mut all: Vec<Value> = chosen.built.clone();
    if !replaced.is_empty() {
        all.extend(replaced.into_iter().cloned());
        // A stable sort by date, by UTF-16 code unit (compareText).
        all.sort_by(|a, b| {
            text(a.get("dateValue"))
                .encode_utf16()
                .cmp(text(b.get("dateValue")).encode_utf16())
        });
    }

    let st = &chosen.state;
    let open_cells: Vec<Value> = st
        .search
        .open_cells
        .iter()
        .map(|c| {
            let (g, d, b) = split_key(&c.key);
            let named = c
                .cost
                .as_ref()
                .map_or_else(|| Value::from(g.clone()), |cost| cost.group_id.clone());
            let activity = c.cost.as_ref().map(|cost| &cost.activity_id);
            let mut cell = Map::new();
            cell.insert("date".into(), date_of(&model, d));
            cell.insert("groupId".into(), Value::from(g));
            cell.insert("blockId".into(), Value::from(b));
            cell.insert(
                "reason".into(),
                Value::from(open_reason(&model, t, c.why, &named, activity)),
            );
            cell.insert("why".into(), Value::from(c.why));
            if let Some(cost) = &c.cost {
                cell.insert("shortGroupId".into(), cost.group_id.clone());
                // A missing activity is left out, as JSON leaves out `undefined`.
                if !cost.activity_id.is_null() {
                    cell.insert("shortActivityId".into(), cost.activity_id.clone());
                }
            }
            Value::Object(cell)
        })
        .collect();
    let moved: Vec<Value> = st
        .search
        .moves
        .iter()
        .map(|m| {
            let to_fill: Vec<Value> = m
                .to_fill
                .iter()
                .map(|k| {
                    let (g, d, b) = split_key(k);
                    json!({ "date": date_of(&model, d), "groupId": g, "blockId": b })
                })
                .collect();
            json!({
                "date": date_of(&model, Some(m.day_index)),
                "groupId": m.group_id,
                "blockId": m.block_id,
                "from": m.from,
                "to": m.to,
                "why": m.why,
                "toFill": to_fill,
            })
        })
        .collect();

    let setup_notes: Vec<Value> = model
        .setup_blank
        .iter()
        .map(|(field, _, name)| Value::from(blank_setup_note(field, &text(Some(name)), t)))
        .collect();
    let setup_blank: Vec<Value> = model
        .setup_blank
        .iter()
        .map(|(field, id, _)| json!({ "field": field, "id": id }))
        .collect();

    let mut out = Map::new();
    out.insert("floor".into(), Value::Object(floor_out));
    out.insert(
        "minimums".into(),
        model
            .acts
            .iter()
            .map(|a| json!([a.id, num(a.min)]))
            .collect(),
    );
    out.insert("ok".into(), Value::Bool(true));
    out.insert("days".into(), Value::Array(all));
    out.insert("flags".into(), Value::Array(flag_cells(&days, checked)));
    for k in ["stillNeeded", "spread", "stillNeededBy", "spreadBy"] {
        out.insert(k.into(), get(k));
    }
    out.insert("setupNotes".into(), Value::Array(setup_notes));
    out.insert("setupBlank".into(), Value::Array(setup_blank));
    out.insert("overlapping".into(), get("overlapping"));
    // Who leads it, and walks between areas: only when there are some (CORE-6.20, ADR 0031 C3).
    for k in ["leading", "walks"] {
        if rest
            .get(k)
            .and_then(Value::as_array)
            .is_some_and(|l| !l.is_empty())
        {
            out.insert(k.into(), get(k));
        }
    }
    out.insert("cells".into(), get("cells"));
    out.insert("ruleChecks".into(), Value::from(rule_checks));
    out.insert("openCells".into(), Value::Array(open_cells));
    out.insert("moved".into(), Value::Array(moved));
    Value::Object(out)
}
