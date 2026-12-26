//! The search's answers, written as JSON.

use serde_json::{Value, json};

use super::open::Cost;
use crate::week_state::WeekState;

/// The search's part of the step case (`steps.js` ledgerState, step "8.10-8.18").
pub fn state(st: &WeekState) -> (Value, Value) {
    let board = &st.board;
    let cost = |c: &Option<Cost>| match c {
        Some(c) => json!({ "groupId": c.group_id, "activityId": c.activity_id }),
        None => Value::Null,
    };
    let open: Vec<Value> = st
        .search
        .open_cells
        .iter()
        .map(|c| json!({ "key": board.cell_text(c.cell), "why": c.why.code(), "cost": cost(&c.cost) }))
        .collect();
    let moves: Vec<Value> = st
        .search
        .moves
        .iter()
        .map(|m| {
            let (group, period) = board.sides(m.cell);
            let to_fill: Vec<String> = m.to_fill.iter().map(|&k| board.cell_text(k)).collect();
            json!({ "groupId": board.group_text(group),
                    "dayIndex": board.day_number(board.day_of(period)),
                    "blockId": board.block(period), "from": board.text_of(m.from),
                    "to": board.text_of(m.to), "why": m.why, "toFill": to_fill })
        })
        .collect();
    (Value::Array(open), Value::Array(moves))
}
