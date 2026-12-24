//! Reading a day's rows (`grid.js`, `c/savedRow` readRow): one group's cells, a cell per time
//! block, `""` Open, a number for an item of the day's list from 1, or `^` (the item before
//! carries on). What a cell's identity says is in [`crate::cell`].

use serde_json::Value;

use crate::js::{text, truthy};

/// A cell that holds something: the day's item, and whether it carries on from the cell before.
#[derive(Debug, Clone, PartialEq)]
pub struct Held {
    /// The item, as the day's list has it (`{ kind, id, name }`).
    pub item: Value,
    /// Whether it carries on from the cell before.
    pub carries_on: bool,
}

/// A saved row read the one way every screen and the engine read it: each cell `None` (Open) or
/// what it holds. A token that is no item's number, and `^` with nothing before it, are Open.
pub fn read_row(row: Option<&Value>, items: Option<&Value>) -> Vec<Option<Held>> {
    let row = if truthy(row) {
        text(row)
    } else {
        String::new()
    };
    let items = items.and_then(Value::as_array);
    let mut before: Option<Held> = None;
    row.split(',')
        .map(|token| {
            if token == crate::cell::CARRIES_ON {
                before = before.take().map(|b| Held {
                    carries_on: true,
                    ..b
                });
                return before.clone();
            }
            let item = if !token.is_empty() && token.bytes().all(|c| c.is_ascii_digit()) {
                token
                    .parse::<usize>()
                    .ok()
                    .and_then(|n| n.checked_sub(1))
                    .and_then(|i| items.and_then(|list| list.get(i)))
                    .filter(|v| truthy(Some(v)))
            } else {
                None
            };
            before = item.map(|item| Held {
                item: item.clone(),
                carries_on: false,
            });
            before.clone()
        })
        .collect()
}

/// An item's identity (`grid.js` identity): `kind:id` for an activity, fixed or recurring
/// activity, and for a special event, special day or elective set with its record; `kind:name`
/// for one only noted by name.
pub fn identity(item: &Value) -> String {
    let kind = text(item.get("kind"));
    let by_record = matches!(kind.as_str(), "A" | "F" | "R")
        || (matches!(kind.as_str(), "S" | "D" | "E") && truthy(item.get("id")));
    let named = if by_record {
        text(item.get("id"))
    } else {
        text(item.get("name"))
    };
    format!("{kind}:{named}")
}

/// The id of the activity an item is, null when it has none; nothing for any other kind of item.
pub fn activity_id(item: &Value) -> Option<&Value> {
    let is = item.get("kind").and_then(Value::as_str) == Some("A");
    is.then(|| item.get("id").unwrap_or(&Value::Null))
}

/// A cell as the engine names it: `""` Open, `kind:id`, or `^kind:id` carrying on.
pub fn slot(cell: Option<&Held>) -> String {
    match cell {
        None => String::new(),
        Some(h) => format!(
            "{}{}",
            if h.carries_on {
                crate::cell::CARRIES_ON
            } else {
                ""
            },
            identity(&h.item)
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_a_row_as_every_screen_does() {
        let items = json!([{ "kind": "A", "id": "swim" }, { "kind": "T", "name": "Zoo" }]);
        let cells = read_row(Some(&json!("1,^,,2,9,^")), Some(&items));
        let slots: Vec<String> = cells.iter().map(|c| slot(c.as_ref())).collect();
        assert_eq!(slots, ["A:swim", "^A:swim", "", "T:Zoo", "", ""]);
    }

    #[test]
    fn an_elective_set_noted_by_name_is_its_name() {
        assert_eq!(
            identity(&json!({ "kind": "E", "name": "Chugim" })),
            "E:Chugim"
        );
        assert_eq!(
            identity(&json!({ "kind": "E", "id": "e1", "name": "C" })),
            "E:e1"
        );
    }
}
