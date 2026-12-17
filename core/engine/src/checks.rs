//! What a build reads of a finished week's checks (`checks.js` checkWeek, with `engine.js`
//! checkModel): which rules each placement bends, each group and activity short of its weekly
//! minimum, and the cells filled of the cells to fill. Two builds of one Generate are weighed on
//! these (`engine.js` worse, GEN-8.4; `weekFloor.js` fuller, GEN-8.22). Only the counts are
//! ported: the dots' words, the spread, overlapping, leading and walking lines come with the
//! week cases.
//!
//! What is counted is each rule's set of dotted placements, so a sum over them is checkWeek's
//! `bends` counted rule by rule (a placement dotted twice for one rule is one bend, as `bends`
//! keeps a rule once per placement). For the weekly limit, which sessions carry the dot (the
//! latest, an unlocked one first) never changes how many do: `extra` of them, or every one a
//! build made at a limit of 0.

use serde_json::Value;

use crate::at_camp::at_camp;
use crate::cell::{CARRIES_ON, owner};
use crate::grid::{identity, read_row};
use crate::js::{JsMap, Ledger, or_zero, text, truthy};
use crate::kept::lock_key;
use crate::read::Model;
use crate::setup::{Activity, list, minutes, weekday_of};
use crate::week_rules::{rule, why};
use crate::week_state::WeekState;

/// A placement on the week's grid (`checks.js` placementsOf).
#[derive(Debug, Clone)]
pub struct Placement {
    /// Its day's index among the days checked.
    pub d: usize,
    /// Its group's id, as the day has it.
    pub group_id: Value,
    /// The time block it starts in, and how many it runs.
    pub first: usize,
    /// How many time blocks it runs.
    pub length: usize,
    /// Its kind ("A", "F", ...) and id, as the cell names them.
    pub kind: String,
    /// Its id (or name), as the cell names it.
    pub id: String,
    /// "date|groupId|firstBlockId".
    pub key: String,
}

/// What checkWeek is given about the camp (`engine.js` checkModel).
pub struct CheckModel<'a> {
    model: &'a Model,
    parts: &'a JsMap<Value>,
    /// The placements the build kept as the director's (head keys).
    locked: Vec<String>,
}

impl<'a> CheckModel<'a> {
    /// checkModel(input, model, state): the kept placements are the state's kept activities.
    pub fn new(model: &'a Model, parts: &'a JsMap<Value>, state: &WeekState) -> Self {
        let mut locked = Vec::new();
        for (k, (item, head)) in state.kept_cells.iter() {
            if *head && item.get("kind").and_then(Value::as_str) == Some("A") {
                let mut it = k.split('|');
                let (Some(g), Some(d), Some(b)) = (it.next(), it.next(), it.next()) else {
                    continue;
                };
                let date = d
                    .parse::<usize>()
                    .ok()
                    .and_then(|d| model.days.get(d))
                    .map_or_else(|| "undefined".to_owned(), |day| text(Some(&day.date)));
                let key = format!("{date}|{g}|{b}");
                if !locked.contains(&key) {
                    locked.push(key);
                }
            }
        }
        Self {
            model,
            parts,
            locked,
        }
    }

    fn activity(&self, id: &Value) -> Option<&Activity> {
        self.model.acts.iter().find(|a| a.id == *id)
    }

    /// Whether the activity isn't set up for the group (checkModel's notFor).
    fn not_for(&self, act_id: &Value, group_id: &Value) -> bool {
        self.model.acts.iter().any(|a| a.id == *act_id)
            && self.model.group_ids.contains(group_id)
            && !self
                .model
                .eligibility
                .get(act_id)
                .is_some_and(|set| set.contains(group_id))
    }

    /// GEN-2.6: a group in setup that isn't at camp in this block.
    pub fn is_away(&self, group_id: &Value, block_id: Option<&Value>) -> bool {
        let Some(group) = self.model.groups.get(group_id) else {
            return false;
        };
        let part = block_id
            .and_then(|b| self.parts.get(b))
            .filter(|p| truthy(Some(p)));
        !at_camp(group.availability.as_str(), part.and_then(Value::as_str))
    }

    /// A cell locked Open: not counted as one to fill.
    pub fn is_locked_open(&self, group_id: &Value, date: &Value, block_id: Option<&Value>) -> bool {
        self.model
            .locks
            .contains(&lock_key(date, group_id, block_id.unwrap_or(&Value::Null)))
    }

