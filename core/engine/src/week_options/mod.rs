//! Protocol step 3, each cell's options (`weekOptions.js`; GEN-3.1 to GEN-3.14), as every later
//! step asks about them. Nothing here changes the week except the work counted, and the draws and
//! early days read once at the start; it only answers questions about it.
//!
//! - [`fillable`]: which of a group's overlapping cells are the ones to fill (GEN-3.10).
//! - [`check`]: whether an activity may start in a cell, or what keeps it out (GEN-3.2 to 3.9,
//!   3.14).
//! - [`held`]: what a group already has at a time.
//! - [`early`]: the early-in-the-week goals (GEN-3.12, 3.13).
//! - [`shortfall`]: how far groups are from their weekly minimums.
//! - [`ties`], [`walks`]: what breaks a tie: the draws (GEN-3.11), and walks between areas of camp
//!   (GEN-4.6).

mod check;
mod early;
mod fillable;
mod held;
mod shortfall;
mod ties;
mod walks;

pub use check::{Blocker, allowed, blocked_by, can_place, runs_here};
pub use early::{early_score, early_sessions, read_early_goals};
pub use fillable::fillable;
pub use held::{busy_at, head_of};
pub use shortfall::{ShortCounts, Shortfall, short_counts, short_pairs, shortfall};
pub use ties::{draw_tie_keys, tie_of};
pub use walks::{area_at, walks_added};

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use crate::read::read_setup;
    use crate::week_fixed::read_grid;
    use crate::week_state::WeekState;

    /// One group's Monday, with a two-block hike and a swim at most once a week that doesn't run in
    /// block b2.
    pub(super) fn camp(blocks: &Value, rows: &str) -> Value {
        json!({
            "programId": "p", "weekId": "w",
            "groups": [{ "id": "g1", "name": "Bunk 1", "division": "jr" }],
            "activities": [
                { "id": "hike", "name": "Hike", "length": 2, "location": "trail", "groupsAtOnce": 2 },
                { "id": "swim", "name": "Swim", "location": "lake", "groupsAtOnce": 1, "timesPerWeekMax": 1,
                  "offTimes": [{ "timeBlock": "b2", "day": "Monday" }] }
            ],
            "locations": [{ "id": "lake", "groupsThatFit": 1 }, { "id": "trail", "groupsThatFit": 2 }],
            "days": [{ "dateValue": "2026-07-06", "blocks": blocks,
                "groups": [{ "id": "g1" }],
                "items": [{ "kind": "A", "id": "swim", "name": "Swim" }],
                "rows": [rows] }]
        })
    }

    /// Blocks with these ids and hours.
    pub(super) fn blocks(of: &[(&str, &str, &str)]) -> Value {
        of.iter()
            .map(|(id, start, end)| json!({ "id": id, "startTime": start, "endTime": end }))
            .collect()
    }

    pub(super) fn three() -> Value {
        blocks(&[
            ("b0", "09:00", "10:00"),
            ("b1", "10:00", "11:00"),
            ("b2", "11:00", "12:00"),
        ])
    }

    /// The camp's week with its grid read.
    pub(super) fn built(c: &Value) -> WeekState {
        let mut st = WeekState::new(&read_setup(c).unwrap());
        read_grid(&mut st);
        st
    }
}
