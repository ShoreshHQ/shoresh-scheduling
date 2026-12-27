//! The door's `electiveTimes` (`ElectiveTimes` with `offer`, `ElectiveOpenness`; ELECT-4.10,
//! 5.14): where an elective set sits on a schedule's days, its elective times in the order of the
//! week, and the confirmed offerings each is open to.

use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};

use crate::camp_words::same_text;
use crate::failure::Failure;
use crate::js::compare_text;

use super::fields::{day_str, ids, list, missing, opt_int, opt_str, str_of, ticked};
use crate::order::sort_by;

struct Group<'a> {
    id: &'a str,
    division: Option<&'a str>,
    no_division: bool,
    division_order: Option<i64>,
}

#[derive(Clone, Copy)]
struct Block<'a> {
    id: Option<&'a str>,
    name: Option<&'a str>,
    start_time: Option<&'a str>,
}

struct Item<'a> {
    kind: Option<&'a str>,
    id: Option<&'a str>,
}

/// A day's schedule as the part read it: its blocks, the group on each row, the items its cells
/// name, and the cells.
struct Grid<'a> {
    blocks: Vec<Block<'a>>,
    groups: Vec<Option<&'a str>>,
    items: Vec<Item<'a>>,
    rows: Vec<Vec<&'a str>>,
}

struct Offering<'a> {
    id: &'a str,
    activity: Option<&'a str>,
    proposed: bool,
}

/// The request, read.
struct Ask<'a> {
    set: &'a str,
    /// By id; a later row of an id replaces an earlier one (an Apex map).
    groups: HashMap<&'a str, Group<'a>>,
    /// Each day that has a grid (a day whose grid couldn't be read is left out).
    days: Vec<(&'a str, Grid<'a>)>,
    openness: Openness<'a>,
    offerings: Vec<Offering<'a>>,
}

fn read(request: &Value) -> Result<Ask<'_>, Failure> {
    let set = str_of(request.get("electiveSet"), "electiveSet")?;
    let mut groups = HashMap::new();
    for g in list(request, "groups")? {
        let id = str_of(g.get("id"), "groups")?;
        let group = Group {
            id,
            division: opt_str(g.get("division"), "groups")?,
            no_division: ticked(g.get("noDivision"), "groups")?,
            division_order: opt_int(g.get("divisionOrder"), "groups")?,
        };
        groups.insert(id, group);
    }
    let mut days = Vec::new();
    for d in list(request, "days")? {
        let day = day_str(d.get("day"), "days")?;
        match d.get("grid") {
            None | Some(Value::Null) => {}
            Some(g) if g.is_object() => days.push((day, read_grid(g)?)),
            Some(_) => return Err(missing("days")),
        }
    }
    let openness = Openness::read(
        list(request, "eligibility")?,
        ids(request.get("closed"), "closed")?,
    )?;
    let mut offerings = Vec::new();
    for o in list(request, "offerings")? {
        offerings.push(Offering {
            id: str_of(o.get("id"), "offerings")?,
            activity: opt_str(o.get("activity"), "offerings")?,
            proposed: ticked(o.get("proposed"), "offerings")?,
        });
    }
    Ok(Ask {
        set,
        groups,
        days,
        openness,
        offerings,
    })
}

fn read_grid(grid: &Value) -> Result<Grid<'_>, Failure> {
    let field = |name: &'static str| {
        grid.get(name)
            .and_then(Value::as_array)
            .ok_or_else(|| missing("days"))
    };
    let blocks = field("blocks")?
        .iter()
        .map(|b| {
            Ok(Block {
                id: opt_str(b.get("id"), "days")?,
                name: opt_str(b.get("name"), "days")?,
                start_time: opt_str(b.get("startTime"), "days")?,
            })
        })
        .collect::<Result<_, Failure>>()?;
    let groups = field("groups")?
        .iter()
        .map(|g| opt_str(Some(g), "days"))
        .collect::<Result<_, Failure>>()?;
    let items = field("items")?
        .iter()
        .map(|i| {
            Ok(Item {
                kind: opt_str(i.get("kind"), "days")?,
                id: opt_str(i.get("id"), "days")?,
            })
        })
        .collect::<Result<_, Failure>>()?;
    let rows = field("rows")?
        .iter()
        .map(|r| {
            r.as_array()
                .ok_or_else(|| missing("days"))?
                .iter()
                .map(|c| str_of(Some(c), "days"))
                .collect::<Result<_, Failure>>()
        })
        .collect::<Result<_, Failure>>()?;
    Ok(Grid {
        blocks,
        groups,
        items,
        rows,
    })
}

