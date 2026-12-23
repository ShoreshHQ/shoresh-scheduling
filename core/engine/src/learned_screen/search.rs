//! `matches`: whether a line matches what was typed in search: what, how, when, or its mark.

use serde_json::Value;

use crate::js::{text, truthy};

use super::text::trim;

/// `String(value || "")`.
fn or_empty_text(value: Option<&Value>) -> String {
    if truthy(value) {
        text(value)
    } else {
        String::new()
    }
}

/// Whether the line matches the query (an empty query matches every line).
pub(crate) fn matches(row: Option<&Value>, query: Option<&Value>) -> bool {
    let q = trim(&or_empty_text(query)).to_lowercase();
    // The line's words are read here, at the door, as the screen sent them.
    q.is_empty()
        || ["title", "how", "when", "flag"].iter().any(|k| {
            or_empty_text(row.and_then(|r| r.get(*k)))
                .to_lowercase()
                .contains(&q)
        })
}