    fn others(&self, place: bool, id: &str, d: usize, block_id: Option<&Value>) -> f64 {
        let map = if place {
            &self.model.other_place
        } else {
            &self.model.other_activity
        };
        let b = block_id.map_or_else(|| "undefined".to_owned(), |b| text(Some(b)));
        let n = or_zero(map.get(&Value::from(format!("{id}|{d}|{b}"))).copied());
        if n.is_nan() { 0.0 } else { n }
    }
}

/// `/^E:[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/`: an elective set placed on the grid by its record.
fn placed_elective(item: &str) -> bool {
    item.strip_prefix("E:").is_some_and(|id| {
        (id.len() == 15 || id.len() == 18) && id.bytes().all(|c| c.is_ascii_alphanumeric())
    })
}

fn groups_of(day: &Value) -> &[Value] {
    list(day.get("groups"))
}

fn blocks_of(day: &Value) -> &[Value] {
    list(day.get("blocks"))
}

/// What each of group g's cells holds on a day (`grid.js` slots).
pub fn slots(day: &Value, g: usize) -> Vec<String> {
    read_row(list(day.get("rows")).get(g), day.get("items"))
        .iter()
        .map(|c| crate::grid::slot(c.as_ref()))
        .collect()
}

fn block_id(day: &Value, b: usize) -> Option<&Value> {
    blocks_of(day).get(b).and_then(|x| x.get("id"))
}

/// Every placement in the readable days (`checks.js` placementsOf).
pub fn placements_of(days: &[Value]) -> Vec<Placement> {
    let mut out = Vec::new();
    for (d, day) in days.iter().enumerate() {
        if truthy(day.get("problem")) {
            continue;
        }
        for (g, grp) in groups_of(day).iter().enumerate() {
            let row = slots(day, g);
            for (b, slot) in row.iter().enumerate() {
                if slot.is_empty() || slot.starts_with(CARRIES_ON) {
                    continue;
                }
                let carried = format!("{CARRIES_ON}{slot}");
                let mut length = 1;
                while row.get(b + length) == Some(&carried) {
                    length += 1;
                }
                let (kind, id) = slot.split_once(':').unwrap_or((slot, ""));
                let group_id = grp.get("id").cloned().unwrap_or(Value::Null);
                out.push(Placement {
                    d,
                    key: format!(
                        "{}|{}|{}",
                        text(day.get("dateValue")),
                        text(grp.get("id")),
                        text(block_id(day, b))
                    ),
                    group_id,
                    first: b,
                    length,
                    kind: kind.to_owned(),
                    id: id.to_owned(),
                });
            }
        }
    }
    out
}

/// A cell the week's filled count counts (`checks.js` countedCells).
pub struct Counted<'d> {
    /// Its day.
    pub day: &'d Value,
    /// Its group.
    pub group_id: Value,
    /// Its time block's index.
    pub b: usize,
    /// What it holds ("" Open).
    pub item: String,
}

/// Each cell the week counts, in order: at camp, not a fixed or recurring activity, special,
/// trip or placed elective, and not locked Open (`checks.js` countedCells, with no setup cells).
pub fn counted_cells<'d>(cx: &CheckModel, days: &'d [Value]) -> Vec<Counted<'d>> {
    let mut out = Vec::new();
    for day in days {
        if truthy(day.get("problem")) {
            continue;
        }
        let date = day.get("dateValue").cloned().unwrap_or(Value::Null);
        for (g, grp) in groups_of(day).iter().enumerate() {
            let group_id = grp.get("id").cloned().unwrap_or(Value::Null);
            for (b, slot) in slots(day, g).iter().enumerate() {
                let item = owner(slot);
                let block = block_id(day, b);
                if cx.is_away(&group_id, block)
                    || crate::cell::set_time(item)
                    || item.starts_with("S:")
                    || item.starts_with("D:")
                    || item.starts_with("T:")
                    || placed_elective(item)
                    || (item.is_empty() && cx.is_locked_open(&group_id, &date, block))
                {
                    continue;
                }
                out.push(Counted {
                    day,
                    group_id: group_id.clone(),
                    b,
                    item: item.to_owned(),
                });
            }
        }
    }
    out
}

/// What a build weighs of a checked week.
#[derive(Debug, Clone, Default)]
pub struct Checked {
    /// Each rule's dotted placements (keys), the rules in the order they give way.
    pub bends: Vec<(&'static str, Vec<String>)>,
    /// Each group and activity short of its weekly minimum: (group, activity, missing).
    pub still_needed_by: Vec<(Value, Value, f64)>,
    /// Cells filled, of the cells to fill.
    pub filled: usize,
}

impl Checked {
    /// Every bend the week's dots name (`engine.js` bendCount).
    pub fn bend_count(&self) -> usize {
        self.bends.iter().map(|(_, keys)| keys.len()).sum()
    }

