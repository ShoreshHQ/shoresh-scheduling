//! Reading a model onto the [`Board`]: each group, day, period, activity and place is given its id
//! here, once, and everything the board answers is worked out.

use std::collections::HashMap;

use serde_json::Value;

use super::super::ids::{Act, Day, Division, Group, Id, Period, Place};
use super::super::joined::Joined;
use super::super::ledger::{IdSet, Table};
use super::{ActRow, Board, GroupRow, PeriodRow, PlaceRow};
use crate::js::{JsMap, text};
use crate::read::Model;
use crate::sameness::acts_as_built;
use crate::setup::{Activity, Block, off_key};

/// The blocks of a day whose clock times overlap (GEN-3.9: touching ones don't), as pairs of
/// places in the day, each pair both ways.
pub fn overlapping(blocks: &[Block]) -> Vec<(usize, usize)> {
    let timed: Vec<(usize, f64, f64)> = blocks
        .iter()
        .enumerate()
        .filter_map(|(i, b)| match (b.start, b.end) {
            (Some(s), Some(e)) if e > s => Some((i, s, e)),
            _ => None,
        })
        .collect();
    let mut pairs = Vec::new();
    for (i, xs, xe) in &timed {
        for (j, ys, ye) in &timed {
            if i != j && xs < ye && ys < xe {
                pairs.push((*i, *j));
            }
        }
    }
    pairs
}

/// Where the value is in the list, added at its end if it isn't.
fn place_in(list: &mut Vec<Value>, value: &Value) -> usize {
    list.iter().position(|v| v == value).unwrap_or_else(|| {
        list.push(value.clone());
        list.len() - 1
    })
}

/// The number of each thing, by its id's text.
fn named<K: Id>(texts: Vec<String>) -> HashMap<String, K> {
    let numbered = texts.into_iter().enumerate();
    numbered.map(|(i, t)| (t, K::new(i))).collect()
}

fn texts(values: &[Value]) -> Vec<String> {
    values.iter().map(|v| text(Some(v))).collect()
}

/// The days and periods as they are found.
#[derive(Default)]
struct Grid {
    days: Vec<Vec<Period>>,
    periods: Vec<PeriodRow>,
    period_named: HashMap<(Day, String), Period>,
}

impl Grid {
    fn read(model: &Model) -> Self {
        let mut grid = Self::default();
        for (d, day) in model.days.iter().enumerate() {
            let d = Day::new(d);
            let first = grid.periods.len();
            for (index, block) in day.blocks.iter().enumerate() {
                let (p, block) = (Period::new(first + index), text(Some(&block.key())));
                grid.period_named.insert((d, block.clone()), p);
                grid.periods.push(PeriodRow {
                    day: d,
                    block,
                    index,
                    peers: Vec::new(),
                });
            }
            for (x, y) in overlapping(&day.blocks) {
                if let Some(row) = grid.periods.get_mut(first + x) {
                    row.peers.push(Period::new(first + y));
                }
            }
            grid.days
                .push((first..grid.periods.len()).map(Period::new).collect());
        }
        grid
    }

    /// How each period reads in a key: `day|block`.
    fn period_texts(&self) -> Vec<String> {
        let periods = self.periods.iter();
        periods
            .map(|p| format!("{}|{}", p.day.at(), p.block))
            .collect()
    }
}

/// The value the model has for each key a pair makes, 0 where it has none.
fn others<L: Id, R: Id, K: Id>(
    counts: &JsMap<f64>,
    keys: &Joined<L, R, K>,
    left: &[String],
    right: &[String],
) -> Table<K, f64> {
    let mut table = Table::filled(keys.len(), 0.0);
    if counts.is_empty() {
        return table;
    }
    for (l, lt) in left.iter().enumerate() {
        for (r, rt) in right.iter().enumerate() {
            let there = counts.get(&Value::from(format!("{lt}|{rt}")));
            if let (Some(n), Some(row)) = (there, table.get_mut(keys.of(L::new(l), R::new(r)))) {
                *row = *n;
            }
        }
    }
    table
}

