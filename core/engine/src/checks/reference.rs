//! The week checks as they were before they moved onto types (convention point 5): the old
//! `checks.rs`, its check model (`why.rs` check_model) and its places (`check_inputs.rs`
//! places_by_id), kept word for word, for tests only. The differential ([`super::differential`])
//! runs it beside the typed checks and asserts the answers are equal. Delete it once the
//! typed checks have stood on their own.
#![allow(dead_code, clippy::pedantic)]

use std::collections::HashMap;

use serde_json::{Map, Value, json};

use crate::cell::{CARRIES_ON, owner, set_time};
use crate::check_inputs::ElectivePlace;
use crate::grid::{read_row, slot};
use crate::js::{JsMap, compare_text, num, push_once, text, truthy};
use crate::setup::{Activity, early_dates, minutes, off_key, weekday_of};
use crate::terms::{Terms, area_word};
use crate::week_rules::Rule;
use crate::words::Named;

mod rule {
    pub const WEEKLY_MAX: &str = "weeklyMax";
    pub const ONCE_A_DAY: &str = "onceADay";
    pub const ELIGIBILITY: &str = "eligibility";
    pub const GROUPS_AT_ONCE: &str = "groupsAtOnce";
    pub const SAME_DIVISION: &str = "sameDivision";
    pub const PLACE_CAPACITY: &str = "placeCapacity";
}

mod why {
    pub const BUSY: &str = "busy";
    pub const OFF_TIME: &str = "offTime";
}

const RELAX_ORDER: [&str; 6] = [
    rule::WEEKLY_MAX,
    rule::ONCE_A_DAY,
    rule::ELIGIBILITY,
    rule::GROUPS_AT_ONCE,
    rule::SAME_DIVISION,
    rule::PLACE_CAPACITY,
];

fn reason_for(code: &str, n: &Named, t: &Terms) -> String {
    let rule = match code {
        rule::WEEKLY_MAX => Rule::WeeklyMax,
        rule::ONCE_A_DAY => Rule::OnceADay,
        rule::ELIGIBILITY => Rule::Eligibility,
        rule::GROUPS_AT_ONCE => Rule::GroupsAtOnce,
        rule::SAME_DIVISION => Rule::SameDivision,
        rule::PLACE_CAPACITY => Rule::PlaceCapacity,
        why::BUSY => Rule::Busy,
        why::OFF_TIME => Rule::OffTime,
        _ => return String::new(),
    };
    crate::words::reason_for(rule, n, t)
}

/// A time block of a finished day.
#[derive(Debug, Clone)]
pub struct ShownBlock {
    /// Its id, as text.
    pub id: String,
    /// Its id as the day has it.
    pub id_value: Value,
    /// Its name, as text.
    pub name: String,
    /// Its start, in minutes.
    pub start: Option<f64>,
    /// Its end, in minutes.
    pub end: Option<f64>,
}

/// A day of the finished week, as Manual Build's DayView has it.
#[derive(Debug, Clone)]
pub struct ShownDay {
    /// "YYYY-MM-DD", as text.
    pub date: String,
    /// Its date as the day has it.
    pub date_value: Value,
    /// The day can't be read (it says it has a problem): it keeps its place, but nothing in it
    /// is checked or counted.
    pub problem: bool,
    /// Its time blocks.
    pub blocks: Vec<ShownBlock>,
    /// Its groups: id (as text) and name, in the grid's order.
    pub groups: Vec<(String, String)>,
    /// Its groups' ids as the day has them.
    pub group_values: Vec<Value>,
    /// The identities of the elective sets placed on its grid (an item marked `placed`).
    pub placed: Vec<String>,
    /// Its items (`{ kind, id, name }`).
    pub items: Vec<Value>,
    /// Each group's cells as the engine names them: "" Open, "kind:id", "^kind:id".
    pub slots: Vec<Vec<String>>,
}

impl ShownDay {
    /// A day read from DayView JSON. One that says it has a problem keeps its place but is
    /// never checked.
    pub fn read(day: &Value) -> Self {
        let arr = |k: &str| {
            day.get(k)
                .and_then(Value::as_array)
                .map_or(&[][..], Vec::as_slice)
        };
        let blocks: Vec<ShownBlock> = arr("blocks")
            .iter()
            .map(|b| ShownBlock {
                id: text(b.get("id")),
                id_value: b.get("id").cloned().unwrap_or(Value::Null),
                name: text(b.get("name")),
                start: minutes(b.get("startTime")),
                end: minutes(b.get("endTime")),
            })
            .collect();
        let groups: Vec<(String, String)> = arr("groups")
            .iter()
            .map(|g| (text(g.get("id")), text(g.get("name"))))
            .collect();
        let group_values = arr("groups")
            .iter()
            .map(|g| g.get("id").cloned().unwrap_or(Value::Null))
            .collect();
        let rows = day.get("rows").and_then(Value::as_array);
        let slots = (0..groups.len())
            .map(|g| {
                read_row(rows.and_then(|r| r.get(g)), day.get("items"))
                    .iter()
                    .map(|c| slot(c.as_ref()))
                    .collect()
            })
            .collect();
        let items = arr("items").to_vec();
        let placed = items
            .iter()
            .filter(|i| {
                i.get("kind").and_then(Value::as_str) == Some("E")
                    && i.get("placed") == Some(&Value::Bool(true))
            })
            .map(crate::grid::identity)
            .collect();
        Self {
            date: text(day.get("dateValue")),
            date_value: day.get("dateValue").cloned().unwrap_or(Value::Null),
            problem: truthy(day.get("problem")),
            blocks,
            groups,
            group_values,
            placed,
            items,
            slots,
        }
    }

    fn block_id(&self, b: usize) -> &str {
        self.blocks.get(b).map_or("undefined", |x| x.id.as_str())
    }

    fn block_value(&self, b: usize) -> Value {
        self.blocks
            .get(b)
            .map_or(Value::Null, |x| x.id_value.clone())
    }

    /// A group's id as the day has it (null when it isn't there).
    pub fn group_value(&self, g: &str) -> Value {
        self.groups
            .iter()
            .position(|(id, _)| id == g)
            .and_then(|i| self.group_values.get(i))
            .cloned()
            .unwrap_or(Value::Null)
    }

    fn block_name(&self, b: usize) -> &str {
        self.blocks.get(b).map_or("undefined", |x| x.name.as_str())
    }

    fn row_of(&self, group_id: &str) -> i64 {
        self.groups
            .iter()
            .position(|(id, _)| id == group_id)
            .and_then(|i| i64::try_from(i).ok())
            .unwrap_or(-1)
    }
}