    /// The bends of one rule.
    pub fn bends_of(&self, r: &str) -> usize {
        self.bends
            .iter()
            .filter(|(x, _)| *x == r)
            .map(|(_, keys)| keys.len())
            .sum()
    }
}

/// `engine.js` worse: a leaves more lines still needed, or as many with more bends.
pub fn worse(a: &Checked, b: &Checked) -> bool {
    if a.still_needed_by.len() != b.still_needed_by.len() {
        return a.still_needed_by.len() > b.still_needed_by.len();
    }
    a.bend_count() > b.bend_count()
}

struct Ctx<'a> {
    cx: &'a CheckModel<'a>,
    days: &'a [Value],
    placements: Vec<Placement>,
    /// "d|b" and the placements there, in the order met.
    occupancy: Vec<((usize, usize), Vec<usize>)>,
}

impl Ctx<'_> {
    fn p(&self, i: usize) -> Option<&Placement> {
        self.placements.get(i)
    }
    fn is_activity(&self, i: usize) -> bool {
        self.p(i).is_some_and(|p| p.kind == "A")
    }
    fn is_elective(&self, i: usize) -> bool {
        self.p(i)
            .is_some_and(|p| placed_elective(&format!("{}:{}", p.kind, p.id)))
    }
    fn act(&self, i: usize) -> Option<&Activity> {
        let p = self.p(i).filter(|p| p.kind == "A")?;
        self.cx.activity(&Value::from(p.id.clone()))
    }
    fn others(&self, place: bool, id: &str, (d, b): (usize, usize)) -> f64 {
        let block = self.days.get(d).and_then(|day| block_id(day, b));
        self.cx.others(place, id, d, block)
    }
    fn has_location(&self, id: &Value) -> bool {
        self.cx.model.fit.has(id)
    }
    /// Where a placement takes place, if it is a place the camp has set up (placeOf).
    fn place_of(&self, i: usize) -> Option<Value> {
        let p = self.p(i)?;
        let id = Value::from(p.id.clone());
        let at = match p.kind.as_str() {
            "A" => self
                .cx
                .activity(&id)
                .map(|a| a.location_id.clone())
                .or_else(|| self.cx.model.every_activity.get(&id).cloned()),
            "F" | "R" => self.cx.model.set_time_location.get(&id).cloned(),
            _ => None,
        }?;
        (truthy(Some(&at)) && self.has_location(&at)).then_some(at)
    }
    /// The placements at each place in one time block (byPlace).
    fn by_place(&self, here: &[usize]) -> Vec<(Value, Vec<usize>)> {
        let mut places: Vec<(Value, Vec<usize>)> = Vec::new();
        let mut add = |loc: Value, i: usize| match places.iter_mut().find(|(l, _)| *l == loc) {
            Some((_, list)) => list.push(i),
            None => places.push((loc, vec![i])),
        };
        for &i in here {
            if let Some(loc) = self.place_of(i) {
                add(loc, i);
            }
        }
        for &i in here.iter().filter(|&&i| self.is_elective(i)) {
            let mut seen: Vec<&Value> = Vec::new();
            for place in self.elective_places(i) {
                if !seen.contains(&&place.location_id) {
                    seen.push(&place.location_id);
                }
            }
            for loc in seen {
                if self.has_location(loc) {
                    add(loc.clone(), i);
                }
            }
        }
        places
    }
    fn elective_places(&self, i: usize) -> &[crate::check_inputs::ElectivePlace] {
        self.p(i)
            .and_then(|p| {
                self.cx
                    .model
                    .elective_places
                    .get(&Value::from(p.id.clone()))
            })
            .map_or(&[], Vec::as_slice)
    }
    /// How many groups are at a place (groupsThere): an elective session once.
    fn groups_there(&self, list: &[usize], loc: &Value) -> f64 {
        let mut sessions: Vec<String> = Vec::new();
        let mut placed = 0.0;
        for &i in list {
            if !self.is_elective(i) {
                placed += 1.0;
                continue;
            }
            let Some(p) = self.p(i) else { continue };
            for place in self.elective_places(i) {
                let session = place.session_of(&p.group_id);
                if place.location_id == *loc && !session.is_null() {
                    let s = format!(
                        "{}|{}|{}",
                        p.id,
                        text(Some(&place.activity_id)),
                        text(Some(&session))
                    );
                    if !sessions.contains(&s) {
                        sessions.push(s);
                    }
                }
            }
        }
        // A count of groups: small, so exactly a float.
        #[allow(clippy::cast_precision_loss)]
        let n = sessions.len() as f64;
        placed + n
    }
    fn room_activity(&self, id: &str, at: (usize, usize), here: &[usize]) -> f64 {
        // A count of placements: small, so exactly a float.
        #[allow(clippy::cast_precision_loss)]
        let n = here
            .iter()
            .filter(|&&i| self.is_activity(i) && self.p(i).is_some_and(|p| p.id == id))
            .count() as f64;
        n + self.others(false, id, at)
    }
    fn room_place(&self, loc: &Value, at: (usize, usize), here: &[usize]) -> f64 {
        let list = self
            .by_place(here)
            .into_iter()
            .find(|(l, _)| l == loc)
            .map(|(_, l)| l)
            .unwrap_or_default();
        self.groups_there(&list, loc) + self.others(true, &text(Some(loc)), at)
    }
    fn division(&self, i: usize) -> Value {
        self.p(i)
            .and_then(|p| self.cx.model.groups.get(&p.group_id))
            .map(|g| g.division.clone())
            .filter(|v| truthy(Some(v)))
            .unwrap_or(Value::Null)
    }
    fn key(&self, i: usize) -> String {
        self.p(i).map(|p| p.key.clone()).unwrap_or_default()
    }
}

