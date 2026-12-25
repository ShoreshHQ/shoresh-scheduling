//! The door's `setTimeClash`: the first thing that keeps a season's fixed and recurring activities
//! from all happening (`SetTimeClashes`, `SetTimeGroupClashes`, `SetTimeLocationClashes`; the
//! import's review asks about the same ones, INGEST-3.16).

use std::collections::HashMap;

use serde_json::{Value, json};

use crate::failure::Failure;

use super::calendar::Weekday;
use super::grid::{named, named_once};
use super::read::read_season;
use super::season::{Block, Program, Season, SetTime, Week};

/// Answers null, or the first clash, always looked for in the same order: `pastEnd` (it runs past
/// its program's last block) or `closedDay` (ticked for a day its program doesn't run), item by
/// item; `sameGroup` (two items with one group in one block); `overLocation` (more groups at a
/// location at once than fit). Each names its records by id; `week` is null in a season with none.
pub fn set_time_clash(request: &Value) -> Result<Value, Failure> {
    let season = read_season(request)?;
    let clash = shape(&season)
        .or_else(|| same_group(&season))
        .or_else(|| over_location(&season));
    Ok(clash.unwrap_or(Value::Null))
}

/// Each set time with its program.
fn all(season: &Season) -> impl Iterator<Item = (&SetTime, &Program)> {
    season
        .set_times
        .iter()
        .filter_map(|s| Some((s, season.programs.get(s.program)?)))
}

fn shape(season: &Season) -> Option<Value> {
    all(season).find_map(|(item, program)| {
        let end = item.start.map(|start| start.saturating_add(item.length));
        if end.is_none_or(|end| end > program.blocks.len()) {
            return Some(json!({ "says": "pastEnd", "item": named(&item.item) }));
        }
        let closed = item.days.iter().find(|day| !program.days.has(*day))?;
        Some(json!({ "says": "closedDay", "item": named(&item.item), "day": closed.name() }))
    })
}

/// The season's weeks; one stand-in week, off for nothing, when it has none yet.
fn weeks(season: &Season) -> Vec<Option<&Week>> {
    if season.weeks.is_empty() {
        vec![None]
    } else {
        season.weeks.iter().map(Some).collect()
    }
}

fn same_group(season: &Season) -> Option<Value> {
    let weeks = weeks(season);
    let mut taken: HashMap<(&str, usize, Weekday), Vec<&SetTime>> = HashMap::new();
    for (item, program) in all(season) {
        for day in item.days.iter().filter(|day| program.days.has(*day)) {
            for b in item.span_on(program, day) {
                let Some(block) = program.blocks.get(b) else {
                    continue;
                };
                for group in &program.groups {
                    if !item.who.covers(group) || !group.at_camp_in(block) {
                        continue;
                    }
                    let there = taken.entry((&group.id, b, day)).or_default();
                    for other in there.iter() {
                        let both_run = |week: &&Option<&Week>| {
                            week.is_none_or(|w| {
                                w.runs(item) && w.runs(other) && w.has_group(&group.id)
                            })
                        };
                        if let Some(week) = weeks.iter().find(both_run) {
                            return Some(json!({
                                "says": "sameGroup",
                                "item": named(&item.item),
                                "other": named(&other.item),
                                "group": group.id,
                                "block": block.id,
                                "day": day.name(),
                                "week": week.map(|w| &w.id),
                            }));
                        }
                    }
                    there.push(item);
                }
            }
        }
    }
    None
}

/// One set time in one block at its location.
struct Visit<'a> {
    item: &'a SetTime,
    program: &'a Program,
    block: &'a Block,
    /// The ids of the groups it brings.
    groups: Vec<&'a str>,
    /// CORE-3.7: a block held only on its early day.
    only_on: Option<Weekday>,
}

impl Visit<'_> {
    fn is_on(&self, day: Weekday, week: Option<&Week>) -> bool {
        self.item.runs_on(self.program, day)
            && self.only_on.is_none_or(|only| only == day)
            && week.is_none_or(|w| w.runs(self.item))
    }

    /// CLOSE-4.4: a group away that week is not counted.
    fn count(&self, week: Option<&Week>) -> usize {
        let here = |group: &&&str| week.is_none_or(|w| w.has_group(group));
        self.groups.iter().filter(here).count()
    }

    /// Whether it is under way when another starts, by the clock: programs keep their own blocks.
    fn is_there_at(&self, other: &Self) -> bool {
        self.block.start <= other.block.start && self.block.end > other.block.start
    }
}

/// Every visit to each location the season has, the locations in the order they are first used.
fn visits(season: &Season) -> Vec<(&str, usize, Vec<Visit<'_>>)> {
    let mut found: Vec<(&str, usize, Vec<Visit>)> = Vec::new();
    for (item, program) in all(season) {
        let Some((location, &fits)) = item
            .location
            .as_ref()
            .and_then(|id| season.locations.get_key_value(id))
        else {
            continue;
        };
        let every_day = item.span(program);
        let early_day = item.early.map(|(day, _)| day);
        let widest = early_day.map_or(every_day.clone(), |day| item.span_on(program, day));
        let here = widest.filter_map(|b| {
            let block = program.blocks.get(b)?;
            Some(Visit {
                item,
                program,
                block,
                groups: program
                    .groups
                    .iter()
                    .filter(|g| item.who.covers(g) && g.at_camp_in(block))
                    .map(|g| g.id.as_str())
                    .collect(),
                only_on: early_day.filter(|_| !every_day.contains(&b)),
            })
        });
        match found.iter_mut().find(|(id, ..)| id == location) {
            Some((.., there)) => there.extend(here),
            None => found.push((location, fits, here.collect())),
        }
    }
    found
}

/// The first location, week and day too many groups are at one, at its busiest moment that day (the
/// first of equals), which is always when some visit starts.
fn over_location(season: &Season) -> Option<Value> {
    let weeks = weeks(season);
    for (location, fits, visits) in visits(season) {
        let open = |week: &&Option<&Week>| week.is_none_or(|w| !w.off.locations.contains(location));
        for &week in weeks.iter().filter(open) {
            for day in Weekday::ALL {
                let there: Vec<&Visit> = visits.iter().filter(|v| v.is_on(day, week)).collect();
                let mut busiest: Option<(usize, &Visit)> = None;
                for visit in &there {
                    let count = there
                        .iter()
                        .filter(|v| v.is_there_at(visit))
                        .map(|v| v.count(week))
                        .sum();
                    if count > busiest.map_or(fits, |(most, _)| most) {
                        busiest = Some((count, visit));
                    }
                }
                if let Some((count, visit)) = busiest {
                    let items = there
                        .iter()
                        .filter(|v| v.is_there_at(visit) && v.count(week) > 0)
                        .map(|v| &v.item.item);
                    return Some(json!({
                        "says": "overLocation",
                        "item": named(&visit.item.item),
                        // Everything there then, each name once, as the sentence lists it.
                        "items": named_once(items),
                        "location": location,
                        "count": count,
                        "block": visit.block.id,
                        "day": day.name(),
                        "week": week.map(|w| &w.id),
                    }));
                }
            }
        }
    }
    None
}
