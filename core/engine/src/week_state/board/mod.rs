//! What a build works on and never changes: its groups, days, periods, activities and places, each
//! given an [`id`](super::ids) once, when the model is read, with what the steps ask of them
//! worked out then. The camp's own ids stay here: read them for what is written, never to look
//! something up while the week is built.

use std::collections::HashMap;

use serde_json::Value;

use super::Slot;
use super::ids::{
    Act, ActGroup, ActTime, Cell, CellAct, Day, DayAct, Division, Group, GroupAct, GroupDayAct, Id,
    Period, Place, PlaceTime,
};
use super::joined::Joined;
use super::ledger::{IdSet, Table};
use crate::js::text;
use crate::setup::{Activity, Block};

mod read;

#[cfg(test)]
pub(super) use read::overlapping;

/// A block's id as it reads in a cell's key (`${blockId}`: "undefined" when the frame has none).
pub fn block_text(b: &Block) -> String {
    b.id.as_ref()
        .map_or_else(|| "undefined".to_owned(), |id| text(Some(id)))
}

/// A group, as the build asks about it.
#[derive(Debug, Clone, Default)]
struct GroupRow {
    /// Its id as read.
    id: Value,
    /// The first group whose id reads the same: who a ledger's list says is there.
    named: Group,
    /// Its division in setup.
    division: Division,
    /// The division of the group its id's text names (the last one set up with that text).
    named_division: Division,
    /// The activities set up for it (GEN-3.1), in settings order.
    eligible: Vec<Act>,
}

/// A day: its number, and the period of each of its blocks, in the grid's order.
#[derive(Debug, Clone, Default)]
struct DayRow {
    number: usize,
    periods: Vec<Period>,
}

/// A period: its day and block.
#[derive(Debug, Clone, Default)]
struct PeriodRow {
    day: Day,
    /// The block's id as text.
    block: String,
    /// Where it is in its day (the last block of that id; none for a block the day hasn't).
    index: Option<usize>,
    /// The periods whose times overlap it (GEN-3.9).
    peers: Vec<Period>,
}

/// An activity as built, with its place and length as the ledgers use them.
#[derive(Debug, Clone, Default)]
struct ActRow {
    act: Activity,
    /// Its id as text.
    text: String,
    /// The activity its id names: the last one built with that id.
    named: Act,
    /// The last activity built with exactly its id (the number 1 is not the text "1").
    same_id: Act,
    place: Option<Place>,
    /// Its length in blocks, at least 1 (GEN-1.8).
    length: usize,
    /// Who it is set up for (GEN-3.1).
    groups: IdSet<Group>,
    /// The periods When it runs leaves out (GEN-3.14).
    off: IdSet<Period>,
}

/// A place: its id as read, and how many groups fit (none for a place setup doesn't have).
#[derive(Debug, Clone, Default)]
struct PlaceRow {
    id: Value,
    /// The first place whose id reads the same.
    named: Place,
    fit: Option<f64>,
}

/// A cell's key read back: the group, day and block between its first "|"s.
#[derive(Debug, Clone, Copy)]
pub struct Cut {
    /// The group.
    pub group: Group,
    /// The day; none when what stands there is no day's number.
    pub day: Option<Day>,
    /// The block, on that day (on the first day when there is none).
    pub period: Period,
}

/// The board: every id of a build and what it stands for.
#[derive(Debug, Clone)]
pub struct Board {
    groups: Table<Group, GroupRow>,
    /// The groups on the grid; any after them only stand for a key read back ([`Cut`]).
    grid_groups: usize,
    days: Table<Day, DayRow>,
    /// The week's days; any after them only stand for a key read back.
    week_days: usize,
    periods: Table<Period, PeriodRow>,
    acts: Table<Act, ActRow>,
    places: Table<Place, PlaceRow>,
    divisions: Table<Division, Value>,
    act_named: HashMap<String, Act>,
    group_named: HashMap<String, Group>,
    period_named: HashMap<(Day, String), Period>,
    cells: Joined<Group, Period, Cell>,
    /// Each cell's key read back, in a camp with an id it could read back differently.
    cuts: Option<Table<Cell, Cut>>,
    group_acts: Joined<Group, Act, GroupAct>,
    group_day_acts: Joined<Group, DayAct, GroupDayAct>,
    place_times: Joined<Place, Period, PlaceTime>,
    act_times: Joined<Act, Period, ActTime>,
    cell_acts: Joined<Cell, Act, CellAct>,
    act_groups: Joined<Act, Group, ActGroup>,
    /// Other programs' groups at each place and doing each activity, by period.
    others_there: Table<PlaceTime, f64>,
    others_doing: Table<ActTime, f64>,
}