fn add(keys: &mut Vec<String>, k: String) {
    if !keys.contains(&k) {
        keys.push(k);
    }
}

/// Placements by a key, in the order met (groupBy).
fn group_by<K: PartialEq>(items: impl Iterator<Item = (K, usize)>) -> Vec<(K, Vec<usize>)> {
    let mut out: Vec<(K, Vec<usize>)> = Vec::new();
    for (k, i) in items {
        match out.iter_mut().find(|(x, _)| *x == k) {
            Some((_, list)) => list.push(i),
            None => out.push((k, vec![i])),
        }
    }
    out
}

fn weekly_max(c: &Ctx) -> Vec<String> {
    let mut keys = Vec::new();
    let acts = (0..c.placements.len())
        .filter(|&i| c.is_activity(i))
        .filter_map(|i| {
            c.p(i)
                .map(|p| (format!("{}|{}", text(Some(&p.group_id)), p.id), i))
        });
    for (_, list) in group_by(acts) {
        let Some(act) = list.first().and_then(|&i| c.act(i)) else {
            continue;
        };
        let locked = |i: &usize| c.cx.locked.contains(&c.key(*i));
        match act.max {
            // LOCK-4.12: at a limit of 0, a placement the director made is never over.
            Some(0.0) => list
                .iter()
                .filter(|i| !locked(i))
                .for_each(|&i| add(&mut keys, c.key(i))),
            // The sessions past the limit, the latest unlocked ones first (see the module).
            Some(m) => {
                // A count of placements: small, so exactly a float.
                #[allow(clippy::cast_precision_loss)]
                let n = list.len() as f64;
                if n > m {
                    let mut ordered = list.clone();
                    ordered.sort_by(|a, b| in_week_order(c, *a, *b));
                    let (unlocked, held): (Vec<usize>, Vec<usize>) =
                        ordered.into_iter().partition(|i| !locked(i));
                    let extra = n - m;
                    // Whole numbers here unless max is a fraction: JS slice cuts it.
                    let from_unlocked = crate::js::min(extra, unlocked.len() as f64);
                    let from_locked = crate::js::max(0.0, extra - unlocked.len() as f64);
                    let tail = |v: &[usize], k: f64| -> Vec<usize> {
                        let start = crate::js::slice_end(v.len() as f64 - k, v.len());
                        v.get(start..).map(<[usize]>::to_vec).unwrap_or_default()
                    };
                    for i in tail(&unlocked, from_unlocked)
                        .into_iter()
                        .chain(tail(&held, from_locked))
                    {
                        add(&mut keys, c.key(i));
                    }
                }
            }
            None => {}
        }
    }
    keys
}

/// Placements in the order they happen (inWeekOrder).
fn in_week_order(c: &Ctx, a: usize, b: usize) -> std::cmp::Ordering {
    use crate::js::{compare_by, compare_text};
    let (Some(pa), Some(pb)) = (c.p(a), c.p(b)) else {
        return std::cmp::Ordering::Equal;
    };
    let day = |p: &Placement| c.days.get(p.d);
    let date = |p: &Placement| text(day(p).and_then(|d| d.get("dateValue")));
    let block = |p: &Placement| day(p).and_then(|d| blocks_of(d).get(p.first));
    let start =
        |p: &Placement| minutes(block(p).and_then(|x| x.get("startTime"))).unwrap_or(f64::INFINITY);
    let id = |p: &Placement| text(block(p).and_then(|x| x.get("id")));
    compare_text(&date(pa), &date(pb))
        .then_with(|| {
            // Infinity - Infinity is NaN, which a sort reads as equal.
            #[allow(clippy::cast_precision_loss)]
            compare_by(&[start(pa) - start(pb), pa.first as f64 - pb.first as f64])
        })
        .then_with(|| compare_text(&id(pa), &id(pb)))
}

