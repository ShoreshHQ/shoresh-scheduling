//! The week's lines that aren't dots: each group's cell with a rule its block shares with other
//! cells, who leads two activities at once (CORE-6.20), and movement between areas of camp
//! (CORE-6.21).

use serde_json::Value;

use crate::order::sort_by_key;
use crate::terms::area_word;
use crate::week_rules::Rule;

use super::context::{Ctx, Mark, Placed, grouped, rules_of, said_once};
use super::day_words::day_word;
use super::model::Act;
use super::still::week_groups;

/// A group's cell with a rule its block shares with other cells. Here and below, a date and ids are
/// as the week and setup have them, to be written back.
pub struct CellLine {
    /// Its day's date.
    pub date: Value,
    /// Its group's id.
    pub group: Value,
    /// Its time block's id.
    pub block: Value,
    /// The rules, in the order met.
    pub rules: Vec<Rule>,
    /// What the line says.
    pub text: String,
}

/// A staff member leading two activities or more in one block.
pub struct LeadLine {
    /// The day's date.
    pub date: Value,
    /// The time block's id.
    pub block: Value,
    /// The staff member's id.
    pub staff: Value,
    /// The activities' ids.
    pub activities: Vec<Value>,
    /// What the line says.
    pub text: String,
}

/// A group's movement between areas of camp in the week: the days it changes area twice or more.
pub struct WalkRow {
    /// The group's id.
    pub group: Value,
    /// Its name.
    pub name: String,
    /// Those days' dates and changes, in order.
    pub days: Vec<(Value, usize)>,
    /// What the row says.
    pub text: String,
}

impl WalkRow {
    /// How many times it changes area on those days together.
    pub fn total(&self) -> usize {
        self.days.iter().map(|(_, changes)| changes).sum()
    }
}

/// One line per group's cell, from the marks in a block: by day, block, then the day's group
/// order.
pub fn cell_lines<'c>(cx: &Ctx<'c>, marks: &[Mark<'c>]) -> Vec<CellLine> {
    let in_cells = marks.iter().filter_map(|m| m.b.map(|b| (m, b)));
    let mut cells = grouped(in_cells, |(m, b)| {
        Some((m.p.p.d, *b, m.p.p.group_id.as_str()))
    });
    sort_by_key(&mut cells, |((d, b, group), _)| {
        (*d, *b, cx.days.get(*d).and_then(|x| x.row_of(group)))
    });
    cells
        .into_iter()
        .filter_map(|((_, b, group), marks)| {
            let marks: Vec<&Mark<'_>> = marks.into_iter().map(|(m, _)| m).collect();
            let &Placed { ref p, day, .. } = marks.first()?.p;
            let who = if p.is_activity() {
                p.group_name.clone()
            } else {
                day.item_name(p.kind.as_str(), &p.id)
            };
            Some(CellLine {
                date: day.date_value.clone(),
                group: day.group_value(group),
                block: day.block_value(b),
                rules: rules_of(&marks),
                text: format!(
                    "{who} · {} · {}: {}",
                    day_word(day.weekday, cx.m.numbered_from),
                    day.block_name(b),
                    said_once(marks.iter().map(|m| &m.reason))
                ),
            })
        })
        .collect()
}

