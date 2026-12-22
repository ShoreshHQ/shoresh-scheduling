//! GEN-9.4, GEN-9.5: each group and activity short of its weekly minimum and of its early-week
//! goal, and the week's cells filled of the cells to fill.

use std::cmp::Ordering;
use std::collections::HashMap;

use serde_json::Value;

use crate::canonical::js_number;
use crate::js::compare_text;
use crate::setup::early_dates;

use super::context::{Ctx, grouped};
use super::day_words::{day_name, spoken_weekday};
use super::model::Act;
use super::placements::counted_cells;

/// A group short of an activity's target.
pub struct Short<'c> {
    /// The activity.
    pub act: &'c Act<'c>,
    /// The group's id, as its first day has it.
    pub group: Value,
    /// How many sessions it is short.
    pub missing: f64,
    /// For an early-week goal, its weekday's name.
    pub by_day: Option<&'static str>,
}

/// What the week still has to place: the lines a person reads, and the same by record.
#[derive(Default)]
pub struct Still<'c> {
    /// "Swim · Bunk 1: 2 still needed".
    pub needed: Vec<String>,
    /// "Swim · Bunk 1: 1 still needed by Wednesday".
    pub spread: Vec<String>,
    /// Each line of `needed`, by record.
    pub needed_by: Vec<Short<'c>>,
    /// Each line of `spread`, by record.
    pub spread_by: Vec<Short<'c>>,
}

/// The activities in settings order: by sort order (one that isn't a number last), then id.
fn in_settings_order<'c>(acts: &'c [Act<'c>]) -> Vec<&'c Act<'c>> {
    let mut out: Vec<&Act<'_>> = acts.iter().collect();
    out.sort_by(|a, b| {
        match (a.sort, b.sort) {
            // Both finite: never NaN.
            (Some(x), Some(y)) => x.partial_cmp(&y).unwrap_or(Ordering::Equal),
            (Some(_), None) => Ordering::Less,
            (None, Some(_)) => Ordering::Greater,
            (None, None) => Ordering::Equal,
        }
        .then_with(|| compare_text(&a.id, &b.id))
    });
    out
}

/// GEN-9.4, GEN-9.5: each group and activity short of its minimum, and of its early goal.
pub fn still_to_place<'c>(cx: &Ctx<'c>) -> Still<'c> {
    // Every day's groups, a day with a problem too (`checks.js` weekGroups).
    let mut groups: Vec<(&str, &str, Value)> = Vec::new();
    for day in cx.days {
        for g in &day.groups {
            if !groups.iter().any(|(id, _, _)| *id == g.id) {
                groups.push((&g.id, &g.name, day.group_value(&g.id)));
            }
        }
    }
    let sessions: HashMap<(&str, &str), Vec<_>> = grouped(cx.activities(), |x| {
        Some((x.p.group_id.as_str(), x.p.id.as_str()))
    })
    .into_iter()
    .collect();
    let mut early: HashMap<(&str, u32), Vec<String>> = HashMap::new();
    let mut out = Still::default();
    for (gid, gname, graw) in groups {
        for act in in_settings_order(&cx.m.activities) {
            if cx.m.not_for(&act.id, gid) {
                continue;
            }
            let mine = sessions
                .get(&(gid, act.id.as_str()))
                .map_or(&[][..], Vec::as_slice);
            #[allow(clippy::cast_precision_loss)]
            let count = mine.len() as f64;
            let min = act.raw.min;
            if count < min {
                let missing = min - count;
                out.needed.push(format!(
                    "{} · {gname}: {} still needed",
                    act.name,
                    js_number(missing)
                ));
                out.needed_by.push(Short {
                    act,
                    group: graw.clone(),
                    missing,
                    by_day: None,
                });
            }
            let Some((goal, by_day)) = act.raw.early else {
                continue;
            };
            let dates = early.entry((gid, by_day)).or_insert_with(|| {
                let dates: Vec<String> = cx
                    .days
                    .iter()
                    .filter(|d| !d.problem && d.groups.iter().any(|g| g.id == gid))
                    .map(|d| d.date.clone())
                    .collect();
                early_dates(&dates, by_day, cx.m.first_day())
            });
            if dates.is_empty() {
                continue;
            }
            #[allow(clippy::cast_precision_loss)]
            let done = mine.iter().filter(|x| dates.contains(&x.day.date)).count() as f64;
            if done < goal {
                let missing = goal - done;
                out.spread.push(format!(
                    "{} · {gname}: {} still needed by {}",
                    act.name,
                    js_number(missing),
                    spoken_weekday(by_day, cx.m.numbered_from)
                ));
                out.spread_by.push(Short {
                    act,
                    group: graw.clone(),
                    missing,
                    by_day: Some(day_name(by_day)),
                });
            }
        }
    }
    out
}

/// Cells filled, of the cells to fill.
pub fn filled(cx: &Ctx<'_>) -> (usize, usize) {
    let cells = counted_cells(cx.days, cx.m);
    let filled = cells.iter().filter(|c| !c.item.is_empty()).count();
    (filled, cells.len())
}
