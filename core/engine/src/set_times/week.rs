//! The door's `startWeek`: a program's week as setup alone fills it (`BlankWeek`).

use serde_json::{Value, json};

use crate::failure::{Failure, Problem};

use super::calendar::Date;
use super::grid::Grid;
use super::read::{id, read_season};
use super::season::{Group, Program, Season, Week};

/// Answers `{ days, notPlaced, replaced }`:
/// - `days`: each date of the week the program runs, with its time blocks, the groups at camp that
///   week, and its set times placed; every other cell Open. A day a special day replaces is laid
///   down like any other: it is what comes back when the special day is taken off.
/// - `notPlaced`: `{ kind, id, group, date }`, a set time whose slot was already taken.
/// - `replaced`: `{ date, specialDay }`, the dates a special day takes the place of, in date order.
///
/// Refused, in this order: `programNotFound`, `weekNotInSeason`, `noActivities`, `noTimeBlocks`,
/// `noGroupsAtCamp`, `noDaysInWeek`. Start a blank week asks for activities before anything of the
/// week's (`ManualDrafts.startWith`); `BlankWeek.build(programId, weekId)`, which asks for time
/// blocks first, is called only by tests.
pub fn start_week(request: &Value) -> Result<Value, Failure> {
    let program = id(request, "program")?;
    let week = id(request, "week")?;
    let season = read_season(request)?;
    let refused = |says| Failure::Refused {
        problem: Problem::of(says),
    };
    let (index, program) = season
        .programs
        .iter()
        .enumerate()
        .find(|(_, p)| p.id == program)
        .ok_or_else(|| refused("programNotFound"))?;
    let week = season
        .weeks
        .iter()
        .find(|w| w.id == week)
        .ok_or_else(|| refused("weekNotInSeason"))?;
    if !season.has_activities {
        return Err(refused("noActivities"));
    }
    if program.blocks.is_empty() {
        return Err(refused("noTimeBlocks"));
    }
    let groups: Vec<&Group> = program
        .groups
        .iter()
        .filter(|g| week.has_group(&g.id))
        .collect();
    if groups.is_empty() {
        return Err(refused("noGroupsAtCamp"));
    }
    let mut not_placed = Vec::new();
    let days: Vec<Value> = week
        .start
        .to(week.end)
        .filter(|date| program.days.has(date.weekday()))
        .map(|date| {
            let grid = lay_down(
                &season,
                (index, program),
                week,
                &groups,
                date,
                &mut not_placed,
            );
            let mut day = grid.day(&program.blocks, &groups);
            day.insert("date".to_owned(), Value::from(date.text()));
            Value::Object(day)
        })
        .collect();
    if days.is_empty() {
        return Err(refused("noDaysInWeek"));
    }
    Ok(json!({ "days": days, "notPlaced": not_placed, "replaced": replaced(&season, week) }))
}

/// One date's set times: the fixed activities, the recurring ones, then the elective sets, so an
/// elective set never takes a slot from the others (ELECT-7.1).
fn lay_down(
    season: &Season,
    (index, program): (usize, &Program),
    week: &Week,
    groups: &[&Group],
    date: Date,
    not_placed: &mut Vec<Value>,
) -> Grid {
    let day = date.weekday();
    let set_times = season
        .set_times
        .iter()
        .filter(|s| s.program == index && s.runs_on(program, day) && week.runs(s))
        .map(|s| (&s.item, &s.who, s.span_on(program, day)));
    let elective_sets = season
        .elective_sets
        .iter()
        .filter(|s| s.program == index && s.days.has(day))
        .map(|s| (&s.item, &s.who, s.span.clone()));
    let mut grid = Grid::open(groups.len(), program.blocks.len());
    for (item, who, span) in set_times.chain(elective_sets) {
        let runs = groups
            .iter()
            .enumerate()
            .filter(|(_, g)| who.covers(g))
            .map(|(row, g)| (row, g.part_of(&program.blocks, span.clone())));
        for row in grid.place(item, runs) {
            not_placed.push(json!({
                "kind": item.kind.letter(),
                "id": item.id,
                "group": groups.get(row).map(|g| &g.id),
                "date": date.text(),
            }));
        }
    }
    grid
}

/// SPECIAL-1.1: the week's dates a special day takes the place of, in date order, whether or not
/// the program runs then. It takes the first date of its weekday, so one of the week's first seven
/// (`SpecialDates.dateOf`); one on a weekday the week no longer has replaces nothing.
fn replaced(season: &Season, week: &Week) -> Vec<Value> {
    let mut found = Vec::new();
    for date in week.start.to(week.end).take(7) {
        for special in &season.special_dates {
            if special.week == week.id && special.day == date.weekday() {
                found.push(json!({ "date": date.text(), "specialDay": special.special_day }));
            }
        }
    }
    found
}