/// Whether a group (id) is away from camp in a time block (id).
pub type AwayFn<'a> = Box<dyn Fn(&str, &str) -> bool + 'a>;
/// Whether a cell (group id, date, block id) is locked empty.
pub type LockedOpenFn<'a> = Box<dyn Fn(&str, &str, &str) -> bool + 'a>;
/// Other programs' groups (kind, id, day index, block id).
pub type OthersFn<'a> = Box<dyn Fn(&str, &str, usize, &str) -> f64 + 'a>;
/// What other programs do at a place (place id, day index, block id), by name.
pub type OtherNamesFn<'a> = Box<dyn Fn(&str, usize, &str) -> Vec<String> + 'a>;

/// What the checks read beside the grid (`engine.js` checkModel).
pub struct CheckModel<'a> {
    /// The activities checked (those running this week), in settings order.
    pub activities: &'a [Activity],
    /// The places.
    pub locations: JsMap<Place>,
    /// Each group's division.
    pub divisions: JsMap<Value>,
    /// Where every activity is, running or not.
    pub every_activity: &'a JsMap<Value>,
    /// Where each fixed and recurring activity is.
    pub set_time_locations: &'a JsMap<Value>,
    /// Where each elective set takes place.
    pub elective_places: &'a JsMap<Vec<ElectivePlace>>,
    /// Who each activity isn't set up for.
    pub not_for: HashMap<String, Vec<String>>,
    /// Whether a group is away from camp in a time block (group id, block id).
    pub is_away: AwayFn<'a>,
    /// The placements kept as the director's ("date|groupId|firstBlockId").
    pub locked: Vec<String>,
    /// Whether a cell is locked empty (group id, date, block id).
    pub is_locked_open: LockedOpenFn<'a>,
    /// Other programs' groups: kind ("place" or "activity"), id, day index, block id.
    pub others_at: OthersFn<'a>,
    /// What other programs are doing at a place: place id, day index, block id.
    pub other_names_at: OtherNamesFn<'a>,
    /// The camp's normal first day of the week, as setup gave it (`early_dates` reads it as
    /// JavaScript does).
    pub first_day: Value,
    /// WEEK-1.7: in a season that numbers its days, the first day of its week; none when days
    /// are named.
    pub numbered_from: Option<f64>,
}

/// A placement: where it starts, how long it runs, what it is.
#[derive(Debug, Clone)]
pub struct Placement {
    /// Its day's index.
    pub d: usize,
    /// Its group.
    pub group_id: String,
    /// Its group's name.
    pub group_name: String,
    /// Its first block.
    pub first: usize,
    /// How many blocks it runs.
    pub length: usize,
    /// Its kind ("A", "F", ...).
    pub kind: String,
    /// Its id (or name, for one noted by name).
    pub id: String,
    /// "date|groupId|firstBlockId".
    pub key: String,
}

impl Placement {
    fn activity(&self) -> bool {
        self.kind == "A"
    }
}

/// Every placement in the days.
pub fn placements_of(days: &[ShownDay]) -> Vec<Placement> {
    let mut list = Vec::new();
    for (d, day) in days.iter().enumerate() {
        if day.problem {
            continue;
        }
        for (g, (group_id, group_name)) in day.groups.iter().enumerate() {
            let row = day.slots.get(g).map_or(&[][..], Vec::as_slice);
            for (b, s) in row.iter().enumerate() {
                if s.is_empty() || s.starts_with(CARRIES_ON) {
                    continue;
                }
                let tail = format!("{CARRIES_ON}{s}");
                let mut length = 1;
                while row.get(b + length) == Some(&tail) {
                    length += 1;
                }
                // As `slot.slice(0, colon)` and `slot.slice(colon + 1)`: with no colon (-1), the
                // kind is all but the last character and the id the whole cell.
                let (kind, id) = s.split_once(':').unwrap_or_else(|| {
                    let mut chars = s.chars();
                    chars.next_back();
                    (chars.as_str(), s.as_str())
                });
                list.push(Placement {
                    d,
                    group_id: group_id.clone(),
                    group_name: group_name.clone(),
                    first: b,
                    length,
                    kind: kind.into(),
                    id: id.into(),
                    key: format!("{}|{group_id}|{}", day.date, day.block_id(b)),
                });
            }
        }
    }
    list
}

/// GEN-2.2: an elective set placed on the grid by its record, not one noted by name: its item is
/// marked `placed` (`docs/conversion/core-shape.md`: never read from an id's shape; register 64).
fn placed_elective(day: &ShownDay, identity: &str) -> bool {
    day.placed.iter().any(|p| p == identity)
}

/// A rule broken: the placement, the code, the reason, the block it is broken in for the rules
/// a block shares with other cells, and the placement's one sentence for a rule broken in
/// several of its blocks.
#[derive(Debug, Clone)]
struct Mark {
    p: usize,
    rule: &'static str,
    reason: String,
    b: Option<usize>,
    whole: Option<String>,
}

/// A day's time block, "d|b".
type At = (usize, usize);

struct Ctx<'a> {
    days: &'a [ShownDay],
    ps: Vec<Placement>,
    /// Each placement in each block it covers, in the order first met.
    occ: Vec<(At, Vec<usize>)>,
    m: &'a CheckModel<'a>,
    t: &'a Terms,
    by_id: HashMap<&'a str, &'a Activity>,
}

/// Items by a key, in the order met.
fn group_by<K: PartialEq, T: Copy>(
    list: impl Iterator<Item = T>,
    key: impl Fn(T) -> Option<K>,
) -> Vec<(K, Vec<T>)> {
    let mut out: Vec<(K, Vec<T>)> = Vec::new();
    for item in list {
        let Some(k) = key(item) else { continue };
        match out.iter_mut().find(|(x, _)| *x == k) {
            Some((_, v)) => v.push(item),
            None => out.push((k, vec![item])),
        }
    }
    out
}

impl<'a> Ctx<'a> {
    fn new(days: &'a [ShownDay], m: &'a CheckModel<'a>, t: &'a Terms) -> Self {
        let ps = placements_of(days);
        let mut occ: Vec<(At, Vec<usize>)> = Vec::new();
        let mut index: HashMap<At, usize> = HashMap::new();
        for (i, p) in ps.iter().enumerate() {
            for b in p.first..p.first + p.length {
                let at = (p.d, b);
                match index.get(&at).and_then(|&k| occ.get_mut(k)) {
                    Some((_, list)) => list.push(i),
                    None => {
                        index.insert(at, occ.len());
                        occ.push((at, vec![i]));
                    }
                }
            }
        }
        let by_id = m
            .activities
            .iter()
            .filter_map(|a| a.id.as_str().map(|id| (id, a)))
            .collect();
        Self {
            days,
            ps,
            occ,
            m,
            t,
            by_id,
        }
    }

    fn p(&self, i: usize) -> &Placement {
        // Every index comes from this list.
        self.ps.get(i).unwrap_or_else(|| unreachable_placement())
    }

    fn day(&self, d: usize) -> &ShownDay {
        self.days.get(d).unwrap_or_else(|| unreachable_day())
    }