/// CORE-6.20: a staff member leading two different activities in one block of a day.
pub fn leading(cx: &Ctx<'_>) -> Vec<LeadLine> {
    let mut slots: Vec<_> = cx.slots.iter().collect();
    sort_by_key(&mut slots, |s| s.at);
    let mut lines = Vec::new();
    for s in slots {
        let day = s.day;
        let mut acts: Vec<&Placed<'_>> =
            s.here.iter().copied().filter(|x| x.is_activity()).collect();
        sort_by_key(&mut acts, |x| day.row_of(&x.p.group_id));
        // Each person, as first named, with the activities they lead here, each once.
        let mut by_person: Vec<(&Value, &str, Vec<_>)> = Vec::new();
        for act in acts.iter().filter_map(|x| x.act) {
            for (id, name) in &act.leaders {
                let i = match by_person.iter().position(|(pid, _, _)| pid == id) {
                    Some(i) => i,
                    None => {
                        by_person.push((id, name, Vec::new()));
                        by_person.len() - 1
                    }
                };
                // The checks' activities have text ids, one activity to an id.
                if let Some((_, _, led)) = by_person.get_mut(i)
                    && !led.iter().any(|a: &&Act<'_>| a.id == act.id)
                {
                    led.push(act);
                }
            }
        }
        for (id, name, led) in by_person.into_iter().filter(|(_, _, l)| l.len() >= 2) {
            let names: Vec<&str> = led.iter().map(|a| a.name.as_str()).collect();
            let said = match names.split_last() {
                Some((last, rest)) => format!("{} and {last}", rest.join(", ")),
                None => String::new(),
            };
            lines.push(LeadLine {
                date: day.date_value.clone(),
                block: day.block_value(s.at.1),
                staff: id.clone(),
                activities: led.iter().map(|a| a.raw.id.clone()).collect(),
                text: format!(
                    "{name} leads {said} · {} · {}",
                    day_word(day.weekday, cx.m.numbered_from),
                    day.block_name(s.at.1)
                ),
            });
        }
    }
    lines
}

/// How many changes of area in a day are noted (ADR 0031 C3).
const WALKS_NOTED: usize = 2;

/// CORE-6.21: movement between areas of camp, one row per group with a day it changes area twice or
/// more, the most first, then the groups' own order.
pub fn walks(cx: &Ctx<'_>) -> Vec<WalkRow> {
    if !cx.m.places.any_area() {
        return Vec::new();
    }
    let placed = grouped(cx.placed, |x| Some(x.p.group_id.as_str()));
    let mut rows = Vec::new();
    for (id, name, group) in week_groups(cx.days) {
        let Some((_, mine)) = placed.iter().find(|(g, _)| *g == id) else {
            continue;
        };
        let mut by_day = grouped(mine.iter().copied(), |x| Some(x.p.d));
        sort_by_key(&mut by_day, |(d, _)| *d);
        let days: Vec<_> = by_day
            .into_iter()
            .filter_map(|(d, list)| Some((cx.days.get(d)?, area_changes(cx, list))))
            .filter(|(_, changes)| *changes >= WALKS_NOTED)
            .collect();
        if days.is_empty() {
            continue;
        }
        let each: Vec<String> = days
            .iter()
            .map(|(day, n)| format!("{}: {n}", day_word(day.weekday, cx.m.numbered_from)))
            .collect();
        let total: usize = days.iter().map(|(_, n)| n).sum();
        rows.push(WalkRow {
            group,
            name: name.to_owned(),
            text: format!(
                "{name}: {total} changes of {}. {}.",
                area_word(cx.t),
                each.join(", ")
            ),
            days: days
                .into_iter()
                .map(|(day, n)| (day.date_value.clone(), n))
                .collect(),
        });
    }
    sort_by_key(&mut rows, |row| std::cmp::Reverse(row.total()));
    rows
}

/// How many times one group's day changes area of camp: between one activity's place and the next
/// one's, a place with no area being the rest of camp. Anything else placed starts the count again,
/// since no schedule can save the change to it; an activity with no place is passed over.
fn area_changes(cx: &Ctx<'_>, mut placed: Vec<&Placed<'_>>) -> usize {
    sort_by_key(&mut placed, |x| x.p.first);
    let mut last: Option<Option<&str>> = None;
    let mut changes = 0;
    for x in placed {
        if !x.is_activity() {
            last = None;
            continue;
        }
        let Some(place) = x.place.as_deref().and_then(|l| cx.m.places.get(l)) else {
            continue;
        };
        let area = Some(place.area.as_deref());
        if last.is_some() && area != last {
            changes += 1;
        }
        last = area;
    }
    changes
}