/// An eligibility row: the division and the bunk it names.
type Row<'a> = (Option<&'a str>, Option<&'a str>);

/// Who can take an activity at a time: its eligibility rows (division, bunk), none meaning
/// everyone; open when a row names the time's division or one of its bunks.
struct Openness<'a> {
    rows: HashMap<Option<&'a str>, Vec<Row<'a>>>,
    /// Activities closed in the run's week (ELECT-4.13): offered at no time.
    closed: HashSet<Option<&'a str>>,
}

impl<'a> Openness<'a> {
    fn read(rows: &'a [Value], closed: Vec<Option<&'a str>>) -> Result<Self, Failure> {
        let mut by_activity: HashMap<_, Vec<_>> = HashMap::new();
        for row in rows {
            by_activity
                .entry(opt_str(row.get("activity"), "eligibility")?)
                .or_default()
                .push((
                    opt_str(row.get("division"), "eligibility")?,
                    opt_str(row.get("group"), "eligibility")?,
                ));
        }
        Ok(Self {
            rows: by_activity,
            closed: closed.into_iter().collect(),
        })
    }

    fn open_at(&self, activity: Option<&str>, at: &Time) -> bool {
        if self.closed.contains(&activity) {
            return false;
        }
        let Some(rows) = self.rows.get(&activity) else {
            return true;
        };
        rows.iter().any(|(division, group)| {
            (division.is_some() && *division == at.division_id)
                || group.is_some_and(|g| at.group_ids.contains(&g))
        })
    }
}

/// One elective time (`ElectivePeriod`): a day, a time block and a division where the set sits,
/// the bunks there, and the offerings open to it.
struct Time<'a> {
    key: String,
    day: &'a str,
    block: Block<'a>,
    block_order: usize,
    division_id: Option<&'a str>,
    division_order: i64,
    group_ids: Vec<&'a str>,
    offering_ids: Vec<&'a str>,
}

/// "2027-07-06|<block>|<division>": an elective time's key (`ElectiveTimes.keyOf`).
fn key_of(day: &str, block: Option<&str>, division: Option<&str>) -> String {
    format!(
        "{}|{}",
        super::fields::slot_of(day, block),
        super::fields::or_null(division)
    )
}

/// The item a cell's number names ("1" is the first), or None (`ScheduleGridCells.itemOf`).
fn item_of<'g>(items: &'g [Item<'g>], cell: &str) -> Option<&'g Item<'g>> {
    if cell.trim().is_empty() || cell.len() > 9 || !cell.bytes().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let index = cell.parse::<usize>().ok()?.checked_sub(1)?;
    items.get(index)
}

impl Grid<'_> {
    /// The cell at a row and block, "" when there is none (`ScheduleGridCells.cellAt`).
    fn cell_at(&self, g: usize, b: usize) -> &str {
        self.rows
            .get(g)
            .and_then(|r| r.get(b))
            .copied()
            .unwrap_or("")
    }

    /// The item a cell holds, following carry-ons back (`ScheduleGridCells.itemAt`).
    fn item_at(&self, g: usize, b: usize) -> Option<&Item<'_>> {
        let mut at = b;
        while at > 0 && self.cell_at(g, at) == "^" {
            at -= 1;
        }
        item_of(&self.items, self.cell_at(g, at))
    }
}