    fn act(&self, id: &str) -> Option<&'a Activity> {
        self.by_id.get(id).copied()
    }

    fn not_for(&self, act: &str, group: &str) -> bool {
        self.m
            .not_for
            .get(act)
            .is_some_and(|l| l.iter().any(|g| g == group))
    }

    fn elective(&self, i: usize) -> bool {
        let p = self.p(i);
        placed_elective(self.day(p.d), &format!("{}:{}", p.kind, p.id))
    }

    fn others(&self, kind: &str, id: &str, (d, b): At) -> f64 {
        (self.m.others_at)(kind, id, d, self.day(d).block_id(b))
    }

    fn other_names(&self, place: &str, (d, b): At) -> Vec<String> {
        (self.m.other_names_at)(place, d, self.day(d).block_id(b))
    }

    fn division(&self, i: usize) -> Value {
        let g = Value::from(self.p(i).group_id.as_str());
        self.m
            .divisions
            .get(&g)
            .filter(|v| truthy(Some(v)))
            .cloned()
            .unwrap_or(Value::Null)
    }

    /// Where a placement takes place, if it is a place the camp has set up.
    fn place_of(&self, i: usize) -> Option<String> {
        let p = self.p(i);
        let id = Value::from(p.id.as_str());
        let loc = if p.activity() {
            match self.act(&p.id) {
                Some(a) => Some(a.location_id.clone()),
                None => self.m.every_activity.get(&id).cloned(),
            }
        } else if p.kind == "F" || p.kind == "R" {
            self.m.set_time_locations.get(&id).cloned()
        } else {
            None
        }?;
        (truthy(Some(&loc)) && self.m.locations.has(&loc)).then(|| text(Some(&loc)))
    }

    fn place(&self, id: &str) -> Option<&Place> {
        self.m.locations.get(&Value::from(id))
    }

    fn places_of_set(&self, i: usize) -> &'a [ElectivePlace] {
        self.m
            .elective_places
            .get(&Value::from(self.p(i).id.as_str()))
            .map_or(&[][..], Vec::as_slice)
    }

    /// The placements at each place in one block: each at its own place, and an elective set at
    /// every place its offerings use (GEN-9.11).
    fn by_place(&self, here: &[usize]) -> Vec<(String, Vec<usize>)> {
        let mut places = group_by(here.iter().copied(), |i| self.place_of(i));
        for &i in here.iter().filter(|&&i| self.elective(i)) {
            let mut locs: Vec<Value> = Vec::new();
            for place in self.places_of_set(i) {
                push_once(&mut locs, place.location_id.clone());
            }
            for loc in locs {
                if !self.m.locations.has(&loc) {
                    continue;
                }
                let loc = text(Some(&loc));
                match places.iter_mut().find(|(k, _)| *k == loc) {
                    Some((_, list)) => list.push(i),
                    None => places.push((loc, vec![i])),
                }
            }
        }
        places
    }

    /// GEN-2.2: how many groups are at a place: each placement, but an elective once however
    /// many bunks of a division take it together.
    fn groups_there(&self, list: &[usize], loc: &str) -> f64 {
        let mut sessions: Vec<String> = Vec::new();
        let mut placed = 0.0;
        for &i in list {
            if !self.elective(i) {
                placed += 1.0;
                continue;
            }
            let g = Value::from(self.p(i).group_id.as_str());
            for place in self.places_of_set(i) {
                let session = place.session_of(&g);
                if text(Some(&place.location_id)) == loc && !session.is_null() {
                    let k = format!(
                        "{}|{}|{}",
                        self.p(i).id,
                        text(Some(&place.activity_id)),
                        text(Some(&session))
                    );
                    if !sessions.contains(&k) {
                        sessions.push(k);
                    }
                }
            }
        }
        #[allow(clippy::cast_precision_loss)]
        let n = sessions.len() as f64;
        placed + n
    }

    fn room_activity(&self, id: &str, at: At, here: &[usize]) -> f64 {
        #[allow(clippy::cast_precision_loss)]
        let n = here
            .iter()
            .filter(|&&i| self.p(i).activity() && self.p(i).id == id)
            .count() as f64;
        n + self.others("activity", id, at)
    }

    fn room_place(&self, loc: &str, at: At, here: &[usize]) -> f64 {
        let list = self
            .by_place(here)
            .into_iter()
            .find(|(k, _)| k == loc)
            .map(|(_, l)| l)
            .unwrap_or_default();
        self.groups_there(&list, loc) + self.others("place", loc, at)
    }

    fn mark(&self, p: usize, rule: &'static str, reason: String, b: Option<usize>) -> Mark {
        Mark {
            p,
            rule,
            reason,
            b,
            whole: None,
        }
    }

    /// Placements in the order they happen: by day, start time, place in the day, block id.
    fn in_week_order(&self, list: &[usize]) -> Vec<usize> {
        let mut out = list.to_vec();
        let start = |i: usize| {
            let p = self.p(i);
            self.day(p.d)
                .blocks
                .get(p.first)
                .and_then(|b| b.start)
                .unwrap_or(f64::INFINITY)
        };
        out.sort_by(|&a, &b| {
            let (pa, pb) = (self.p(a), self.p(b));
            let (da, db) = (self.day(pa.d), self.day(pb.d));
            compare_text(&da.date, &db.date)
                .then_with(|| {
                    let x = start(a) - start(b);
                    x.partial_cmp(&0.0).unwrap_or(std::cmp::Ordering::Equal)
                })
                .then(pa.first.cmp(&pb.first))
                .then_with(|| compare_text(da.block_id(pa.first), db.block_id(pb.first)))
        });
        out
    }

    /// GEN-9.2: over its weekly limit dots only the sessions past it, the latest first, an
    /// unlocked one before a locked one.
    fn weekly_max(&self) -> Vec<Mark> {
        let mut out = Vec::new();
        let acts = (0..self.ps.len()).filter(|&i| self.p(i).activity());
        let reason = || reason_for(rule::WEEKLY_MAX, &Named::default(), self.t);
        let locked = |i: usize| self.m.locked.contains(&self.p(i).key);
        for (_, list) in group_by(acts, |i| {
            Some(format!("{}|{}", self.p(i).group_id, self.p(i).id))
        }) {
            let Some(act) = list.first().and_then(|&i| self.act(&self.p(i).id)) else {
                continue;
            };
            match act.max {
                Some(0.0) => {
                    for &i in list.iter().filter(|&&i| !locked(i)) {
                        out.push(self.mark(i, rule::WEEKLY_MAX, reason(), None));
                    }
                }
                #[allow(clippy::cast_precision_loss)]
                Some(max) if list.len() as f64 > max => {
                    let ordered = self.in_week_order(&list);
                    let extra = list.len() as f64 - max;
                    let unlocked: Vec<usize> =
                        ordered.iter().copied().filter(|&i| !locked(i)).collect();
                    let kept: Vec<usize> = ordered.iter().copied().filter(|&i| locked(i)).collect();
                    let (u, l) = (unlocked.len() as f64, kept.len() as f64);
                    let from_locked = (extra - u).max(0.0);
                    for &i in unlocked
                        .iter()
                        .skip(slice_start(unlocked.len(), u - extra.min(u)))
                        .chain(kept.iter().skip(slice_start(kept.len(), l - from_locked)))
                    {
                        out.push(self.mark(i, rule::WEEKLY_MAX, reason(), None));
                    }
                }
                _ => {}
            }
        }
        out
    }

    fn once_a_day(&self) -> Vec<Mark> {
        let mut out = Vec::new();
        let acts = (0..self.ps.len()).filter(|&i| self.p(i).activity());
        for (_, list) in group_by(acts, |i| {
            let p = self.p(i);
            Some(format!("{}|{}|{}", p.group_id, p.d, p.id))
        }) {
            if list.len() > 1 {
                for i in list {
                    let r = reason_for(rule::ONCE_A_DAY, &Named::default(), self.t);
                    out.push(self.mark(i, rule::ONCE_A_DAY, r, None));
                }
            }
        }
        out
    }

    fn eligibility(&self) -> Vec<Mark> {
        (0..self.ps.len())
            .filter(|&i| {
                let p = self.p(i);
                p.activity() && self.not_for(&p.id, &p.group_id)
            })
            .map(|i| {
                let n = Named {
                    group: self.p(i).group_name.clone(),
                    ..Named::default()
                };
                self.mark(
                    i,
                    rule::ELIGIBILITY,
                    reason_for(rule::ELIGIBILITY, &n, self.t),
                    None,
                )
            })
            .collect()
    }

    /// GEN-3.16: an activity placed where When it runs leaves it out is shown, never refused.
    fn off_time(&self) -> Vec<Mark> {
        (0..self.ps.len())
            .filter(|&i| {
                let p = self.p(i);
                let Some(act) = p.activity().then(|| self.act(&p.id)).flatten() else {
                    return false;
                };
                if act.off.is_empty() {
                    return false;
                }
                let day = self.day(p.d);
                let Some(weekday) = weekday_of(Some(&Value::from(day.date.as_str()))) else {
                    return false;
                };
                day.blocks
                    .iter()
                    .skip(p.first)
                    .take(p.length)
                    .any(|b| act.off.contains(&off_key(&b.id, weekday)))
            })
            .map(|i| {
                let r = reason_for(why::OFF_TIME, &Named::default(), self.t);
                self.mark(i, why::OFF_TIME, r, None)
            })
            .collect()
    }

    fn groups_at_once(&self) -> Vec<Mark> {
        let mut out: Vec<(Mark, f64, bool)> = Vec::new();
        for (at, here) in &self.occ {
            let acts = here.iter().copied().filter(|&i| self.p(i).activity());
            for (id, list) in group_by(acts, |i| Some(self.p(i).id.clone())) {
                let Some(act) = self.act(&id) else { continue };
                let Some(limit) = act.at_once else { continue };
                let others = self.others("activity", &id, *at);
                if self.room_activity(&id, *at, here) <= limit {
                    continue;
                }
                let n = Named {
                    groups_at_once: limit,
                    other_program: others > 0.0,
                    ..Named::default()
                };
                let reason = reason_for(rule::GROUPS_AT_ONCE, &n, self.t);
                for i in list {
                    out.push((
                        self.mark(i, rule::GROUPS_AT_ONCE, reason.clone(), Some(at.1)),
                        limit,
                        others > 0.0,
                    ));
                }
            }
        }
        // A placement over several blocks says it once: "with another program" if any has them.
        let with_others: Vec<String> = out
            .iter()
            .filter(|(_, _, o)| *o)
            .map(|(m, _, _)| self.p(m.p).key.clone())
            .collect();
        out.into_iter()
            .map(|(mut m, limit, _)| {
                let n = Named {
                    groups_at_once: limit,
                    other_program: with_others.contains(&self.p(m.p).key),
                    ..Named::default()
                };
                m.whole = Some(reason_for(rule::GROUPS_AT_ONCE, &n, self.t));
                m
            })
            .collect()
    }

    fn strict(&self, i: usize) -> bool {
        let p = self.p(i);
        p.activity() && self.act(&p.id).is_some_and(|a| a.same_division)
    }

    fn place_name(&self, loc: &str) -> String {
        self.place(loc)
            .map_or_else(String::new, |p| text(Some(&p.name)))
    }

    /// GEN-9.11: a one-division activity shares its place, or itself, with no other division.
    fn same_division(&self) -> Vec<Mark> {
        let mut out = Vec::new();
        for (at, here) in &self.occ {
            let b = at.1;
            for (loc, list) in self.by_place(here) {
                let n = Named {
                    place: self.place_name(&loc),
                    ..Named::default()
                };
                let reason = reason_for(rule::SAME_DIVISION, &n, self.t);
                let mut clashing: Vec<usize> = Vec::new();
                let add = |c: &mut Vec<usize>, i: usize| {
                    if !c.contains(&i) {
                        c.push(i);
                    }
                };
                let others = self.others("place", &loc, *at);
                for &x in list.iter().filter(|&&x| self.strict(x)) {
                    if others > 0.0 {
                        add(&mut clashing, x);
                    }
                    for &y in &list {
                        if y != x && self.division(y) != self.division(x) {
                            add(&mut clashing, x);
                            add(&mut clashing, y);
                        }
                    }
                }
                for i in clashing.into_iter().filter(|&i| self.p(i).activity()) {
                    out.push(self.mark(i, rule::SAME_DIVISION, reason.clone(), Some(b)));
                }
            }
            let acts = here.iter().copied().filter(|&i| self.p(i).activity());
            for (id, list) in group_by(acts, |i| self.strict(i).then(|| self.p(i).id.clone())) {
                let loc = list.first().and_then(|&i| self.place_of(i));
                let mut divisions: Vec<Value> = Vec::new();
                for &i in &list {
                    push_once(&mut divisions, self.division(i));
                }
                let mixed = loc.is_none() && divisions.len() > 1;
                if !mixed && self.others("activity", &id, *at) == 0.0 {
                    continue;
                }
                let n = Named {
                    place: loc.map(|l| self.place_name(&l)).unwrap_or_default(),
                    ..Named::default()
                };
                let reason = reason_for(rule::SAME_DIVISION, &n, self.t);
                for i in list {
                    out.push(self.mark(i, rule::SAME_DIVISION, reason.clone(), Some(b)));
                }
            }
        }
        out
    }

    fn place_capacity(&self) -> Vec<Mark> {
        let mut out: Vec<(Mark, String, Vec<String>)> = Vec::new();
        for (at, here) in &self.occ {
            for (loc, list) in self.by_place(here) {
                let Some(place) = self.place(&loc) else {
                    continue;
                };
                let movable: Vec<usize> = list
                    .iter()
                    .copied()
                    .filter(|&i| self.p(i).activity())
                    .collect();
                let others = self.others("place", &loc, *at);
                if self.room_place(&loc, *at, here) <= place.fit || movable.is_empty() {
                    continue;
                }
                let name = text(Some(&place.name));
                let in_use_by = if others > 0.0 {
                    self.other_names(&loc, *at)
                } else {
                    Vec::new()
                };
                let n = Named {
                    place: name.clone(),
                    in_use_by: in_use_by.clone(),
                    ..Named::default()
                };
                let reason = reason_for(rule::PLACE_CAPACITY, &n, self.t);
                for i in movable {
                    out.push((
                        self.mark(i, rule::PLACE_CAPACITY, reason.clone(), Some(at.1)),
                        name.clone(),
                        in_use_by.clone(),
                    ));
                }
            }
        }
        // A placement over several blocks says it once, naming what is there in any of them.
        let mut names: Vec<(String, Vec<String>)> = Vec::new();
        for (m, _, in_use_by) in &out {
            let key = &self.p(m.p).key;
            let idx = match names.iter().position(|(k, _)| k == key) {
                Some(i) => i,
                None => {
                    names.push((key.clone(), Vec::new()));
                    names.len() - 1
                }
            };
            if let Some((_, set)) = names.get_mut(idx) {
                for n in in_use_by {
                    if !set.contains(n) {
                        set.push(n.clone());
                    }
                }
            }
        }
        out.into_iter()
            .map(|(mut m, name, _)| {
                let key = &self.p(m.p).key;
                let mut in_use_by = names
                    .iter()
                    .find(|(k, _)| k == key)
                    .map(|(_, s)| s.clone())
                    .unwrap_or_default();
                in_use_by.sort_by(|a, b| compare_text(a, b));
                let n = Named {
                    place: name,
                    in_use_by,
                    ..Named::default()
                };
                m.whole = Some(reason_for(rule::PLACE_CAPACITY, &n, self.t));
                m
            })
            .collect()
    }

    /// GEN-9.12: a place over what fits at a time an elective set is on, with no activity there
    /// to carry a dot: listed once, never dotted. undotted: a special day, where nothing has a
    /// dot, so a place with an activity is listed too.
    fn crowded_by_electives(&self, undotted: bool) -> Vec<Mark> {
        let mut out = Vec::new();
        for (at, here) in &self.occ {
            if !here.iter().any(|&i| self.elective(i)) {
                continue;
            }
            for (loc, list) in self.by_place(here) {
                let Some(place) = self.place(&loc) else {
                    continue;
                };
                if (!undotted && list.iter().any(|&i| self.p(i).activity()))
                    || self.groups_there(&list, &loc) == 0.0
                    || self.room_place(&loc, *at, here) <= place.fit
                {
                    continue;
                }
                let Some(p) = list
                    .iter()
                    .copied()
                    .find(|&i| self.elective(i) && self.groups_there(&[i], &loc) > 0.0)
                    .or_else(|| list.first().copied())
                else {
                    continue;
                };
                let n = Named {
                    place: text(Some(&place.name)),
                    in_use_by: self.other_names(&loc, *at),
                    ..Named::default()
                };
                let reason = reason_for(rule::PLACE_CAPACITY, &n, self.t);
                out.push(self.mark(p, rule::PLACE_CAPACITY, reason, Some(at.1)));
            }
        }
        out
    }

    /// A group with something in two time blocks whose times overlap (touching blocks don't).
    fn busy(&self) -> Vec<Mark> {
        let mut out = Vec::new();
        for (d, day) in self.days.iter().enumerate() {
            if day.problem {
                continue;
            }
            for (gid, _) in &day.groups {
                let mut holder: HashMap<usize, usize> = HashMap::new();
                for ((dd, b), here) in &self.occ {
                    if *dd != d {
                        continue;
                    }
                    if let Some(&p) = here.iter().find(|&&x| &self.p(x).group_id == gid) {
                        holder.insert(*b, p);
                    }
                }
                let n = day.blocks.len();
                for b1 in 0..n {
                    for b2 in b1 + 1..n {
                        let (Some(x), Some(y)) = (day.blocks.get(b1), day.blocks.get(b2)) else {
                            continue;
                        };
                        let overlap = match (x.start, x.end, y.start, y.end) {
                            (Some(s1), Some(e1), Some(s2), Some(e2)) => s1 < e2 && s2 < e1,
                            _ => false,
                        };
                        let (Some(&p1), Some(&p2)) = (holder.get(&b1), holder.get(&b2)) else {
                            continue;
                        };
                        if !overlap || p1 == p2 {
                            continue;
                        }
                        for (p, b) in [(p1, b1), (p2, b2)] {
                            if self.p(p).activity() {
                                let r = reason_for(why::BUSY, &Named::default(), self.t);
                                out.push(self.mark(p, why::BUSY, r, Some(b)));
                            }
                        }
                    }
                }
            }
        }
        out
    }

    /// One line per group's cell, from marks: by day, block, then the day's group order.
    fn overlapping_lines(&self, marks: &[Mark]) -> Vec<Value> {
        struct Cell {
            p: usize,
            b: usize,
            rules: Vec<&'static str>,
            reasons: Vec<String>,
        }
        let mut cells: Vec<(String, Cell)> = Vec::new();
        for m in marks {
            let Some(b) = m.b else { continue };
            let p = self.p(m.p);
            let key = format!("{}|{b}|{}", p.d, p.group_id);
            let idx = match cells.iter().position(|(k, _)| *k == key) {
                Some(i) => i,
                None => {
                    cells.push((
                        key,
                        Cell {
                            p: m.p,
                            b,
                            rules: Vec::new(),
                            reasons: Vec::new(),
                        },
                    ));
                    cells.len() - 1
                }
            };
            if let Some((_, c)) = cells.get_mut(idx) {
                if !c.rules.contains(&m.rule) {
                    c.rules.push(m.rule);
                }
                if !c.reasons.contains(&m.reason) {
                    c.reasons.push(m.reason.clone());
                }
            }
        }
        let mut list: Vec<Cell> = cells.into_iter().map(|(_, c)| c).collect();
        list.sort_by(|a, b| {
            let (pa, pb) = (self.p(a.p), self.p(b.p));
            pa.d.cmp(&pb.d).then(a.b.cmp(&b.b)).then_with(|| {
                self.day(pa.d)
                    .row_of(&pa.group_id)
                    .cmp(&self.day(pb.d).row_of(&pb.group_id))
            })
        });
        list.iter()
            .map(|c| {
                let p = self.p(c.p);
                let day = self.day(p.d);
                let who = if p.activity() {
                    p.group_name.clone()
                } else {
                    day.items
                        .iter()
                        .find(|i| {
                            // `===`: the item's kind and id as text, never another type read as text.
                            i.get("kind").and_then(Value::as_str) == Some(p.kind.as_str())
                                && i.get("id").and_then(Value::as_str) == Some(p.id.as_str())
                        })
                        .map_or_else(|| "undefined".into(), |i| text(i.get("name")))
                };
                json!({
                    "dateValue": day.date_value,
                    "groupId": day.group_value(&p.group_id),
                    "blockId": day.block_value(c.b),
                    "rules": c.rules,
                    "text": format!("{who} · {} · {}: {}", day_word(&day.date, self.m.numbered_from), day.block_name(c.b), c.reasons.join(" · ")),
                })
            })
            .collect()
    }

    /// CORE-6.20: a staff member leading two different activities in one block of a day.
    fn leading(&self) -> Vec<Value> {
        let mut ats: Vec<At> = self.occ.iter().map(|(at, _)| *at).collect();
        ats.sort_unstable();
        let mut lines = Vec::new();
        for (d, b) in ats {
            let day = self.day(d);
            let Some(here) = self
                .occ
                .iter()
                .find(|(at, _)| *at == (d, b))
                .map(|(_, l)| l)
            else {
                continue;
            };
            let mut acts: Vec<usize> = here
                .iter()
                .copied()
                .filter(|&i| self.p(i).activity())
                .collect();
            acts.sort_by_key(|&i| day.row_of(&self.p(i).group_id));
            let mut by_person: Vec<((Value, Value), Vec<&Activity>)> = Vec::new();
            for i in acts {
                let Some(act) = self.act(&self.p(i).id) else {
                    continue;
                };
                for (id, name) in &act.leaders {
                    let idx = match by_person.iter().position(|((pid, _), _)| pid == id) {
                        Some(k) => k,
                        None => {
                            by_person.push(((id.clone(), name.clone()), Vec::new()));
                            by_person.len() - 1
                        }
                    };
                    if let Some((_, led)) = by_person.get_mut(idx)
                        && !led.iter().any(|a| a.id == act.id)
                    {
                        led.push(act);
                    }
                }
            }
            for ((id, name), acts) in by_person {
                if acts.len() < 2 {
                    continue;
                }
                let names: Vec<String> = acts.iter().map(|a| text(Some(&a.name))).collect();
                let said = match names.split_last() {
                    Some((last, rest)) => format!("{} and {last}", rest.join(", ")),
                    None => String::new(),
                };
                lines.push(json!({
                    "dateValue": day.date_value,
                    "blockId": day.block_value(b),
                    "staffId": id,
                    "activityIds": acts.iter().map(|a| a.id.clone()).collect::<Vec<_>>(),
                    "text": format!("{} leads {said} · {} · {}", text(Some(&name)), day_word(&day.date, self.m.numbered_from), day.block_name(b)),
                }));
            }
        }
        lines
    }

    /// CORE-6.21: each group's days with two changes of area of camp or more.
    fn walks(&self) -> Vec<Value> {
        if !self.m.locations.values().any(|p| p.area.is_some()) {
            return vec![];
        }
        let mut seen: Vec<&str> = vec![];
        let mut rows: Vec<(usize, Value)> = vec![];
        for (gid, gname, first) in self
            .days
            .iter()
            .flat_map(|day| day.groups.iter().map(move |(id, name)| (id, name, day)))
        {
            if seen.contains(&gid.as_str()) {
                continue;
            }
            seen.push(gid);
            let mut total = 0;
            let mut days = vec![];
            let mut said = vec![];
            for (d, day) in self.days.iter().enumerate() {
                let mut mine: Vec<usize> = (0..self.ps.len())
                    .filter(|&i| self.p(i).d == d && &self.p(i).group_id == gid)
                    .collect();
                mine.sort_by_key(|&i| self.p(i).first);
                // Runs of activities with nothing else between them, each as its places' areas.
                let changes: usize = mine
                    .split(|&i| !self.p(i).activity())
                    .map(|run| {
                        let areas: Vec<String> = run
                            .iter()
                            .filter_map(|&i| self.place_of(i))
                            .filter_map(|l| self.place(&l))
                            .map(|p| p.area.clone().unwrap_or_default())
                            .collect();
                        areas.windows(2).filter(|w| w[0] != w[1]).count()
                    })
                    .sum();
                if changes > 1 {
                    total += changes;
                    days.push(json!({ "dateValue": day.date_value, "changes": changes }));
                    said.push(format!(
                        "{}: {changes}",
                        day_word(&day.date, self.m.numbered_from)
                    ));
                }
            }
            if total > 0 {
                rows.push((
                    total,
                    json!({
                        "groupId": first.group_value(gid),
                        "name": gname,
                        "total": total,
                        "text": format!("{gname}: {total} changes of {}. {}.", area_word(self.t), said.join(", ")),
                        "days": days,
                    }),
                ));
            }
        }
        rows.sort_by_key(|(total, _)| std::cmp::Reverse(*total));
        rows.into_iter().map(|(_, row)| row).collect()
    }

    /// GEN-9.4, GEN-9.5: each group and activity short of its minimum, and of its early goal.
    fn still_to_place(&self, out: &mut Map<String, Value>) {
        // Every day's groups, a day with a problem too (`checks.js` weekGroups).
        let mut groups: Vec<(&str, &str, Value)> = Vec::new();
        for day in self.days {
            for (id, name) in &day.groups {
                if !groups.iter().any(|(g, _, _)| g == id) {
                    groups.push((id, name, day.group_value(id)));
                }
            }
        }
        let mut acts: Vec<&Activity> = self.m.activities.iter().collect();
        let sort_value = |a: &Activity| {
            a.sort_order
                .as_f64()
                .filter(|x| x.is_finite())
                .unwrap_or(f64::INFINITY)
        };
        acts.sort_by(|a, b| {
            let x = sort_value(a) - sort_value(b);
            x.partial_cmp(&0.0)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| compare_text(&text(Some(&a.id)), &text(Some(&b.id))))
        });
        let (mut needed, mut spread, mut needed_by, mut spread_by) =
            (vec![], vec![], vec![], vec![]);
        let n = crate::canonical::js_number;
        for (gid, gname, graw) in groups {
            for act in &acts {
                let aid = text(Some(&act.id));
                if self.not_for(&aid, gid) {
                    continue;
                }
                let mine: Vec<&Placement> = self
                    .ps
                    .iter()
                    .filter(|p| p.activity() && p.group_id == gid && p.id == aid)
                    .collect();
                #[allow(clippy::cast_precision_loss)]
                let count = mine.len() as f64;
                if count < act.min {
                    let missing = act.min - count;
                    needed.push(Value::from(format!(
                        "{} · {gname}: {} still needed",
                        text(Some(&act.name)),
                        n(missing)
                    )));
                    needed_by.push(
                        json!({ "activityId": act.id, "groupId": graw, "missing": num(missing) }),
                    );
                }
                let Some((goal, by_day)) = act.early else {
                    continue;
                };
                let dates: Vec<String> = self
                    .days
                    .iter()
                    .filter(|d| !d.problem && d.groups.iter().any(|(g, _)| g == gid))
                    .map(|d| d.date.clone())
                    .collect();
                let early = early_dates(&dates, by_day, &self.m.first_day);
                if early.is_empty() {
                    continue;
                }
                #[allow(clippy::cast_precision_loss)]
                let done = mine
                    .iter()
                    .filter(|p| early.contains(&self.day(p.d).date))
                    .count() as f64;
                if done < goal {
                    let missing = goal - done;
                    let day = DAY_NAMES.get(by_day as usize).copied().unwrap_or_default();
                    spread.push(Value::from(format!(
                        "{} · {gname}: {} still needed by {}",
                        text(Some(&act.name)),
                        n(missing),
                        spoken_weekday(day, self.m.numbered_from)
                    )));
                    spread_by.push(json!({ "activityId": act.id, "groupId": graw, "missing": num(missing), "byDay": day }));
                }
            }
        }
        out.insert("stillNeeded".into(), Value::Array(needed));
        out.insert("spread".into(), Value::Array(spread));
        out.insert("stillNeededBy".into(), Value::Array(needed_by));
        out.insert("spreadBy".into(), Value::Array(spread_by));
    }

    /// Cells filled, of the cells to fill (counted_cells).
    fn filled(&self) -> Value {
        let cells = counted_cells(self.days, self.m);
        let filled = cells.iter().filter(|c| !c.item.is_empty()).count();
        json!({ "filled": filled, "total": cells.len() })
    }
}

