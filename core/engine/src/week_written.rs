//! A finished build written out as a week in Manual Build's shape, for the checks, the next build
//! and the answer (`engine.js` writeDays, lockedPlacements).

use std::collections::HashMap;

use serde_json::{Value, json};

use crate::cell::CARRIES_ON;
use crate::grid::{activity_id, identity};
use crate::js::text;
use crate::read::Model;
use crate::setup::{Activity, list};
use crate::week_state::{Cell, WeekState};

/// A day's items, numbered from 1 in the order its cells first use them.
#[derive(Default)]
struct Items {
    list: Vec<Value>,
    numbers: HashMap<String, usize>,
}

impl Items {
    /// The item's number, as a cell holds it: the one it has if the day has used it already.
    fn number(&mut self, item: Value) -> String {
        let next = self.list.len() + 1;
        let n = *self.numbers.entry(identity(&item)).or_insert(next);
        if n == next {
            self.list.push(item);
        }
        n.to_string()
    }
}

/// An activity as a written week names it: as setup has it now.
fn item_of(act: &Activity) -> Value {
    json!({ "kind": "A", "id": act.id, "name": act.name, "gone": false })
}

/// What a cell of a written row holds: `""` Open, an item's number, or that the item before
/// carries on.
fn written(st: &WeekState, k: Cell, items: &mut Items) -> String {
    let board = &st.board;
    if let Some(kept) = st.kept_cells.get(k) {
        if !kept.head {
            return CARRIES_ON.to_owned();
        }
        let running = activity_id(&kept.item).and_then(|id| board.act_with_id(id));
        let item = running.map_or_else(|| kept.item.clone(), |a| item_of(board.act(a)));
        return items.number(item);
    }
    match st.assigned.get(k) {
        None => String::new(),
        Some(_) if st.span_tails.has(k) => CARRIES_ON.to_owned(),
        Some(&a) => items.number(item_of(board.act(a))),
    }
}

/// The week's days as they came, with the build's items and rows.
pub fn write_days(model: &Model, st: &WeekState) -> Vec<Value> {
    let board = &st.board;
    let days = board.week_days().zip(&model.days);
    days.map(|(d, day)| {
        let mut items = Items::default();
        let mut row = |group: &Value| {
            let group = board.group_called(&text(group.get("id")));
            let cells = board.periods_of(d).iter().map(|&p| {
                group.map_or_else(String::new, |g| written(st, board.cell(g, p), &mut items))
            });
            Value::from(cells.collect::<Vec<_>>().join(","))
        };
        let rows: Value = list(day.frame.get("groups")).iter().map(&mut row).collect();
        let mut out = day.frame.as_object().cloned().unwrap_or_default();
        out.insert("items".into(), Value::Array(items.list));
        out.insert("rows".into(), rows);
        Value::Object(out)
    })
    .collect()
}

/// The activities the build kept, as the checks key a placement: "date|groupId|firstBlockId".
pub fn locked_placements(model: &Model, st: &WeekState) -> Vec<String> {
    let board = &st.board;
    let kept = st.kept_cells.iter();
    let heads = kept.filter(|(_, kept)| kept.head && activity_id(&kept.item).is_some());
    heads
        .map(|(k, _)| {
            let cut = board.cut(k);
            let day = cut.day.and_then(|d| model.days.get(board.day_number(d)));
            let date = text(day.map(|day| &day.date));
            let (group, block) = (board.group_text(cut.group), board.block(cut.period));
            format!("{date}|{group}|{block}")
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use crate::week_fixed::read_grid;

    /// GEN-8.21, "fill the open cells": what is kept is written as it was, an activity by the name
    /// it has now; a long one carries on; an item used twice has one number, by first use; a group
    /// keeps its place among the day's; and only a kept activity's first cell is the director's.
    #[test]
    fn gen_8_21_a_build_written_out() {
        let camp = json!({ "mode": "fillOpen",
            "groups": [{ "id": "g" }, { "id": "h" }],
            "activities": [{ "id": "hike", "name": "Hike", "length": 2 }, { "id": "swim", "name": "Swim" }],
            "days": [{ "dateValue": "2026-07-06", "note": "kept",
                "blocks": [{ "id": "b0" }, { "id": "b1" }, { "id": "b2" }, { "id": "b3" }],
                "groups": [{ "id": "h" }, { "id": "g" }],
                "items": [{ "kind": "A", "id": "hike", "name": "Old name" },
                          { "kind": "F", "id": "f", "name": "Flag" },
                          { "kind": "A", "id": "gone", "name": "Gone" }],
                "rows": ["1,^,2,", ",,3,"] }] });
        let model = read_setup(&camp).unwrap();
        let mut st = WeekState::new(&model);
        read_grid(&mut st);
        let days = st.board.week_days().collect::<Vec<_>>();
        let periods = st.board.periods_of(days[0]).to_vec();
        let (hike, swim) = (st.act_id("hike"), st.act_id("swim"));
        st.place(hike, st.group_id("g"), periods[0]);
        st.place(swim, st.group_id("h"), periods[3]);
        let written = write_days(&model, &st);
        assert_eq!(written[0]["rows"], json!(["1,^,2,3", "1,^,4,"]));
        let names: Vec<&Value> = written[0]["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|item| &item["name"])
            .collect();
        assert_eq!(names, ["Hike", "Flag", "Swim", "Gone"]);
        assert_eq!(written[0]["note"], "kept");
        assert_eq!(
            locked_placements(&model, &st),
            ["2026-07-06|g|b2", "2026-07-06|h|b0"]
        );
    }
}
