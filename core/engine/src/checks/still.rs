//! GEN-9.4, GEN-9.5: each group and activity short of its weekly minimum and of its early-week
//! goal, and the week's cells filled of the cells to fill.

use std::cmp::Ordering;
use std::collections::HashMap;

use serde_json::Value;

use crate::canonical::js_number;
use crate::js::compare_text;
use crate::order::sort_by;
use crate::setup::early_dates;

use super::context::{Ctx, grouped};
use super::day::ShownDay;
use super::day_words::{day_name, spoken_weekday};
use super::model::Act;
use super::placements::counted_cells;

/// A group short of an activity's target.
#[derive(Debug, Clone, Default)]
pub struct Short {
    /// The activity's id, as setup has it.
    pub activity: Value,
    /// The group's id, as its first day has it.
    pub group: Value,
    /// How many sessions it is short.
    pub missing: f64,
    /// For an early-week goal, its weekday's name.
    pub by_day: Option<&'static str>,
    /// What the line says: "Swim · Bunk 1: 2 still needed", or "... still needed by Wednesday".
    pub text: String,
}

/// What the week still has to place.
#[derive(Default)]
pub struct Still {
    /// Short of a weekly minimum.
    pub needed: Vec<Short>,
    /// Short of an early-week goal.
    pub spread: Vec<Short>,
}

/// Cells filled, of the cells to fill.
#[derive(Default)]
pub struct Cells {
    /// Those filled.
    pub filled: usize,
    /// All of them.
    pub total: usize,
}

/// The activities in settings order: by sort order (one that isn't a number last), then id.
fn in_settings_order<'c>(acts: &'c [Act<'c>]) -> Vec<&'c Act<'c>> {
    let mut out: Vec<&Act<'_>> = acts.iter().collect();
    sort_by(&mut out, |a, b| {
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

/// The week's groups in the order its days list them (`checks.js` weekGroups), a day with a problem
/// too: each one's id, its name and its id as its first day has it.
pub fn week_groups(days: &[ShownDay]) -> Vec<(&str, &str, Value)> {
    let mut groups: Vec<(&str, &str, Value)> = Vec::new();
    for day in days {
        for g in &day.groups {
            if !groups.iter().any(|(id, _, _)| *id == g.id) {
                groups.push((&g.id, &g.name, day.group_value(&g.id)));
            }
        }
    }
    groups
}

/// GEN-9.4, GEN-9.5: each group and activity short of its minimum, and of its early goal.
pub fn still_to_place(cx: &Ctx<'_>) -> Still {
    let sessions: HashMap<(&str, &str), Vec<_>> = grouped(cx.activities(), |x| {
        Some((x.p.group_id.as_str(), x.p.id.as_str()))
    })
    .into_iter()
    .collect();
    let mut early: HashMap<(&str, u32), Vec<String>> = HashMap::new();
    let mut out = Still::default();
    for (gid, gname, graw) in week_groups(cx.days) {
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
                out.needed.push(Short {
                    text: format!(
                        "{} · {gname}: {} still needed",
                        act.name,
                        js_number(missing)
                    ),
                    activity: act.raw.id.clone(),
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
                out.spread.push(Short {
                    text: format!(
                        "{} · {gname}: {} still needed by {}",
                        act.name,
                        js_number(missing),
                        spoken_weekday(by_day, cx.m.numbered_from)
                    ),
                    activity: act.raw.id.clone(),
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
pub fn cells(cx: &Ctx<'_>) -> Cells {
    let cells = counted_cells(cx.days, cx.m);
    Cells {
        filled: cells.iter().filter(|c| !c.item.is_empty()).count(),
        total: cells.len(),
    }
}