/// A cell the week's filled count counts: its day's index, group, time block and what it holds
/// ("" Open).
pub struct Counted {
    /// Its day's index.
    pub d: usize,
    /// Its group's id.
    pub group_id: String,
    /// Its time block's index.
    pub b: usize,
    /// What it holds.
    pub item: String,
}

/// Each cell the week counts, in order (`checks.js` countedCells): at camp, not a fixed or
/// recurring activity, special event or day, trip, placed elective, or a cell locked empty.
pub fn counted_cells(days: &[ShownDay], m: &CheckModel<'_>) -> Vec<Counted> {
    let mut out = Vec::new();
    for (d, day) in days.iter().enumerate().filter(|(_, d)| !d.problem) {
        for (g, (gid, _)) in day.groups.iter().enumerate() {
            for (b, s) in day
                .slots
                .get(g)
                .map_or(&[][..], Vec::as_slice)
                .iter()
                .enumerate()
            {
                let item = owner(s);
                let bid = day.block_id(b);
                if (m.is_away)(gid, bid)
                    || set_time(item)
                    || ["S:", "D:", "T:"].iter().any(|k| item.starts_with(k))
                    || placed_elective(day, item)
                    || (item.is_empty() && (m.is_locked_open)(gid, &day.date, bid))
                {
                    continue;
                }
                out.push(Counted {
                    d,
                    group_id: gid.clone(),
                    b,
                    item: item.to_owned(),
                });
            }
        }
    }
    out
}

