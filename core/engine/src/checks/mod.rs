//! Protocol step 9's checks (`checks.js` checkWeek; GEN-9.1, 9.2, 9.4, 9.5, 9.11, 9.12): the one
//! rules module for a finished week, worked out from the grid alone. Each rule a placement bends
//! is kept as its code with the reason in the camp's words ([`crate::words`]); still needed and
//! the early-week goals; the cells that clash with other cells; who leads two activities at
//! once; walks between areas; cells filled of the cells to fill.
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

use std::collections::HashMap;

use serde_json::{Map, Value};

use crate::terms::Terms;
use crate::week_rules::{RELAX_ORDER, why};

use context::{Ctx, Mark};

pub use day::{ShownBlock, ShownDay, ShownGroup, Time};
pub use model::{CheckModel, not_for};
pub use placements::{Counted, Kind, Placement, counted_cells};

/// A group short of an activity's weekly minimum (GEN-9.4).
#[derive(Debug, Clone, PartialEq)]
pub struct Needed {
    /// The group's id, as its first day has it.
    pub group: Value,
    /// How many sessions it is short.
    pub missing: f64,
}

/// A week checked (`checks.js` checkWeek): what the rulebook's step 9 cases compare.
pub struct Checked {
    /// The placements.
    pub placements: Vec<Placement>,
    /// Each dotted placement's rules, in give-way order, by key, in the order met.
    pub bends: Vec<(String, Vec<&'static str>)>,
    /// Each dotted placement's reasons joined, by key.
    pub flags: Vec<(String, String)>,
    /// Only the reasons about the placement as a whole, by key.
    pub whole_flags: Vec<(String, String)>,
    /// Cells filled (`rest`'s `cells.filled`).
    pub filled: usize,
    /// Each line still needed (`rest`'s `stillNeededBy`), in order.
    pub needed: Vec<Needed>,
    /// The rest of the answer, as JSON (overlapping, leading, walks, still needed, spread,
    /// cells, hasCoverageTargets, hasSpreadTargets, activityIds, lowered).
    pub rest: Map<String, Value>,
}

/// The rules in the order they give way, then busy at an overlapping time, then When it runs.
fn rank(code: &str) -> usize {
    RELAX_ORDER
        .iter()
        .chain([why::BUSY, why::OFF_TIME].iter())
        .position(|r| *r == code)
        .unwrap_or(usize::MAX)
}

/// Lists by key, keys in the order first met.
struct Keyed<V> {
    list: Vec<(String, Vec<V>)>,
    at: HashMap<String, usize>,
}

impl<V: PartialEq> Keyed<V> {
    fn new() -> Self {
        Self {
            list: Vec::new(),
            at: HashMap::new(),
        }
    }

    /// Adds a value to a key's list, unless it has it.
    fn add(&mut self, key: &str, value: V) {
        let i = *self.at.entry(key.to_owned()).or_insert_with(|| {
            self.list.push((key.to_owned(), Vec::new()));
            self.list.len() - 1
        });
        if let Some((_, values)) = self.list.get_mut(i)
            && !values.contains(&value)
        {
            values.push(value);
        }
    }
}

impl Keyed<String> {
    fn joined(self) -> Vec<(String, String)> {
        self.list
            .into_iter()
            .map(|(k, v)| (k, v.join(" · ")))
            .collect()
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
    marks.sort_by_key(|m| rank(m.rule));
    let (mut reasons, mut whole, mut bends) = (Keyed::new(), Keyed::new(), Keyed::new());
    for mk in &marks {
        let key = &mk.p.p.key;
        if mk.b.is_none() {
            whole.add(key, mk.reason.clone());
        }
        reasons.add(key, mk.whole.clone().unwrap_or_else(|| mk.reason.clone()));
        bends.add(key, mk.rule);
    }
    let mut in_cells: Vec<Mark<'_>> = marks.into_iter().filter(|m| m.b.is_some()).collect();
    in_cells.extend(sharing::crowded_by_electives(&cx));
    let still = still::still_to_place(&cx);
    let cells = still::filled(&cx);
    let needed = still.needed_by.iter().map(|s| Needed {
        group: s.group.clone(),
        missing: s.missing,
    });
    let needed: Vec<Needed> = needed.collect();
    let rest = output::Rest {
        overlapping: lines::cell_lines(&cx, &in_cells),
        leading: lines::leading(&cx),
        walks: lines::walks(&cx),
        still,
        cells,
    };
    Checked {
        placements: placed.iter().map(|x| x.p.clone()).collect(),
        bends: bends.list,
        flags: reasons.joined(),
        whole_flags: whole.joined(),
        filled: cells.0,
        needed,
        rest: output::write(rest, m),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use crate::setup::read_parts_of_day;
    use serde_json::json;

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
        let dotted: Vec<&str> = checked.bends.iter().map(|(k, _)| k.as_str()).collect();
        assert_eq!(dotted, ["2026-07-06|g1|b0", "2026-07-07|g1|b0"]);
    }
}
