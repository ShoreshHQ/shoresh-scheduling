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