#[cold]
fn unreachable_placement() -> &'static Placement {
    static NONE: std::sync::OnceLock<Placement> = std::sync::OnceLock::new();
    NONE.get_or_init(|| Placement {
        d: 0,
        group_id: String::new(),
        group_name: String::new(),
        first: 0,
        length: 0,
        kind: String::new(),
        id: String::new(),
        key: String::new(),
    })
}

#[cold]
fn unreachable_day() -> &'static ShownDay {
    static NONE: std::sync::OnceLock<ShownDay> = std::sync::OnceLock::new();
    NONE.get_or_init(|| ShownDay {
        date: String::new(),
        date_value: Value::Null,
        problem: true,
        group_values: Vec::new(),
        placed: Vec::new(),
        blocks: Vec::new(),
        groups: Vec::new(),
        items: Vec::new(),
        slots: Vec::new(),
    })
}

/// Where `list.slice(start)` starts in JavaScript: the start truncated, from the end when
/// negative, within the list.
fn slice_start(len: usize, start: f64) -> usize {
    let s = start.trunc();
    #[allow(
        clippy::cast_precision_loss,
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss
    )]
    let at = if s < 0.0 {
        (len as f64 + s).max(0.0)
    } else {
        s.min(len as f64)
    };
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let at = at as usize;
    at
}

