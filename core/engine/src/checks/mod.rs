//! Protocol step 9's checks (`checks.js` checkWeek; GEN-9.1, 9.2, 9.4, 9.5, 9.11, 9.12): the one
//! rules module for a finished week, worked out from the grid alone. Each rule a placement bends
//! is kept as its code with the reason in the camp's words ([`crate::words`]); still needed and
//! the early-week goals; the cells that clash with other cells; who leads two activities at
//! once; movement between areas; cells filled of the cells to fill.
//!
//! | File | What it does |
//! |---|---|
//! | `day.rs`, `model.rs` | The edge: a day of the week and the camp's model, each read once into types |
//! | `placements.rs` | The week's placements, and the cells its filled count counts |
//! | `context.rs` | Each placement's facts and each block's occupants, worked out once |
//! | `limits.rs` | Rules a placement breaks on its own: weekly limit, once a day, who it's for, When it runs |
//! | `sharing.rs` | Rules a block shares: groups at once, one division, what a place fits |
//! | `busy.rs` | A group in two blocks whose times overlap |
//! | `lines.rs`, `still.rs`, `day_words.rs` | The lines that aren't dots, what is still to place, and how a day is said |
//! | `output.rs` | The typed results written as JSON |
//! | `reference.rs`, `differential.rs` | Tests only: the old checks, run beside these on seeded random weeks |

mod busy;
mod context;
mod day;
mod day_words;
mod limits;
mod lines;
mod model;
mod output;
mod placements;
mod sharing;
mod still;

#[cfg(test)]
mod differential;
#[cfg(test)]
mod reference;

use crate::terms::Terms;
use crate::week_rules::Rule;

use context::{Ctx, Mark, rules_of, said_once};

pub use context::{grouped, push_new};
pub use day::{ShownBlock, ShownDay, ShownGroup, Time};
pub use lines::{CellLine, LeadLine, WalkRow};
pub use model::CheckModel;
pub use output::{WhenNone, targets, write};
pub use placements::{Counted, Kind, Placement, counted_cells};
pub use still::{Cells, Short, Still};

/// A placement with a rule it bends.
#[derive(Debug, Clone, PartialEq)]
pub struct Dot {
    /// The placement's key.
    pub key: String,
    /// The rules, in give-way order.
    pub rules: Vec<Rule>,
    /// Why, in the camp's words.
    pub reason: String,
}

/// A week checked (`checks.js` checkWeek).
#[derive(Default)]
pub struct Checked {
    /// The placements.
    pub placements: Vec<Placement>,
    /// Each dotted placement, in the order met.
    pub dots: Vec<Dot>,
    /// Only the reasons about a placement as a whole, by its key, in the order met.
    pub whole: Vec<(String, String)>,
    /// Each group's cell with a rule its block shares.
    pub overlapping: Vec<CellLine>,
    /// Who leads two activities at once.
    pub leading: Vec<LeadLine>,
    /// Movement between areas of camp, which is noted and never needs a look (CORE-6.21).
    pub walks: Vec<WalkRow>,
    /// What is still to place.
    pub still: Still,
    /// Cells filled, of the cells to fill.
    pub cells: Cells,
}

impl Checked {
    /// A placement's dot, when it has one.
    pub fn dot(&self, p: &Placement) -> Option<&Dot> {
        self.dots.iter().find(|dot| dot.key == p.key)
    }
}

/// GEN-9.1: the finished week checked by the one rules module.
pub fn check_week(days: &[ShownDay], m: &CheckModel<'_>, t: &Terms) -> Checked {
    let placed = context::placed(days, placements::placements_of(days), m);
    let cx = Ctx::new(days, &placed, m, t);
    let mut marks: Vec<Mark<'_>> = [
        limits::weekly_max(&cx),
        limits::once_a_day(&cx),
        limits::eligibility(&cx),
        sharing::groups_at_once(&cx),
        sharing::same_division(&cx),
        sharing::place_capacity(&cx),
        busy::busy(&cx),
        limits::off_time(&cx),
    ]
    .concat();
    marks.sort_by_key(|m| m.rule);
    let key = |m: &&Mark<'_>| Some(m.p.p.key.clone());
    let dots = grouped(&marks, key)
        .into_iter()
        .map(|(key, marks)| Dot {
            key,
            rules: rules_of(&marks),
            reason: said_once(marks.iter().map(|m| m.whole.as_ref().unwrap_or(&m.reason))),
        })
        .collect();
    let whole = grouped(marks.iter().filter(|m| m.b.is_none()), key)
        .into_iter()
        .map(|(key, marks)| (key, said_once(marks.iter().map(|m| &m.reason))))
        .collect();
    let mut in_cells: Vec<Mark<'_>> = marks.into_iter().filter(|m| m.b.is_some()).collect();
    in_cells.extend(sharing::crowded_by_electives(&cx));
    Checked {
        dots,
        whole,
        overlapping: lines::cell_lines(&cx, &in_cells),
        leading: lines::leading(&cx),
        walks: lines::walks(&cx),
        still: still::still_to_place(&cx),
        cells: still::cells(&cx),
        placements: placed.iter().map(|x| x.p.clone()).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use crate::setup::read_parts_of_day;
    use serde_json::{Value, json};

    fn day(date: &str, row: &str) -> Value {
        json!({
            "dateValue": date,
            "blocks": [{ "id": "b0", "name": "P1", "startTime": "09:00", "endTime": "10:00" }],
            "groups": [{ "id": "g1", "name": "Bunk 1" }],
            "items": [{ "kind": "A", "id": "swim", "name": "Swim" }],
            "rows": [row],
        })
    }

    /// GEN-9.2: over the weekly limit dots only the sessions past it, the latest first, and
    /// skips a locked one while an unlocked one can carry the dot.
    #[test]
    fn gen_9_2_the_weekly_limit_dots_the_latest_unlocked_session() {
        let days = [
            day("2026-07-06", "1"),
            day("2026-07-07", "1"),
            day("2026-07-08", "1"),
        ];
        let camp = json!({
            "days": days,
            "groups": [{ "id": "g1", "name": "Bunk 1" }],
            "activities": [{ "id": "swim", "name": "Swim", "timesPerWeekMax": 1 }],
        });
        let model = read_setup(&camp).unwrap();
        let shown: Vec<ShownDay> = days.iter().map(ShownDay::read).collect();
        let parts = read_parts_of_day(camp.get("timeBlocks"));
        let check = CheckModel::new(&camp, &model, &parts, vec!["2026-07-08|g1|b0".into()], None);
        let checked = check_week(&shown, &check, &Terms::default());
        let dotted: Vec<&str> = checked.dots.iter().map(|dot| dot.key.as_str()).collect();
        assert_eq!(dotted, ["2026-07-06|g1|b0", "2026-07-07|g1|b0"]);
    }
}