/// The order of the week: by day, then block order, then division order, then division id as
/// Apex writes it, by code unit; a time with no division after the divisions it ties with
/// (`ElectiveTimes.PeriodOrder`; register 111).
fn week_order(a: &Time, b: &Time) -> Ordering {
    a.day
        .cmp(b.day)
        .then(a.block_order.cmp(&b.block_order))
        .then(a.division_order.cmp(&b.division_order))
        .then_with(|| match (a.division_id, b.division_id) {
            (Some(x), Some(y)) => compare_text(x, y),
            (x, y) => x.is_none().cmp(&y.is_none()),
        })
}

/// One time per day, time block and division where the set sits (bunks in No division sharing
/// one, ELECT-4.10), in the order of the week; and every cell holding the set with the time it
/// takes (ELECT-5.14), sorted, as the fingerprint hashes them.
fn place<'a>(ask: &Ask<'a>) -> (Vec<Time<'a>>, Vec<String>) {
    let mut times: Vec<Time> = Vec::new();
    let mut by_key: HashMap<String, usize> = HashMap::new();
    let mut cells = Vec::new();
    for &(day, ref grid) in &ask.days {
        for (g, group_id) in grid.groups.iter().enumerate() {
            let Some(group) = group_id.and_then(|id| ask.groups.get(id)) else {
                continue;
            };
            for (b, block) in grid.blocks.iter().enumerate() {
                let holds_set = grid.item_at(g, b).is_some_and(|item| {
                    item.kind.is_some_and(|k| same_text(k, "E"))
                        && item.id.is_some_and(|id| same_text(id, ask.set))
                });
                if !holds_set {
                    continue;
                }
                // ELECT-4.10: bunks in No division share one session, with no division (a bunk
                // of no division has none either way).
                let shared = group.no_division;
                let division_id = if shared { None } else { group.division };
                let key = key_of(day, block.id, division_id);
                cells.push(format!("{key}|{}", group.id));
                let at = *by_key.entry(key).or_insert_with_key(|key| {
                    times.push(Time {
                        key: key.clone(),
                        day,
                        block: *block,
                        block_order: b,
                        division_id,
                        division_order: match group.division {
                            Some(_) if !shared => group.division_order.unwrap_or(0),
                            _ => 0,
                        },
                        group_ids: Vec::new(),
                        offering_ids: Vec::new(),
                    });
                    times.len() - 1
                });
                if let Some(time) = times.get_mut(at) {
                    time.group_ids.push(group.id);
                }
            }
        }
    }
    sort_by(&mut times, week_order);
    sort_by(&mut cells, |a, b| compare_text(a, b));
    (times, cells)
}

/// The confirmed offerings open at each time, in the order given.
fn offer<'a>(ask: &Ask<'a>, times: &mut [Time<'a>]) {
    for at in times {
        for o in &ask.offerings {
            if !o.proposed && ask.openness.open_at(o.activity, at) {
                at.offering_ids.push(o.id);
            }
        }
    }
}

fn write(times: &[Time], cells: &[String]) -> Value {
    let times: Vec<Value> = times
        .iter()
        .map(|t| {
            json!({
                "key": t.key,
                "day": t.day,
                "blockId": t.block.id,
                "blockName": t.block.name,
                "startTime": t.block.start_time,
                "blockOrder": t.block_order,
                "divisionId": t.division_id,
                "divisionOrder": t.division_order,
                "groupIds": t.group_ids,
                "offeringIds": t.offering_ids,
            })
        })
        .collect();
    json!({ "times": times, "cells": cells })
}

/// The door's `electiveTimes`: answers `{ times, cells }`.
pub fn elective_times(request: &Value) -> Result<Value, Failure> {
    let ask = read(request)?;
    let (mut times, cells) = place(&ask);
    offer(&ask, &mut times);
    Ok(write(&times, &cells))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cell_number_names_an_item_from_1() {
        let items = [Item {
            kind: Some("E"),
            id: Some("s"),
        }];
        assert!(item_of(&items, "1").is_some());
        for cell in ["0", "2", "", " ", "+1", "1234567890", "x"] {
            assert!(item_of(&items, cell).is_none(), "{cell}");
        }
    }
}