/// Day names by weekday (1 Monday ... 7 Sunday).
const DAY_NAMES: [&str; 8] = [
    "",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
];

/// WEEK-1.7: a weekday (1 Monday ... 7 Sunday) in a season that numbers its days from
/// `first_day`: "Day 3", restarting every week, worked out as `c/dayNames` does in JavaScript
/// (`%` keeps the dividend's sign, as Rust's does; a first day that isn't a number says "Day NaN").
fn numbered(weekday: u32, first_day: f64) -> String {
    let n = (f64::from(weekday) - first_day + 7.0) % 7.0 + 1.0;
    let said = if n.is_nan() {
        "NaN".to_owned()
    } else {
        crate::canonical::js_number(n)
    };
    format!("Day {said}")
}

/// A date as the lines say it (`checks.js` dayWord): its weekday, or "Day 3" in a season that
/// numbers its days (`numbered_from`: the first day of its week, as a number, WEEK-1.7).
pub fn day_word(date: &str, numbered_from: Option<f64>) -> String {
    let weekday = weekday_of(Some(&Value::from(date)));
    match (weekday, numbered_from) {
        (Some(w), Some(first)) => numbered(w, first),
        _ => weekday
            .and_then(|w| DAY_NAMES.get(w as usize).copied())
            .unwrap_or("")
            .to_owned(),
    }
}