impl Board {
    // ── Groups ──

    /// The groups on the grid, in the build's order.
    pub fn grid_groups(&self) -> impl Iterator<Item = Group> + use<> {
        (0..self.grid_groups).map(Group::new)
    }

    /// How many groups there are, the ones only a key read back names included.
    pub fn group_count(&self) -> usize {
        self.groups.rows().len()
    }

    /// The group's id as read.
    pub fn group_id(&self, g: Group) -> &Value {
        &self.groups.get(g).id
    }

    /// The group's id as text.
    pub fn group_text(&self, g: Group) -> String {
        text(Some(self.group_id(g)))
    }

    /// The first group whose id reads as this one's does.
    pub fn named_group(&self, g: Group) -> Group {
        self.groups.get(g).named
    }

    /// The group an id's text names.
    pub fn group_called(&self, id: &str) -> Option<Group> {
        self.group_named.get(id).copied()
    }

    /// The group's division in setup.
    pub fn division(&self, g: Group) -> Division {
        self.groups.get(g).division
    }

    /// The division of the group its id's text names: who a ledger says is there.
    pub fn named_division(&self, g: Group) -> Division {
        self.groups.get(g).named_division
    }

    /// The division's id, or null.
    pub fn division_id(&self, d: Division) -> &Value {
        self.divisions.get(d)
    }

    /// The activities set up for the group (GEN-3.1), in settings order.
    pub fn eligible(&self, g: Group) -> &[Act] {
        &self.groups.get(g).eligible
    }

    // ── Days and periods ──

    /// The week's days, in date order.
    pub fn week_days(&self) -> impl Iterator<Item = Day> + use<> {
        (0..self.week_days).map(Day::new)
    }

    /// The day's number, from 0.
    pub fn day_number(&self, d: Day) -> usize {
        self.days.get(d).number
    }

    /// How many periods there are.
    pub fn period_count(&self) -> usize {
        self.periods.rows().len()
    }

    /// The period of each of the day's blocks, in the grid's order.
    pub fn periods_of(&self, d: Day) -> &[Period] {
        &self.days.get(d).periods
    }

    /// The period of a block's id on a day, when the build knows one.
    pub fn period_called(&self, d: Day, block: &str) -> Option<Period> {
        self.period_named.get(&(d, block.to_owned())).copied()
    }

    /// The same block on another day.
    pub fn period_on(&self, d: Day, p: Period) -> Option<Period> {
        if self.day_of(p) == d {
            Some(p)
        } else {
            self.period_called(d, self.block(p))
        }
    }

    /// The period's day.
    pub fn day_of(&self, p: Period) -> Day {
        self.periods.get(p).day
    }

    /// The period's block's id as text.
    pub fn block(&self, p: Period) -> &str {
        &self.periods.get(p).block
    }

    /// Where the period is in its day (`blockIndex`: the last block of that id).
    pub fn index_of(&self, p: Period) -> Option<usize> {
        self.periods.get(p).index
    }

    /// The periods overlapping this one (GEN-3.9).
    pub fn peers(&self, p: Period) -> &[Period] {
        &self.periods.get(p).peers
    }

    /// The periods after this one in its day, in order.
    fn after(&self, p: Period) -> &[Period] {
        self.index_of(p)
            .and_then(|i| self.periods_of(self.day_of(p)).get(i + 1..))
            .unwrap_or_default()
    }