fn once_a_day(c: &Ctx) -> Vec<String> {
    let mut keys = Vec::new();
    let acts = (0..c.placements.len())
        .filter(|&i| c.is_activity(i))
        .filter_map(|i| {
            c.p(i)
                .map(|p| (format!("{}|{}|{}", text(Some(&p.group_id)), p.d, p.id), i))
        });
    for (_, list) in group_by(acts) {
        if list.len() > 1 {
            list.iter().for_each(|&i| add(&mut keys, c.key(i)));
        }
    }
    keys
}

fn eligibility(c: &Ctx) -> Vec<String> {
    let mut keys = Vec::new();
    for (i, p) in c.placements.iter().enumerate() {
        if c.is_activity(i) && c.cx.not_for(&Value::from(p.id.clone()), &p.group_id) {
            add(&mut keys, p.key.clone());
        }
    }
    keys
}

fn off_time(c: &Ctx) -> Vec<String> {
    let mut keys = Vec::new();
    for (i, p) in c.placements.iter().enumerate() {
        let Some(act) = c.act(i).filter(|a| !a.off.is_empty()) else {
            continue;
        };
        let Some(day) = c.days.get(p.d) else { continue };
        let weekday = weekday_of(day.get("dateValue"));
        let off = blocks_of(day)
            .iter()
            .skip(p.first)
            .take(p.length)
            .any(|block| !crate::week_search::runs_at(act, &text(block.get("id")), weekday));
        if off {
            add(&mut keys, p.key.clone());
        }
    }
    keys
}

fn groups_at_once(c: &Ctx) -> Vec<String> {
    let mut keys = Vec::new();
    for (at, here) in &c.occupancy {
        let acts = here
            .iter()
            .filter(|&&i| c.is_activity(i))
            .filter_map(|&i| c.p(i).map(|p| (p.id.clone(), i)));
        for (id, list) in group_by(acts) {
            let Some(act) = list.first().and_then(|&i| c.act(i)) else {
                continue;
            };
            let Some(at_once) = act.at_once else { continue };
            if c.room_activity(&id, *at, here) <= at_once {
                continue;
            }
            list.iter().for_each(|&i| add(&mut keys, c.key(i)));
        }
    }
    keys
}

fn same_division(c: &Ctx) -> Vec<String> {
    let mut keys = Vec::new();
    let strict = |i: usize| c.act(i).is_some_and(|a| a.same_division);
    for (at, here) in &c.occupancy {
        for (loc, list) in c.by_place(here) {
            let mut clashing: Vec<usize> = Vec::new();
            let others = c.others(true, &text(Some(&loc)), *at);
            let mut mark = |i: usize| {
                if !clashing.contains(&i) {
                    clashing.push(i);
                }
            };
            for &x in list.iter().filter(|&&x| strict(x)) {
                if others > 0.0 {
                    mark(x);
                }
                for &y in &list {
                    if y != x && c.division(y) != c.division(x) {
                        mark(x);
                        mark(y);
                    }
                }
            }
            for i in clashing.into_iter().filter(|&i| c.is_activity(i)) {
                add(&mut keys, c.key(i));
            }
        }
        let strict_acts = here
            .iter()
            .filter(|&&i| c.is_activity(i) && strict(i))
            .filter_map(|&i| c.p(i).map(|p| (p.id.clone(), i)));
        for (id, list) in group_by(strict_acts) {
            let location = list.first().and_then(|&i| c.place_of(i));
            let mut divisions: Vec<Value> = Vec::new();
            for &i in &list {
                let d = c.division(i);
                if !divisions.contains(&d) {
                    divisions.push(d);
                }
            }
            let mixed = location.is_none() && divisions.len() > 1;
            let others = c.others(false, &id, *at);
            if !mixed && !(others != 0.0) {
                continue;
            }
            list.iter().for_each(|&i| add(&mut keys, c.key(i)));
        }
    }
    keys
}

fn place_capacity(c: &Ctx) -> Vec<String> {
    let mut keys = Vec::new();
    for (at, here) in &c.occupancy {
        for (loc, list) in c.by_place(here) {
            let fit = c.cx.model.fit.get(&loc).copied().unwrap_or(f64::NAN);
            let movable: Vec<usize> = list.iter().copied().filter(|&i| c.is_activity(i)).collect();
            if c.room_place(&loc, *at, here) <= fit || movable.is_empty() {
                continue;
            }
            movable.iter().for_each(|&i| add(&mut keys, c.key(i)));
        }
    }
    keys
}

