//! Reading a model onto the [`Board`]: each group, day, period, activity and place is given its id
//! here, once, and everything the board answers is worked out.

use std::collections::HashMap;

use serde_json::Value;

use super::super::ids::{Act, Day, Division, Group, Id, Period, Place};
use super::super::joined::Joined;
use super::super::ledger::{IdSet, Table};
use super::{ActRow, Board, Cut, DayRow, GroupRow, PeriodRow, PlaceRow, block_text};
use crate::js::{JsMap, text};
use crate::read::Model;
use crate::sameness::acts_as_built;
use crate::setup::{Activity, Block, list, off_key};

/// The blocks of a day whose clock times overlap (GEN-3.9: touching ones don't), as pairs of
/// places in the day, each pair both ways.
pub fn overlapping(blocks: &[Block]) -> Vec<(usize, usize)> {
    let timed: Vec<(usize, &Block, f64, f64)> = blocks
        .iter()
        .enumerate()
        .filter_map(|(i, b)| match (b.start, b.end) {
            (Some(s), Some(e)) if e > s => Some((i, b, s, e)),
            _ => None,
        })
        .collect();
    let mut pairs = Vec::new();
    for (i, x, xs, xe) in &timed {
        for (j, y, ys, ye) in &timed {
            if x.id != y.id && xs < ye && ys < xe {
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

fn texts(values: &[Value]) -> Vec<String> {
    values.iter().map(|v| text(Some(v))).collect()
}

/// The groups, days and periods as they are found.
#[derive(Default)]
struct Grid {
    groups: Vec<Value>,
    days: Vec<DayRow>,
    periods: Vec<PeriodRow>,
    period_named: HashMap<(Day, String), Period>,
}

impl Grid {
    fn read(model: &Model) -> Self {
        let mut grid = Self {
            groups: model.group_ids.clone(),
            ..Self::default()
        };
        for (number, day) in model.days.iter().enumerate() {
            let d = grid.day(number);
            let mut own = Vec::new();
            for (i, block) in day.blocks.iter().enumerate() {
                let p = grid.period(d, &block_text(block));
                if let Some(row) = grid.periods.get_mut(p.at()) {
                    row.index = Some(i);
                }
                own.push(p);
            }
            for (x, y) in overlapping(&day.blocks) {
                if let (Some(x), Some(y)) = (own.get(x), own.get(y))
                    && let Some(row) = grid.periods.get_mut(x.at())
                {
                    row.peers.push(*y);
                }
            }
            if let Some(row) = grid.days.get_mut(d.at()) {
                row.periods = own;
            }
        }
        // A day's own list of groups is written back by each one's text (`engine.js` writeDays):
        // one with no id reads "undefined".
        for day in &model.days {
            for group in list(day.frame.get("groups")) {
                if group.get("id").is_none() {
                    place_in(&mut grid.groups, &Value::from("undefined"));
                }
            }
        }
        grid
    }

    fn day(&mut self, number: usize) -> Day {
        let at = self.days.iter().position(|d| d.number == number);
        Day::new(at.unwrap_or_else(|| {
            self.days.push(DayRow {
                number,
                periods: Vec::new(),
            });
            self.days.len() - 1
        }))
    }

    fn period(&mut self, day: Day, block: &str) -> Period {
        let next = Period::new(self.periods.len());
        let p = *self
            .period_named
            .entry((day, block.to_owned()))
            .or_insert(next);
        if p == next {
            self.periods.push(PeriodRow {
                day,
                block: block.to_owned(),
                ..PeriodRow::default()
            });
        }
        p
    }

    /// How each period reads in a key: `day|block`.
    fn period_texts(&self) -> Vec<String> {
        self.periods
            .iter()
            .map(|p| {
                let day = self.days.get(p.day.at()).map_or(0, |d| d.number);
                format!("{day}|{}", p.block)
            })
            .collect()
    }

    /// Whether some cell's key could read back as another group or block than it was made of.
    fn reads_back_oddly(&self) -> bool {
        self.groups
            .iter()
            .any(|g| g.as_str().is_none_or(|g| g.contains('|')))
            || self.periods.iter().any(|p| p.block.contains('|'))
    }

    /// What every cell's key reads back as (`weekState.js` splitKey). A group or block only a key
    /// read back names joins the lists, until none does: a part between "|"s holds none itself, so
    /// there are only so many.
    fn cuts(&mut self) -> Vec<Cut> {
        loop {
            let known = (self.groups.len(), self.periods.len());
            let mut cuts = Vec::new();
            let periods = self.period_texts();
            for g in texts(&self.groups) {
                for p in &periods {
                    let key = format!("{g}|{p}");
                    let mut parts = key.split('|');
                    let group = Value::from(parts.next().unwrap_or_default());
                    let number = parts.next().and_then(|d| d.parse::<usize>().ok());
                    let block = parts.next().unwrap_or_default();
                    let day = number.map(|n| self.day(n));
                    cuts.push(Cut {
                        group: Group::new(place_in(&mut self.groups, &group)),
                        day,
                        period: self.period(day.unwrap_or(Day::new(0)), block),
                    });
                }
            }
            // A block is asked for on other days too: a key can name another day's cell.
            let blocks: Vec<String> = self.periods.iter().map(|p| p.block.clone()).collect();
            for d in 0..self.days.len() {
                for block in &blocks {
                    self.period(Day::new(d), block);
                }
            }
            if known == (self.groups.len(), self.periods.len()) {
                return cuts;
            }
        }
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
        let mut grid = Grid::read(model);
        let cuts = grid.reads_back_oddly().then(|| grid.cuts());
        let group_texts = texts(&grid.groups);
        let period_texts = grid.period_texts();

        let mut divisions = vec![Value::Null];
        let mut group_named: HashMap<String, Group> = HashMap::new();
        for (i, t) in group_texts.iter().enumerate() {
            group_named.entry(t.clone()).or_insert(Group::new(i));
        }
        let by_text: HashMap<String, &Value> = model
            .groups
            .iter()
            .map(|(id, g)| (text(Some(id)), &g.division))
            .collect();
        let mut groups: Vec<GroupRow> = grid
            .groups
            .iter()
            .zip(&group_texts)
            .map(|(id, t)| {
                let mut division = |of: Option<&Value>| {
                    Division::new(of.map_or(0, |v| place_in(&mut divisions, v)))
                };
                GroupRow {
                    id: id.clone(),
                    named: group_named.get(t).copied().unwrap_or_default(),
                    division: division(model.groups.get(id).map(|g| &g.division)),
                    named_division: division(by_text.get(t).copied()),
                    eligible: Vec::new(),
                }
            })
            .collect();

        let built = acts_as_built(model);
        let act_texts: Vec<String> = built.iter().map(|a| text(Some(&a.id))).collect();
        let act_named: HashMap<String, Act> = act_texts
            .iter()
            .enumerate()
            .map(|(i, t)| (t.clone(), Act::new(i)))
            .collect();
        let same_ids: Vec<Act> = built
            .iter()
            .map(|a| Act::new(built.iter().rposition(|x| x.id == a.id).unwrap_or(0)))
            .collect();
        let mut places: Vec<Value> = Vec::new();
        let mut acts = Vec::new();
        for (a, ((act, t), same_id)) in built.into_iter().zip(&act_texts).zip(same_ids).enumerate()
        {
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
                named: act_named.get(t).copied().unwrap_or_default(),
                same_id,
                place: (!act.location_id.is_null())
                    .then(|| Place::new(place_in(&mut places, &act.location_id))),
                length,
                groups: set_up_for,
                off,
                act,
            });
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
        let places = places
            .into_iter()
            .zip(&place_texts)
            .map(|(id, t)| PlaceRow {
                named: Place::new(place_texts.iter().position(|x| x == t).unwrap_or(0)),
                fit: model.fit.get(&id).copied(),
                id,
            })
            .collect();

        let day_acts: Vec<String> = grid
            .days
            .iter()
            .flat_map(|d| act_texts.iter().map(|a| format!("{}|{a}", d.number)))
            .collect();
        let cell_texts: Vec<String> = group_texts
            .iter()
            .flat_map(|g| period_texts.iter().map(move |p| format!("{g}|{p}")))
            .collect();
        let place_times = Joined::new(&place_texts, &period_texts);
        let act_times = Joined::new(&act_texts, &period_texts);
        Self {
            others_there: others(
                &model.other_place,
                &place_times,
                &place_texts,
                &period_texts,
            ),
            others_doing: others(&model.other_activity, &act_times, &act_texts, &period_texts),
            cells: Joined::new(&group_texts, &period_texts),
            group_acts: Joined::new(&group_texts, &act_texts),
            group_day_acts: Joined::new(&group_texts, &day_acts),
            cell_acts: Joined::new(&cell_texts, &act_texts),
            act_groups: Joined::new(&act_texts, &group_texts),
            place_times,
            act_times,
            cuts: cuts.map(|cuts| {
                let none = Cut {
                    group: Group::default(),
                    day: None,
                    period: Period::default(),
                };
                Table::new(cuts, none)
            }),
            grid_groups: model.group_ids.len(),
            week_days: model.days.len(),
            groups: Table::new(groups, GroupRow::default()),
            days: Table::new(grid.days, DayRow::default()),
            periods: Table::new(grid.periods, PeriodRow::default()),
            acts: Table::new(acts, ActRow::default()),
            places: Table::new(places, PlaceRow::default()),
            divisions: Table::new(divisions, Value::Null),
            act_named,
            group_named,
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