/// A stored weekday as a person reads it (`c/dayNames` spokenWeekday): "Day 3" in a numbered
/// season, else as it is.
fn spoken_weekday(name: &str, numbered_from: Option<f64>) -> String {
    match (
        DAY_NAMES.iter().position(|d| !d.is_empty() && *d == name),
        numbered_from,
    ) {
        (Some(w), Some(first)) => numbered(u32::try_from(w).unwrap_or(0), first),
        _ => name.to_owned(),
    }
}

/// The rules in the order they give way, then busy at an overlapping time, then When it runs.
fn rank(code: &str) -> usize {
    RELAX_ORDER
        .iter()
        .chain([why::BUSY, why::OFF_TIME].iter())
        .position(|r| *r == code)
        .unwrap_or(usize::MAX)
}

/// A week checked (`checks.js` checkWeek): what the rulebook's step 9 cases compare.
pub struct Checked {
    /// The placements.
    pub placements: Vec<Placement>,
    /// Each dotted placement's rules, in give-way order, by key, in the order met.
    pub bends: Vec<(String, Vec<&'static str>)>,
    /// Each dotted placement's reasons joined, by key.
    pub flags: Vec<(String, String)>,
    /// Only the reasons about the placement as a whole, by key.
    pub whole_flags: Vec<(String, String)>,
    /// The rest of the answer, as JSON (overlapping, leading, walks, still needed, spread,
    /// cells, hasCoverageTargets, hasSpreadTargets, activityIds, lowered).
    pub rest: Map<String, Value>,
}

/// GEN-9.1: the finished week checked by the one rules module.
pub fn check_week(days: &[ShownDay], m: &CheckModel<'_>, t: &Terms) -> Checked {
    let ctx = Ctx::new(days, m, t);
    let mut marks: Vec<Mark> = [
        ctx.weekly_max(),
        ctx.once_a_day(),
        ctx.eligibility(),
        ctx.groups_at_once(),
        ctx.same_division(),
        ctx.place_capacity(),
        ctx.busy(),
        ctx.off_time(),
    ]
    .concat();
    marks.sort_by_key(|m| rank(m.rule));
    let mut reasons: Vec<(String, Vec<String>)> = Vec::new();
    let mut whole: Vec<(String, Vec<String>)> = Vec::new();
    let mut bends: Vec<(String, Vec<&'static str>)> = Vec::new();
    let mut in_cells: Vec<Mark> = Vec::new();
    fn entry<'x, V>(list: &'x mut Vec<(String, Vec<V>)>, key: &str) -> Option<&'x mut Vec<V>> {
        if !list.iter().any(|(k, _)| k == key) {
            list.push((key.to_owned(), Vec::new()));
        }
        list.iter_mut().find(|(k, _)| k == key).map(|(_, v)| v)
    }
    for mk in &marks {
        let key = ctx.p(mk.p).key.clone();
        if mk.b.is_some() {
            in_cells.push(mk.clone());
        } else if let Some(own) = entry(&mut whole, &key)
            && !own.contains(&mk.reason)
        {
            own.push(mk.reason.clone());
        }
        if let Some(list) = entry(&mut reasons, &key) {
            let said = mk.whole.clone().unwrap_or_else(|| mk.reason.clone());
            if !list.contains(&said) {
                list.push(said);
            }
        }
        if let Some(rules) = entry(&mut bends, &key)
            && !rules.contains(&mk.rule)
        {
            rules.push(mk.rule);
        }
    }
    in_cells.extend(ctx.crowded_by_electives(false));
    let mut rest = Map::new();
    rest.insert(
        "overlapping".into(),
        Value::Array(ctx.overlapping_lines(&in_cells)),
    );
    rest.insert("leading".into(), Value::Array(ctx.leading()));
    rest.insert("walks".into(), Value::Array(ctx.walks()));
    ctx.still_to_place(&mut rest);
    rest.insert("cells".into(), ctx.filled());
    rest.insert(
        "hasCoverageTargets".into(),
        Value::from(m.activities.iter().any(|a| a.min > 0.0)),
    );
    rest.insert(
        "hasSpreadTargets".into(),
        Value::from(m.activities.iter().any(|a| a.early.is_some())),
    );
    rest.insert(
        "activityIds".into(),
        Value::Array(m.activities.iter().map(|a| a.id.clone()).collect()),
    );
    let mut lowered = Map::new();
    for a in m.activities.iter().filter(|a| a.full_min != a.min) {
        lowered.insert(text(Some(&a.id)), num(a.min));
    }
    rest.insert("lowered".into(), Value::Object(lowered));
    let join = |list: Vec<(String, Vec<String>)>| {
        list.into_iter().map(|(k, v)| (k, v.join(" · "))).collect()
    };
    Checked {
        placements: ctx.ps.clone(),
        bends,
        flags: join(reasons),
        whole_flags: join(whole),
        rest,
    }
}