fn busy(c: &Ctx) -> Vec<String> {
    let mut keys = Vec::new();
    for (d, day) in c.days.iter().enumerate() {
        if truthy(day.get("problem")) {
            continue;
        }
        let times: Vec<(Option<f64>, Option<f64>)> = blocks_of(day)
            .iter()
            .map(|b| (minutes(b.get("startTime")), minutes(b.get("endTime"))))
            .collect();
        for grp in groups_of(day) {
            let gid = grp.get("id").cloned().unwrap_or(Value::Null);
            let mut holder: Vec<(usize, usize)> = Vec::new();
            for ((dd, b), here) in &c.occupancy {
                if *dd != d {
                    continue;
                }
                if let Some(&p) = here
                    .iter()
                    .find(|&&i| c.p(i).is_some_and(|p| p.group_id == gid))
                {
                    holder.retain(|(x, _)| x != b);
                    holder.push((*b, p));
                }
            }
            let held = |b: usize| holder.iter().find(|(x, _)| *x == b).map(|(_, p)| *p);
            for (b1, t1) in times.iter().enumerate() {
                for (b2, t2) in times.iter().enumerate().skip(b1 + 1) {
                    let overlap = matches!((t1, t2), ((Some(s1), Some(e1)), (Some(s2), Some(e2)))
                        if s1 < e2 && s2 < e1);
                    let (Some(p1), Some(p2)) = (held(b1), held(b2)) else {
                        continue;
                    };
                    if !overlap || p1 == p2 {
                        continue;
                    }
                    for p in [p1, p2] {
                        if c.is_activity(p) {
                            add(&mut keys, c.key(p));
                        }
                    }
                }
            }
        }
    }
    keys
}

/// Each group and activity short of its weekly minimum (stillToPlace's stillNeededBy).
fn still_needed(c: &Ctx) -> Vec<(Value, Value, f64)> {
    let mut groups: Vec<Value> = Vec::new();
    for day in c.days {
        for grp in groups_of(day) {
            let id = grp.get("id").cloned().unwrap_or(Value::Null);
            if !groups.contains(&id) {
                groups.push(id);
            }
        }
    }
    let mut acts: Vec<&Activity> = c.cx.model.acts.iter().collect();
    acts.sort_by(|a, b| {
        let v = |a: &Activity| {
            a.sort_order
                .as_f64()
                .filter(|x| x.is_finite())
                .unwrap_or(f64::INFINITY)
        };
        crate::js::compare_by(&[v(a) - v(b)])
            .then_with(|| crate::js::compare_text(&text(Some(&a.id)), &text(Some(&b.id))))
    });
    let mut out = Vec::new();
    for g in &groups {
        for act in &acts {
            if c.cx.not_for(&act.id, g) {
                continue;
            }
            let id = text(Some(&act.id));
            // A count of placements: small, so exactly a float.
            #[allow(clippy::cast_precision_loss)]
            let mine = c
                .placements
                .iter()
                .filter(|p| p.kind == "A" && p.group_id == *g && p.id == id)
                .count() as f64;
            if mine < act.min {
                out.push((g.clone(), act.id.clone(), act.min - mine));
            }
        }
    }
    out
}

/// The week checked, as a build weighs it (`checks.js` checkWeek's bends, stillNeededBy and
/// cells.filled).
pub fn check_week(days: &[Value], cx: &CheckModel) -> Checked {
    let placements = placements_of(days);
    let mut occupancy: Vec<((usize, usize), Vec<usize>)> = Vec::new();
    for (i, p) in placements.iter().enumerate() {
        for b in p.first..p.first + p.length {
            match occupancy.iter_mut().find(|(at, _)| *at == (p.d, b)) {
                Some((_, list)) => list.push(i),
                None => occupancy.push(((p.d, b), vec![i])),
            }
        }
    }
    let c = Ctx {
        cx,
        days,
        placements,
        occupancy,
    };
    let bends = vec![
        (rule::WEEKLY_MAX, weekly_max(&c)),
        (rule::ONCE_A_DAY, once_a_day(&c)),
        (rule::ELIGIBILITY, eligibility(&c)),
        (rule::GROUPS_AT_ONCE, groups_at_once(&c)),
        (rule::SAME_DIVISION, same_division(&c)),
        (rule::PLACE_CAPACITY, place_capacity(&c)),
        (why::BUSY, busy(&c)),
        (why::OFF_TIME, off_time(&c)),
    ];
    let filled = counted_cells(cx, days)
        .iter()
        .filter(|x| !x.item.is_empty())
        .count();
    Checked {
        still_needed_by: still_needed(&c),
        bends,
        filled,
    }
}

