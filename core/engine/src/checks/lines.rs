//! The week's lines that aren't dots: each group's cell with a rule its block shares with other
//! cells, who leads two activities at once (CORE-6.20), and walks between areas of camp (ADR 0031
//! C3).

use serde_json::Value;

use crate::terms::area_word;
use crate::week_rules::Rule;

use super::context::{Ctx, Mark, Placed, grouped, rules_of, said_once};
use super::day_words::day_word;
use super::model::Act;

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

/// A group changing area of camp twice or more in a day.
pub struct WalkLine {
    /// The day's date.
    pub date: Value,
    /// The group's id.
    pub group: Value,
    /// How many times it changes area.
    pub changes: usize,
    /// What the line says.
    pub text: String,
}

/// One line per group's cell, from the marks in a block: by day, block, then the day's group
/// order.
pub fn cell_lines<'c>(cx: &Ctx<'c>, marks: &[Mark<'c>]) -> Vec<CellLine> {
    let in_cells = marks.iter().filter_map(|m| m.b.map(|b| (m, b)));
    let mut cells = grouped(in_cells, |(m, b)| {
        Some((m.p.p.d, *b, m.p.p.group_id.as_str()))
    });
    cells.sort_by_key(|((d, b, group), _)| (*d, *b, cx.days.get(*d).and_then(|x| x.row_of(group))));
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
    slots.sort_by_key(|s| s.at);
    let mut lines = Vec::new();
    for s in slots {
        let day = s.day;
        let mut acts: Vec<&Placed<'_>> =
            s.here.iter().copied().filter(|x| x.is_activity()).collect();
        acts.sort_by_key(|x| day.row_of(&x.p.group_id));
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

/// How many changes of area in a day are said (ADR 0031 C3).
const WALKS_SAID: usize = 2;

/// ADR 0031 C3: a group changing area of camp twice or more in a day.
pub fn walks(cx: &Ctx<'_>) -> Vec<WalkLine> {
    let mut lines = Vec::new();
    if !cx.m.places.any_area() {
        return lines;
    }
    let area_of = |x: &Placed<'_>| {
        x.place
            .as_deref()
            .and_then(|l| cx.m.places.get(l))
            .and_then(|p| p.area.clone())
    };
    let mut by_day = grouped(cx.placed, |x| Some(x.p.d));
    by_day.sort_by_key(|(d, _)| *d);
    for (d, list) in by_day {
        let Some(day) = cx.days.get(d) else { continue };
        for g in &day.groups {
            let mut mine: Vec<&Placed<'_>> = list
                .iter()
                .copied()
                .filter(|x| x.p.group_id == g.id)
                .collect();
            mine.sort_by_key(|x| x.p.first);
            let mut last: Option<String> = None;
            let mut changes = 0;
            for area in mine.into_iter().filter_map(&area_of) {
                if last.as_ref().is_some_and(|l| *l != area) {
                    changes += 1;
                }
                last = Some(area);
            }
            if changes >= WALKS_SAID {
                lines.push(WalkLine {
                    date: day.date_value.clone(),
                    group: day.group_value(&g.id),
                    changes,
                    text: format!(
                        "{} changes {} {changes} times on {}",
                        g.name,
                        area_word(cx.t),
                        day_word(day.weekday, cx.m.numbered_from)
                    ),
                });
            }
        }
    }
    lines
}
