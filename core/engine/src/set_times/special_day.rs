//! The door's `startSpecialDay`: a new special day's first plan, from the camp's regular day
//! (`SpecialDaySeed`, `SpecialDayStart`; SPECIAL-2.1).

use std::collections::HashMap;
use std::ops::Range;

use serde_json::{Value, json};

use crate::failure::Failure;

use super::calendar::Clock;
use super::grid::{Grid, named_once};
use super::read::read_season;
use super::season::{Block, Program, SetTime};

/// Where each time block of the regular day is in the special day, by name and times.
type Places<'a> = HashMap<(&'a str, Clock, Clock), usize>;

/// Answers null when no program has time blocks: the special day starts empty. Otherwise:
/// - `program`: whose day it starts from, the first program that has time blocks;
/// - `day`: `{ blocks, groups, items, rows }`, the blocks with ids of the special day's own ("b1"),
///   a row for every group of the camp, and each fixed or recurring activity that happens the same
///   way every day of every week;
/// - `broughtIn`, and what was left out and why: `notEveryDay`, `notEveryWeek`, `otherTimes` (in
///   blocks this day doesn't have, another program's or none: SPECIAL-2.10), each `{ kind, id }`;
///   and `slotTaken`, `{ kind, id, group }`.
pub fn start_special_day(request: &Value) -> Result<Value, Failure> {
    let season = read_season(request)?;
    let Some(program) = season.programs.iter().find(|p| !p.blocks.is_empty()) else {
        return Ok(Value::Null);
    };
    let groups = season.camp_groups();
    let row_of: HashMap<&str, usize> = groups
        .iter()
        .enumerate()
        .map(|(row, group)| (group.id.as_str(), row))
        .collect();
    let mut places = Places::new();
    let mut blocks = program.blocks.clone();
    for (at, block) in program.blocks.iter().enumerate() {
        places.entry(key(block)).or_insert(at);
    }
    for (at, block) in blocks.iter_mut().enumerate() {
        block.id = format!("b{}", at + 1);
    }
    let mut grid = Grid::open(groups.len(), blocks.len());
    let (mut not_every_day, mut not_every_week) = (Vec::new(), Vec::new());
    let (mut other_times, mut slot_taken) = (Vec::new(), Vec::new());
    for set_time in &season.set_times {
        let Some(theirs) = season.programs.get(set_time.program) else {
            continue;
        };
        // An early day (CORE-3.7) is not every day: it comes in where it always is.
        let span = set_time.span(theirs);
        // SPECIAL-2.10: a time block that is another program's, or none, is one this day doesn't
        // have: said, never skipped.
        if span.is_empty() {
            other_times.push(&set_time.item);
            continue;
        }
        let item = &set_time.item;
        if !every_day(set_time, theirs) {
            not_every_day.push(item);
        } else if !season.weeks.iter().all(|week| week.runs(set_time)) {
            not_every_week.push(item);
        } else if let Some(first) = place_of(theirs, span.clone(), &places) {
            // From a block's place in its own program's day to its place in this one.
            let here = |b: usize| (b + first).saturating_sub(span.start);
            let runs = theirs
                .groups
                .iter()
                .filter(|group| set_time.who.covers(group))
                .filter_map(|group| {
                    let row = *row_of.get(group.id.as_str())?;
                    Some((row, group.part_of(&theirs.blocks, span.clone())))
                })
                .filter(|(_, part)| !part.is_empty())
                .map(|(row, part)| (row, here(part.start)..here(part.end)));
            for row in grid.place(item, runs) {
                slot_taken.push(json!({
                    "kind": item.kind.letter(),
                    "id": item.id,
                    "group": groups.get(row).map(|g| &g.id),
                }));
            }
        } else {
            other_times.push(item);
        }
    }
    Ok(json!({
        "program": program.id,
        "day": grid.day(&blocks, &groups),
        "broughtIn": named_once(grid.items()),
        "notEveryDay": named_once(not_every_day),
        "notEveryWeek": named_once(not_every_week),
        "otherTimes": named_once(other_times),
        "slotTaken": slot_taken,
    }))
}

fn key(block: &Block) -> (&str, Clock, Clock) {
    (&block.name, block.start, block.end)
}

/// Whether it runs every day its program does (a program with no day runs nothing every day).
fn every_day(set_time: &SetTime, program: &Program) -> bool {
    let mut days = program.days.iter().peekable();
    days.peek().is_some() && days.all(|day| set_time.days.has(day))
}

/// Where the special day has a span's blocks, one right after another: its first one's place; none
/// when it doesn't have them so.
fn place_of(program: &Program, span: Range<usize>, places: &Places) -> Option<usize> {
    let mut blocks = program
        .blocks
        .get(span)?
        .iter()
        .map(|b| places.get(&key(b)));
    let first = *blocks.next()??;
    blocks
        .zip(first + 1..)
        .all(|(at, next)| at == Some(&next))
        .then_some(first)
}