/// A place: its name, how many groups fit, and its area of camp (the old `check_inputs.rs`).
#[derive(Debug, Clone, PartialEq)]
pub struct Place {
    /// Its name.
    pub name: Value,
    /// How many groups fit at once, at least 1.
    pub fit: f64,
    /// Its area of camp, as compared.
    pub area: Option<String>,
}

/// Each place by id (the old `check_inputs.rs` places_by_id).
pub fn places_by_id(records: Option<&Value>) -> JsMap<Place> {
    let p = crate::setup::read_locations(records);
    let mut out = JsMap::new();
    for (id, fit) in p.fit.iter() {
        out.set(
            id.clone(),
            Place {
                name: p.names.get(id).cloned().unwrap_or_default(),
                fit: *fit,
                area: p.areas.get(id).cloned(),
            },
        );
    }
    out
}

fn not_for(model: &crate::read::Model) -> HashMap<String, Vec<String>> {
    model
        .acts
        .iter()
        .map(|a| {
            let set = model.eligibility.get(&a.id).map_or(&[][..], Vec::as_slice);
            let out = model
                .group_ids
                .iter()
                .filter(|g| !set.contains(g))
                .map(|g| text(Some(g)))
                .collect();
            (text(Some(&a.id)), out)
        })
        .collect()
}

/// The old checks' model of a camp (the old `why.rs` check_model).
pub fn check_model<'a>(
    camp: &Value,
    model: &'a crate::read::Model,
    parts: &'a JsMap<Value>,
    locked: Vec<String>,
) -> CheckModel<'a> {
    use crate::at_camp::at_camp;
    use crate::kept::lock_key;
    let mut divisions = JsMap::new();
    for g in model.groups.values() {
        divisions.set(g.id.clone(), g.division.clone());
    }
    let not_for = not_for(model);
    let m = model;
    CheckModel {
        activities: &m.acts,
        locations: places_by_id(camp.get("locations")),
        divisions,
        every_activity: &m.every_activity,
        set_time_locations: &m.set_time_location,
        elective_places: &m.elective_places,
        not_for,
        is_away: Box::new(move |g, b| {
            m.groups.get(&Value::from(g)).is_some_and(|grp| {
                let part = parts.get(&Value::from(b)).filter(|p| truthy(Some(p)));
                !at_camp(grp.availability.as_str(), part.and_then(Value::as_str))
            })
        }),
        locked,
        is_locked_open: Box::new(move |g, date, b| {
            m.locks.contains(&lock_key(
                &Value::from(date),
                &Value::from(g),
                &Value::from(b),
            ))
        }),
        others_at: Box::new(move |kind, id, d, b| {
            let map = if kind == "place" {
                &m.other_place
            } else {
                &m.other_activity
            };
            map.get(&Value::from(format!("{id}|{d}|{b}")))
                .copied()
                .unwrap_or(0.0)
        }),
        other_names_at: Box::new(move |loc, d, b| {
            m.other_place_names
                .get(&Value::from(format!("{loc}|{d}|{b}")))
                .map(|names| names.iter().map(|n| text(Some(n))).collect())
                .unwrap_or_default()
        }),
        first_day: m.first_day.clone(),
        numbered_from: crate::why::numbered_from(camp),
    }
}