/// An activity as a written week names it (`engine.js` activityItem).
pub fn activity_item(act: &Activity) -> Value {
    serde_json::json!({ "kind": "A", "id": act.id, "name": act.name, "gone": false })
}

/// Each day in Manual Build's shape: items in the order cells first use them, rows rebuilt
/// (`engine.js` writeDays).
pub fn write_days(model: &Model, st: &WeekState) -> Vec<Value> {
    model
        .days
        .iter()
        .map(|day| {
            let mut items: Vec<Value> = Vec::new();
            let mut numbers: Ledger<usize> = Ledger::new();
            let mut number_of = |item: Value| -> String {
                let id = identity(&item);
                if let Some(n) = numbers.get(&id) {
                    return n.to_string();
                }
                items.push(item);
                numbers.set(id, items.len());
                items.len().to_string()
            };
            let rows: Vec<Value> = groups_of(&day.frame)
                .iter()
                .map(|group| {
                    let g = text(group.get("id"));
                    let cells: Vec<String> = day
                        .blocks
                        .iter()
                        .map(|block| {
                            let k = crate::week_state::cell_key(
                                &g,
                                day.index,
                                &crate::week_state::block_text(block),
                            );
                            if let Some((item, head)) = st.kept_cells.get(&k) {
                                if !*head {
                                    return CARRIES_ON.to_owned();
                                }
                                // A kept activity shows its name as setup has it now.
                                let current = (item.get("kind").and_then(Value::as_str)
                                    == Some("A"))
                                .then(|| st.acts.iter().find(|a| Some(&a.id) == item.get("id")))
                                .flatten();
                                return number_of(
                                    current.map_or_else(|| item.clone(), activity_item),
                                );
                            }
                            let Some(act_id) = st.assigned.get(&k).filter(|a| !a.is_empty()) else {
                                return String::new();
                            };
                            if st.span_tails.has(&k) {
                                return CARRIES_ON.to_owned();
                            }
                            st.act_by_id(act_id)
                                .and_then(|i| st.acts.get(i))
                                .map_or_else(String::new, |a| number_of(activity_item(a)))
                        })
                        .collect();
                    Value::from(cells.join(","))
                })
                .collect();
            let mut out = day.frame.as_object().cloned().unwrap_or_default();
            out.insert("items".into(), Value::Array(items));
            out.insert("rows".into(), Value::Array(rows));
            Value::Object(out)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use crate::setup::read_parts_of_day;

    /// One day where every rule is broken once: two groups' swim over its groups at once and the
    /// lake (another program there too), arts at the hall shared across divisions, g1 busy in two
    /// overlapping blocks, hike for a group it isn't set up for, an activity at a time it doesn't
    /// run, one at a weekly max of 0, and g1's swim past its max of 1 with the later one locked.
    const CAMP: &str = r#"{"programId": "p", "weekId": "w", "mode": "full", "groups": [{"id": "g1", "name": "G1", "division": "jr"}, {"id": "g2", "name": "G2", "division": "sr"}, {"id": "g3", "name": "G3", "division": "jr", "availability": "MorningOnly"}], "timeBlocks": [{"id": "b0", "partOfDay": "Morning"}, {"id": "b1", "partOfDay": "Morning"}, {"id": "b2", "partOfDay": "Morning"}, {"id": "b3", "partOfDay": "Afternoon"}], "activities": [{"id": "swim", "name": "Swim", "location": "lake", "groupsAtOnce": 1, "timesPerWeekMin": 2, "timesPerWeekMax": 1, "sortOrder": 1}, {"id": "arts", "name": "Arts", "location": "hall", "groupsAtOnce": 3, "sameDivisionOnly": true, "sortOrder": 2}, {"id": "hike", "name": "Hike", "location": "trail", "length": 2, "groupsAtOnce": 2, "sortOrder": 3, "timesPerWeekMin": 1}, {"id": "zero", "name": "Zero", "timesPerWeekMax": 0, "sortOrder": 4}, {"id": "offy", "name": "Offy", "sortOrder": 5, "offTimes": [{"id": "o1", "activity": "offy", "timeBlock": "b0", "day": "Monday"}]}], "locations": [{"id": "lake", "groupsThatFit": 1}, {"id": "hall", "groupsThatFit": 1}, {"id": "trail", "groupsThatFit": 2}], "locks": [{"date": "2026-07-06", "groupId": "g1", "blockId": "b2"}, {"date": "2026-07-06", "groupId": "g3", "blockId": "b2"}], "otherPrograms": [{"date": "2026-07-06", "startTime": "09:00", "endTime": "10:00", "locationId": "lake", "groups": 1}, {"date": "2026-07-06", "startTime": "10:30", "endTime": "11:30", "activityId": "hike", "groups": 2}], "days": [{"dateValue": "2026-07-06", "blocks": [{"id": "b0", "startTime": "09:00", "endTime": "10:00"}, {"id": "b1", "startTime": "10:00", "endTime": "11:00"}, {"id": "b2", "startTime": "10:30", "endTime": "11:30"}, {"id": "b3", "startTime": "13:00", "endTime": "14:00"}], "groups": [{"id": "g1", "name": "G1"}, {"id": "g2", "name": "G2"}, {"id": "g3", "name": "G3"}], "items": [{"kind": "A", "id": "swim", "name": "Swim"}, {"kind": "A", "id": "arts", "name": "Arts"}, {"kind": "A", "id": "hike", "name": "Hike"}, {"kind": "A", "id": "zero", "name": "Zero"}, {"kind": "A", "id": "offy", "name": "Offy"}, {"kind": "F", "id": "fx", "name": "Flag"}], "rows": ["1,2,1,6", "1,2,3,^", "5,4,,"]}], "eligibilities": [{"id": "e1", "activity": "hike", "group": "g1"}]}"#;

    /// What today's JavaScript answers for CAMP (checks.js checkWeek through engine.js checkModel,
    /// with the full build's kept cells after step 2): each rule's dotted placements, who is still
    /// short of a weekly minimum, and the cells filled.
    #[test]
    fn checks_each_rule_as_javascript() {
        let camp: Value = serde_json::from_str(CAMP).unwrap();
        let model = read_setup(&camp).unwrap();
        let parts = read_parts_of_day(camp.get("timeBlocks"));
        let mut st = WeekState::new(&model);
        crate::week_fixed::read_grid(&mut st);
        let days: Vec<Value> = list(camp.get("days")).to_vec();
        let checked = check_week(&days, &CheckModel::new(&model, &parts, &st));
        let k = |b: &str| format!("2026-07-06|{b}");
        let want: [(&str, Vec<String>); 8] = [
            (rule::WEEKLY_MAX, vec![k("g1|b0"), k("g3|b1")]),
            (rule::ONCE_A_DAY, vec![k("g1|b0"), k("g1|b2")]),
            (rule::ELIGIBILITY, vec![k("g2|b2")]),
            (
                rule::GROUPS_AT_ONCE,
                vec![k("g1|b0"), k("g2|b2"), k("g2|b0")],
            ),
            (rule::SAME_DIVISION, vec![k("g1|b1"), k("g2|b1")]),
            (
                rule::PLACE_CAPACITY,
                vec![k("g1|b0"), k("g2|b0"), k("g1|b1"), k("g2|b1")],
            ),
            (
                why::BUSY,
                vec![k("g1|b2"), k("g2|b2"), k("g1|b1"), k("g2|b1")],
            ),
            (why::OFF_TIME, vec![k("g3|b0")]),
        ];
        for (r, mut keys) in want {
            let mut got = checked
                .bends
                .iter()
                .find(|(x, _)| *x == r)
                .map(|(_, k)| k.clone())
                .unwrap();
            got.sort();
            keys.sort();
            assert_eq!(got, keys, "{r}");
        }
        assert_eq!(checked.bend_count(), 19);
        let short: Vec<(String, String, f64)> = checked
            .still_needed_by
            .iter()
            .map(|(g, a, m)| (text(Some(g)), text(Some(a)), *m))
            .collect();
        assert_eq!(
            short,
            [
                ("g1".into(), "hike".into(), 1.0),
                ("g2".into(), "swim".into(), 1.0),
                ("g3".into(), "swim".into(), 2.0)
            ]
        );
        assert_eq!(checked.filled, 9);
    }

    /// GEN-8.4 (engine.js worse): more lines still needed is worse; as many, more bends.
    #[test]
    fn worse_weighs_lines_then_bends() {
        let line = (Value::from("g"), Value::from("a"), 1.0);
        let with = |lines: usize, bends: usize| Checked {
            bends: vec![(
                rule::ONCE_A_DAY,
                (0..bends).map(|i| i.to_string()).collect(),
            )],
            still_needed_by: vec![line.clone(); lines],
            filled: 0,
        };
        assert!(worse(&with(2, 0), &with(1, 5)));
        assert!(!worse(&with(1, 5), &with(2, 0)));
        assert!(worse(&with(1, 3), &with(1, 2)));
        assert!(!worse(&with(1, 2), &with(1, 2)));
    }
}
