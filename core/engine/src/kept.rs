//! What a build keeps of the grid it starts from (`kept.js`; protocol step 2, GEN-2.3, GEN-2.4,
//! GEN-2.7, GEN-2.10).

use serde_json::Value;

use crate::grid::Held;
use crate::js::{push_once, text};
use crate::read::Model;
use crate::setup::Day;

/// A lock's key: `date|groupId|blockId`.
pub fn lock_key(date: &Value, group_id: &Value, block_id: &Value) -> String {
    format!(
        "{}|{}|{}",
        text(Some(date)),
        text(Some(group_id)),
        text(Some(block_id))
    )
}

/// One thing in a group's row: where it starts, how many cells, and the item.
#[derive(Debug, Clone, PartialEq)]
pub struct Run {
    /// Its first cell.
    pub first: usize,
    /// How many cells it fills.
    pub length: usize,
    /// The item, as the day's list has it.
    pub item: Value,
}

/// What a group's row holds, each thing once, in time order.
pub fn runs_of(row: &[Option<Held>]) -> Vec<Run> {
    let mut runs: Vec<Run> = Vec::new();
    let mut current = false;
    for (b, cell) in row.iter().enumerate() {
        match cell {
            Some(h) if h.carries_on && current => {
                if let Some(run) = runs.last_mut() {
                    run.length += 1;
                }
            }
            Some(h) => {
                runs.push(Run {
                    first: b,
                    length: 1,
                    item: h.item.clone(),
                });
                current = true;
            }
            None => current = false,
        }
    }
    runs
}

/// GEN-2.3, 2.4, 2.7: whether the build keeps this run: a full build clears every activity that
/// isn't locked (a lock on any of its cells) or in a group setup no longer has; everything else
/// stays.
pub fn keeps(model: &Model, day: &Day, group_id: &Value, run: &Run) -> bool {
    if text(run.item.get("kind")) != "A" || model.mode == "fillOpen" || !model.groups.has(group_id)
    {
        return true;
    }
    (0..run.length).any(|i| {
        day.blocks.get(run.first + i).is_some_and(|b| {
            model
                .locks
                .contains(&lock_key(&day.date, group_id, &b.key()))
        })
    })
}

/// GEN-2.10: the places of the activities off this week that the build keeps.
pub fn places_kept_off_week(model: &Model) -> Vec<Value> {
    let mut places = Vec::new();
    for day in &model.days {
        for (group_id, row) in day.cells.iter() {
            for run in runs_of(row) {
                let id = run.item.get("id").cloned().unwrap_or_default();
                if text(run.item.get("kind")) == "A"
                    && !model.acts.iter().any(|a| a.id == id)
                    && keeps(model, day, group_id, &run)
                    && let Some(place) = model.every_activity.get(&id)
                {
                    push_once(&mut places, place.clone());
                }
            }
        }
    }
    places
}