    /// The periods a placement starting at this one covers: its head and whatever of its tail
    /// fits in the day.
    pub fn covers(&self, a: Act, p: Period) -> impl Iterator<Item = Period> + Clone + '_ {
        let tail = self.length(a).saturating_sub(1);
        std::iter::once(p).chain(self.after(p).iter().copied().take(tail))
    }

    /// Whether the day is long enough for the activity to start at this period.
    pub fn fits_day(&self, a: Act, p: Period) -> bool {
        self.length(a) <= self.after(p).len() + 1
    }

    /// The periods a placement starting at this one covers, each with whether its time is clear of
    /// the ones before it: a placement can't overlap itself (GEN-3.8).
    pub fn covers_clear(&self, a: Act, p: Period) -> impl Iterator<Item = (Period, bool)> + '_ {
        let covered = self.covers(a, p);
        covered.clone().enumerate().map(move |(i, q)| {
            let mut before = covered.clone().take(i);
            (q, !before.any(|b| self.peers(b).contains(&q)))
        })
    }

    // ── Activities and places ──

    /// Every activity as built, in settings order (GEN-9.10).
    pub fn acts(&self) -> impl Iterator<Item = Act> + use<> {
        self.acts.ids()
    }

    /// The activity as built.
    pub fn act(&self, a: Act) -> &Activity {
        &self.acts.get(a).act
    }

    /// The activity's id as text.
    pub fn act_text(&self, a: Act) -> &str {
        &self.acts.get(a).text
    }

    /// The activity its id names (`actById`: the last one built with that id).
    pub fn named_act(&self, a: Act) -> Act {
        self.acts.get(a).named
    }

    /// The id's text of what a cell holds, null for nothing.
    pub fn text_of(&self, held: Option<Act>) -> Value {
        held.map_or(Value::Null, |a| Value::from(self.act_text(a)))
    }

    /// The activity an id's text names.
    pub fn act_called(&self, id: &str) -> Option<Act> {
        self.act_named.get(id).copied()
    }

    /// The last activity built with exactly this one's id (the number 1 is not the text "1").
    pub fn same_id(&self, a: Act) -> Act {
        self.acts.get(a).same_id
    }

    /// The last activity built with exactly this id.
    pub fn act_with_id(&self, id: &Value) -> Option<Act> {
        self.acts
            .rows()
            .iter()
            .rposition(|row| row.act.id == *id)
            .map(Act::new)
    }

    /// Its length in blocks.
    pub fn length(&self, a: Act) -> usize {
        self.acts.get(a).length
    }

    /// Whether it is set up for the group (GEN-3.1).
    pub fn is_for(&self, a: Act, g: Group) -> bool {
        self.acts.get(a).groups.has(g)
    }

    /// Whether When it runs leaves this one period out (GEN-3.14).
    pub fn off_at(&self, a: Act, p: Period) -> bool {
        self.acts.get(a).off.has(p)
    }

    /// Its place, when it is built with one.
    pub fn place_of(&self, a: Act) -> Option<Place> {
        self.acts.get(a).place
    }

    /// The first place whose id reads as this one's does.
    pub fn named_place(&self, l: Place) -> Place {
        self.places.get(l).named
    }

    /// The place with this id.
    pub fn place_with_id(&self, id: &Value) -> Option<Place> {
        let at = self.places.rows().iter().position(|row| row.id == *id);
        at.map(Place::new)
    }

    /// How many groups fit there, when setup has the place (GEN-3.4).
    pub fn fit(&self, l: Place) -> Option<f64> {
        self.places.get(l).fit
    }

    /// The activity's place, when setup says how many groups fit there.
    pub fn shared_place(&self, a: Act) -> Option<(Place, f64)> {
        let l = self.place_of(a)?;
        Some((l, self.fit(l)?))
    }

    // ── Keys ──

    /// A group's cell in a period.
    pub fn cell(&self, g: Group, p: Period) -> Cell {
        self.cells.of(g, p)
    }

    /// The cells to fill, each by its cell.
    pub fn by_cell(&self, slots: &[Slot]) -> Table<Cell, Option<Slot>> {
        let mut table = Table::filled(self.cells.len(), None);
        for s in slots {
            if let Some(row) = table.get_mut(s.cell) {
                *row = Some(*s);
            }
        }
        table
    }

    /// The cell's key: `group|day|block`.
    pub fn cell_text(&self, c: Cell) -> String {
        let (g, p) = self.cells.sides(c);
        format!("{}|{}", self.group_text(g), self.period_text(p))
    }

    /// The cell's group, day and block, read back out of its key.
    pub fn cut(&self, c: Cell) -> Cut {
        match &self.cuts {
            Some(cuts) => *cuts.get(c),
            None => {
                let (group, period) = self.cells.sides(c);
                Cut {
                    group,
                    day: Some(self.day_of(period)),
                    period,
                }
            }
        }
    }

    /// The cells of a placement of the activity whose head this is.
    pub fn placement(&self, a: Act, head: Cell) -> Vec<Cell> {
        let cut = self.cut(head);
        self.covers(a, cut.period)
            .map(|p| self.cell(cut.group, p))
            .collect()
    }

    fn period_text(&self, p: Period) -> String {
        format!("{}|{}", self.day_number(self.day_of(p)), self.block(p))
    }

    /// A group and an activity.
    pub fn group_act(&self, g: Group, a: Act) -> GroupAct {
        self.group_acts.of(g, a)
    }

    /// Whether the pair's key starts with the group's text and a "|".
    pub fn is_of_group(&self, k: GroupAct, g: Group) -> bool {
        if self.cuts.is_some() {
            return self
                .group_act_text(k)
                .starts_with(&format!("{}|", self.group_text(g)));
        }
        self.named_group(self.group_acts.sides(k).0) == self.named_group(g)
    }

    /// How many pairs of a group and an activity there are.
    pub fn group_act_count(&self) -> usize {
        self.group_acts.len()
    }

    /// The pair's key: `group|activity`.
    pub fn group_act_text(&self, k: GroupAct) -> String {
        let (g, a) = self.group_acts.sides(k);
        format!("{}|{}", self.group_text(g), self.act_text(a))
    }

    /// A group's day and an activity.
    pub fn group_day_act(&self, g: Group, d: Day, a: Act) -> GroupDayAct {
        let wide = self.acts.rows().len();
        self.group_day_acts
            .of(g, DayAct::new(d.at() * wide + a.at()))
    }

    /// Its key: `group|day|activity`.
    pub fn group_day_act_text(&self, k: GroupDayAct) -> String {
        let (g, da) = self.group_day_acts.sides(k);
        let wide = self.acts.rows().len().max(1);
        let day = self.day_number(Day::new(da.at() / wide));
        let act = self.act_text(Act::new(da.at() % wide));
        format!("{}|{day}|{act}", self.group_text(g))
    }

    /// A place in a period.
    pub fn place_time(&self, l: Place, p: Period) -> PlaceTime {
        self.place_times.of(l, p)
    }

    /// Its key: `place|day|block`.
    pub fn place_time_text(&self, k: PlaceTime) -> String {
        let (l, p) = self.place_times.sides(k);
        format!("{}|{}", self.place_text(l), self.period_text(p))
    }

    fn place_text(&self, l: Place) -> String {
        text(Some(&self.places.get(l).id))
    }

    /// An activity in a period.
    pub fn act_time(&self, a: Act, p: Period) -> ActTime {
        self.act_times.of(a, p)
    }

    /// Its key: `activity|day|block`.
    pub fn act_time_text(&self, k: ActTime) -> String {
        let (a, p) = self.act_times.sides(k);
        format!("{}|{}", self.act_text(a), self.period_text(p))
    }

    /// A cell and an activity that could go there.
    pub fn cell_act(&self, c: Cell, a: Act) -> CellAct {
        self.cell_acts.of(c, a)
    }

    /// How many pairs of a cell and an activity there are.
    pub fn cell_act_count(&self) -> usize {
        self.cell_acts.len()
    }

    /// An activity's early-week goal for a group.
    pub fn act_group(&self, a: Act, g: Group) -> ActGroup {
        self.act_groups.of(a, g)
    }

    /// Its key: `activity|group`.
    pub fn act_group_text(&self, k: ActGroup) -> String {
        let (a, g) = self.act_groups.sides(k);
        format!("{}|{}", self.act_text(a), self.group_text(g))
    }

    // ── Other programs ──

    /// Other programs' groups at the place then.
    pub fn others_there(&self, k: PlaceTime) -> f64 {
        *self.others_there.get(k)
    }

    /// Other programs' groups doing the activity then.
    pub fn others_doing(&self, k: ActTime) -> f64 {
        *self.others_doing.get(k)
    }
}