impl Board {
    /// The board of a model step 1 read.
    pub fn new(model: &Model) -> Self {
        let grid = Grid::read(model);
        let group_texts = texts(&model.group_ids);
        let period_texts = grid.period_texts();

        let mut divisions = vec![Value::Null];
        let mut groups: Vec<GroupRow> = model
            .group_ids
            .iter()
            .map(|id| {
                let own = model.groups.get(id).map(|g| &g.division);
                GroupRow {
                    id: id.clone(),
                    division: Division::new(own.map_or(0, |v| place_in(&mut divisions, v))),
                    eligible: Vec::new(),
                    minimums: Vec::new(),
                }
            })
            .collect();

        let built = acts_as_built(model);
        let act_texts: Vec<String> = built.iter().map(|a| text(Some(&a.id))).collect();
        let mut places: Vec<Value> = Vec::new();
        let mut acts = Vec::new();
        for (a, (act, t)) in built.into_iter().zip(&act_texts).enumerate() {
            let mut set_up_for = IdSet::default();
            let who = model.eligibility.get(&act.id);
            for (g, row) in groups.iter_mut().enumerate() {
                if who.is_some_and(|who| who.contains(&row.id)) {
                    set_up_for.insert(Group::new(g));
                    row.eligible.push(Act::new(a));
                }
            }
            let off = Self::off_periods(model, &grid, &act);
            #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
            let length = act.span as usize;
            acts.push(ActRow {
                text: t.clone(),
                place: (!act.location_id.is_null())
                    .then(|| Place::new(place_in(&mut places, &act.location_id))),
                length,
                groups: set_up_for,
                off,
                act,
            });
        }
        let acts = Table::new(acts, ActRow::default());
        let group_acts = Joined::new(groups.len(), act_texts.len());
        for (g, row) in groups.iter_mut().enumerate() {
            let own = row.eligible.iter();
            let own = own.map(|&a| (group_acts.of(Group::new(g), a), acts.get(a).act.min));
            row.minimums = own.filter(|(_, min)| *min > 0.0).collect();
        }
        let kept_places = model
            .set_time_location
            .values()
            .chain(model.every_activity.values())
            .chain(
                model
                    .elective_places
                    .values()
                    .flatten()
                    .map(|p| &p.location_id),
            );
        for id in kept_places.filter(|id| !id.is_null()) {
            place_in(&mut places, id);
        }
        let place_texts = texts(&places);
        let first_read = |t: &String| place_texts.iter().position(|x| x == t).unwrap_or(0);
        let places = places
            .into_iter()
            .zip(&place_texts)
            .map(|(id, t)| PlaceRow {
                fit: model.fit.get(&id).copied(),
                counted_as: Place::new(first_read(t)),
                id,
            })
            .collect();

        let (group_count, act_count) = (groups.len(), act_texts.len());
        let cells = Joined::new(group_count, period_texts.len());
        let place_times = Joined::new(place_texts.len(), period_texts.len());
        let act_times = Joined::new(act_count, period_texts.len());
        Self {
            others_there: others(
                &model.other_place,
                &place_times,
                &place_texts,
                &period_texts,
            ),
            others_doing: others(&model.other_activity, &act_times, &act_texts, &period_texts),
            group_acts,
            group_day_acts: Joined::new(group_count, grid.days.len() * act_count),
            cell_acts: Joined::new(cells.len(), act_count),
            cells,
            act_groups: Joined::new(act_count, group_count),
            place_times,
            act_times,
            groups: Table::new(groups, GroupRow::default()),
            days: Table::new(grid.days, Vec::new()),
            periods: Table::new(grid.periods, PeriodRow::default()),
            acts,
            places: Table::new(places, PlaceRow::default()),
            divisions: Table::new(divisions, Value::Null),
            act_named: named(act_texts),
            group_named: named(group_texts),
            period_named: grid.period_named,
        }
    }

    /// GEN-3.14: the periods whose box When it runs leaves out.
    fn off_periods(model: &Model, grid: &Grid, act: &Activity) -> IdSet<Period> {
        if act.off.is_empty() {
            return IdSet::default();
        }
        let left_out = |p: &PeriodRow| {
            let weekday = model.days.get(p.day.at()).and_then(|d| d.weekday);
            weekday.is_some_and(|w| act.off.contains(&off_key(&p.block, w)))
        };
        grid.periods
            .iter()
            .enumerate()
            .filter(|(_, p)| left_out(p))
            .map(|(i, _)| Period::new(i))
            .collect()
    }
}
