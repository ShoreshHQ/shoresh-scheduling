//! The edge: a season's setup, read once from the request into typed records and put in setup's
//! own order (the order the Apex reads ask Salesforce for). The records' shapes are
//! `docs/conversion/core-shape.md`, section 4. A record that can't be read, or that names a
//! record the setup doesn't hold, refuses the request naming the field.

use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};

use serde_json::Value;

use crate::failure::{Failure, Problem};
use crate::js::compare_text;
use crate::seat_rules::{list, missing, text};

use super::calendar::{Clock, Date, Days, Weekday};
use super::season::{
    Availability, Block, ElectiveSet, Group, Item, Kind, Off, PartOfDay, Program, Season, SetTime,
    SpecialDate, Target, Week, Who,
};

type Read<T> = Result<T, Failure>;

/// An id: text (GEN-1.13), never blank or left out.
pub(super) fn id(record: &Value, field: &'static str) -> Read<String> {
    link(record, field)?.ok_or_else(|| missing(field))
}

/// A link to another record, or none. A blank text is no id.
fn link(record: &Value, field: &'static str) -> Read<Option<String>> {
    match record.get(field) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(id)) if id.is_empty() => Err(missing(field)),
        Some(Value::String(id)) => Ok(Some(id.clone())),
        Some(_) => Err(Failure::Refused {
            problem: Problem {
                field: Some(field),
                ..Problem::of("idNotText")
            },
        }),
    }
}

/// A whole number of 1 or more; blank is 1 (CORE-3.6, and a length's default).
fn at_least_one(record: &Value, field: &'static str) -> Read<usize> {
    match record.get(field) {
        None | Some(Value::Null) => Ok(1),
        Some(n) => n
            .as_u64()
            .and_then(|n| usize::try_from(n).ok())
            .filter(|n| *n > 0)
            .ok_or_else(|| missing(field)),
    }
}

/// A text field read by `reader`, which must know it.
fn read_as<T>(record: &Value, field: &'static str, reader: fn(&str) -> Option<T>) -> Read<T> {
    reader(&text(record.get(field), field)?).ok_or_else(|| missing(field))
}

fn days(record: &Value) -> Read<Days> {
    let ticked: Vec<Weekday> = list(record, "days")?
        .iter()
        .map(|day| {
            day.as_str()
                .and_then(Weekday::named)
                .ok_or_else(|| missing("days"))
        })
        .collect::<Read<_>>()?;
    Ok(Days::of(&ticked))
}

/// A sort order's number, one left blank after every other.
type Rank = (bool, i64);

const LAST: Rank = (true, 0);

/// Where a row goes among its list's, each part settling what the ones before leave tied.
struct Place {
    /// What the list is ordered by before setup's own order: a program's, a time, a date.
    first: Rank,
    order: Rank,
    /// Whatever its capitals; empty where the list's order says nothing of names.
    name: String,
    id: String,
}

impl Place {
    /// Setup's own order: the order a camp gave the rows, then name, then id (GEN-1.1).
    fn read(record: &Value) -> Read<Self> {
        let order = match record.get("sortOrder") {
            None | Some(Value::Null) => LAST,
            Some(n) => (false, n.as_i64().ok_or_else(|| missing("sortOrder"))?),
        };
        Ok(Self {
            first: (false, 0),
            order,
            name: text(record.get("name"), "name")?.to_lowercase(),
            id: id(record, "id")?,
        })
    }

    fn after(self, first: Rank) -> Self {
        Self { first, ..self }
    }

    /// In the order of time, where a row with no order goes first (`ORDER BY StartTime__c,
    /// SortOrder__c, Id` has no `NULLS LAST`) and a name says nothing.
    fn at_time(self, time: i64) -> Self {
        let order = if self.order == LAST {
            (false, i64::MIN)
        } else {
            self.order
        };
        Self {
            first: (false, time),
            order,
            name: String::new(),
            ..self
        }
    }

    fn compare(&self, other: &Self) -> Ordering {
        (self.first, self.order)
            .cmp(&(other.first, other.order))
            .then_with(|| compare_text(&self.name, &other.name))
            .then_with(|| compare_text(&self.id, &other.id))
    }
}

/// Reads each record of the setup's list `field`, in the order of their places.
fn sorted<T>(
    setup: &Value,
    field: &'static str,
    mut read: impl FnMut(&Value) -> Read<(Place, T)>,
) -> Read<Vec<T>> {
    let (mut places, mut rows) = (Vec::new(), Vec::new());
    for (at, record) in list(setup, field)?.iter().enumerate() {
        let (place, row) = read(record)?;
        places.push((place, at));
        rows.push(Some(row));
    }
    // The places are sorted, not the rows: one sort in the WebAssembly, not one a record's kind.
    sort_places(&mut places);
    Ok(places
        .into_iter()
        .filter_map(|(_, at)| rows.get_mut(at)?.take())
        .collect())
}

fn sort_places(places: &mut [(Place, usize)]) {
    places.sort_by(|a, b| a.0.compare(&b.0));
}

/// A place in a list as a rank.
fn rank(at: usize) -> Rank {
    (false, i64::try_from(at).unwrap_or(i64::MAX))
}

/// Where the record a link names is in its list.
fn found(places: &HashMap<String, usize>, id: &str, field: &'static str) -> Read<usize> {
    places.get(id).copied().ok_or_else(|| missing(field))
}

/// Which records the setup holds, each by the field that links to one and its id, so a row that
/// names any other is refused: left alone, it would drop a set time without a word (CORE-6.1).
struct Held(HashSet<(&'static str, String)>);

impl Held {
    fn read(setup: &Value) -> Read<Self> {
        let mut held = HashSet::new();
        for (field, records) in [
            ("week", "weeks"),
            ("division", "divisions"),
            ("group", "groups"),
            ("location", "locations"),
            ("activity", "activities"),
            ("fixedActivity", "fixedActivities"),
            ("recurringActivity", "recurringActivities"),
            ("electiveSet", "electiveSets"),
        ] {
            for record in list(setup, records)? {
                held.insert((field, id(record, "id")?));
            }
        }
        Ok(Self(held))
    }

    /// [`link`], to a record that is there.
    fn link(&self, record: &Value, field: &'static str) -> Read<Option<String>> {
        let Some(id) = link(record, field)? else {
            return Ok(None);
        };
        let key = (field, id);
        if self.0.contains(&key) {
            Ok(Some(key.1))
        } else {
            Err(missing(field))
        }
    }

    /// The week a row is about.
    fn week(&self, row: &Value) -> Read<String> {
        self.link(row, "week")?.ok_or_else(|| missing("week"))
    }
}

/// The request's `setup`, every list there even when empty.
pub(super) fn read_season(request: &Value) -> Read<Season> {
    let setup = request
        .get("setup")
        .filter(|s| s.is_object())
        .ok_or_else(|| missing("setup"))?;
    let (mut programs, program_order) = read_programs(setup)?;
    let program_at: HashMap<String, usize> = programs
        .iter()
        .enumerate()
        .map(|(at, p)| (p.id.clone(), at))
        .collect();
    read_groups(setup, &program_at, &mut programs)?;
    let block_at = read_blocks(setup, &program_at, &mut programs)?;
    let held = Held::read(setup)?;
    let who = read_who(setup, &held)?;
    let links = Links {
        program_order,
        program_at,
        block_at,
        held,
        who,
    };
    let mut set_times = read_set_times(setup, "fixedActivities", Kind::Fixed, &links, &programs)?;
    set_times.extend(read_set_times(
        setup,
        "recurringActivities",
        Kind::Recurring,
        &links,
        &programs,
    )?);
    let elective_sets = read_elective_sets(setup, &links)?;
    let locations = list(setup, "locations")?
        .iter()
        .map(|l| Ok((id(l, "id")?, at_least_one(l, "groupsThatFit")?)))
        .collect::<Read<_>>()?;
    Ok(Season {
        programs,
        weeks: read_weeks(setup, &links.held)?,
        set_times,
        elective_sets,
        locations,
        special_dates: read_special_dates(setup, &links.held)?,
        has_activities: !list(setup, "activities")?.is_empty(),
    })
}

/// What a set time's record links to.
struct Links {
    program_order: Vec<Rank>,
    program_at: HashMap<String, usize>,
    /// Each time block's program and its place in that program's day.
    block_at: HashMap<String, (usize, usize)>,
    held: Held,
    who: HashMap<(Kind, String), Vec<Target>>,
}

impl Links {
    fn who(&self, item: &Item) -> Who {
        let named = self.who.get(&(item.kind, item.id.clone()));
        Who(named.cloned().unwrap_or_default())
    }

    /// A linked time block's program and place, or none when the field is blank.
    fn block(&self, record: &Value, field: &'static str) -> Read<Option<(usize, usize)>> {
        link(record, field)?
            .map(|id| {
                self.block_at
                    .get(&id)
                    .copied()
                    .ok_or_else(|| missing(field))
            })
            .transpose()
    }
}

/// The programs in the screens' order, with their own.
fn read_programs(setup: &Value) -> Read<(Vec<Program>, Vec<Rank>)> {
    let rows = sorted(setup, "programs", |p| {
        let place = Place::read(p)?;
        let program = Program {
            id: place.id.clone(),
            days: days(p)?,
            blocks: Vec::new(),
            groups: Vec::new(),
        };
        let order = place.order;
        Ok((place, (program, order)))
    })?;
    Ok(rows.into_iter().unzip())
}

/// Each program's groups, in a week's order.
fn read_groups(
    setup: &Value,
    program_at: &HashMap<String, usize>,
    programs: &mut [Program],
) -> Read<()> {
    let divisions = sorted(setup, "divisions", |d| {
        let program = found(program_at, &id(d, "program")?, "program")?;
        let place = Place::read(d)?;
        let kept = (place.order, place.name.clone());
        let id = place.id.clone();
        Ok((place, (id, program, kept)))
    })?;
    let division_at: HashMap<String, usize> = divisions
        .iter()
        .enumerate()
        .map(|(at, (id, _, _))| (id.clone(), at))
        .collect();
    // A week's groups follow their division's order and name only (`ProgramReads.groupsOf`,
    // `SetTimePlanReader`: `ORDER BY` the division's order, name, then the group's own): two
    // divisions that tie there are one place, so their groups mix by the groups' own order. A
    // special day's rows don't (`Season::camp_groups`; register 171).
    let mut week_place: Vec<usize> = Vec::with_capacity(divisions.len());
    for (at, (_, _, kept)) in divisions.iter().enumerate() {
        let tied = match (at.checked_sub(1), week_place.last()) {
            (Some(before), Some(&place)) => divisions
                .get(before)
                .is_some_and(|(_, _, earlier)| earlier == kept)
                .then_some(place),
            _ => None,
        };
        week_place.push(tied.unwrap_or(at));
    }
    let groups = sorted(setup, "groups", |g| {
        let division = id(g, "division")?;
        let availability = match g.get("availability") {
            None | Some(Value::Null) => Availability::AllDay,
            Some(_) => read_as(g, "availability", |a| match a {
                "AllDay" => Some(Availability::AllDay),
                "MorningOnly" => Some(Availability::MorningOnly),
                "AfternoonOnly" => Some(Availability::AfternoonOnly),
                _ => None,
            })?,
        };
        let at = found(&division_at, &division, "division")?;
        let place_at = week_place.get(at).copied().unwrap_or(at);
        let group = Group {
            id: id(g, "id")?,
            name: text(g.get("name"), "name")?,
            division,
            division_place: at,
            availability,
        };
        Ok((Place::read(g)?.after(rank(place_at)), (at, group)))
    })?;
    for (at, group) in groups {
        let program = divisions.get(at).and_then(|(_, p, _)| programs.get_mut(*p));
        if let Some(program) = program {
            program.groups.push(group);
        }
    }
    Ok(())
}

/// Each program's time blocks in the order of the day, and where each is.
fn read_blocks(
    setup: &Value,
    program_at: &HashMap<String, usize>,
    programs: &mut [Program],
) -> Read<HashMap<String, (usize, usize)>> {
    let rows = sorted(setup, "timeBlocks", |b| {
        let block = Block {
            id: id(b, "id")?,
            name: text(b.get("name"), "name")?,
            start: read_as(b, "startTime", Clock::read)?,
            end: read_as(b, "endTime", Clock::read)?,
            part_of_day: read_as(b, "partOfDay", |part| match part {
                "Morning" => Some(PartOfDay::Morning),
                "Afternoon" => Some(PartOfDay::Afternoon),
                _ => None,
            })?,
        };
        let program = found(program_at, &id(b, "program")?, "program")?;
        let place = Place::read(b)?.at_time(block.start.minutes());
        Ok((place, (program, block)))
    })?;
    let mut places = HashMap::new();
    for (at, block) in rows {
        if let Some(program) = programs.get_mut(at) {
            places.insert(block.id.clone(), (at, program.blocks.len()));
            program.blocks.push(block);
        }
    }
    Ok(places)
}

/// Who each recurring activity and elective set is for: each row one of them, and one division or
/// group.
fn read_who(setup: &Value, held: &Held) -> Read<HashMap<(Kind, String), Vec<Target>>> {
    let mut who: HashMap<_, Vec<Target>> = HashMap::new();
    for row in list(setup, "coverages")? {
        let whose = match (
            held.link(row, "recurringActivity")?,
            held.link(row, "electiveSet")?,
        ) {
            (Some(id), None) => (Kind::Recurring, id),
            (None, Some(id)) => (Kind::Electives, id),
            _ => return Err(missing("coverages")),
        };
        let target = match (held.link(row, "division")?, held.link(row, "group")?) {
            (Some(id), None) => Target::Division(id),
            (None, Some(id)) => Target::Group(id),
            _ => return Err(missing("coverages")),
        };
        who.entry(whose).or_default().push(target);
    }
    Ok(who)
}

/// Fixed or recurring activities by their program's order, their own, then name and id.
fn read_set_times(
    setup: &Value,
    field: &'static str,
    kind: Kind,
    links: &Links,
    programs: &[Program],
) -> Read<Vec<SetTime>> {
    sorted(setup, field, |record| {
        let item = read_item(record, kind)?;
        let program = found(&links.program_at, &id(record, "program")?, "program")?;
        let start = links
            .block(record, "timeBlock")?
            .and_then(|(of, at)| (of == program).then_some(at));
        let (days, early) = if kind == Kind::Fixed {
            // Every day its program runs.
            let every = programs
                .get(program)
                .map_or(Days::of(&[]), |p| p.days.clone());
            (every, read_early(record)?)
        } else {
            (days(record)?, None)
        };
        let set_time = SetTime {
            who: links.who(&item),
            item,
            program,
            start,
            length: at_least_one(record, "length")?,
            days,
            location: links.held.link(record, "location")?,
            early,
        };
        let programs_order = links.program_order.get(program).copied().unwrap_or(LAST);
        Ok((Place::read(record)?.after(programs_order), set_time))
    })
}

fn read_item(record: &Value, kind: Kind) -> Read<Item> {
    Ok(Item {
        kind,
        id: id(record, "id")?,
        name: text(record.get("name"), "name")?,
    })
}

/// CORE-3.7: a fixed activity's early day; none without both the day and a number of blocks.
fn read_early(record: &Value) -> Read<Option<(Weekday, usize)>> {
    let day = match record.get("earlyDay") {
        None | Some(Value::Null) => None,
        Some(_) => Some(read_as(record, "earlyDay", Weekday::named)?),
    };
    let blocks = match record.get("earlyBlocks") {
        None | Some(Value::Null) => 0,
        Some(n) => n
            .as_u64()
            .and_then(|n| usize::try_from(n).ok())
            .ok_or_else(|| missing("earlyBlocks"))?,
    };
    Ok(day.filter(|_| blocks > 0).map(|day| (day, blocks)))
}

/// The elective sets that have a time, by their block's place in the day, then name and id.
fn read_elective_sets(setup: &Value, links: &Links) -> Read<Vec<ElectiveSet>> {
    let rows = sorted(setup, "electiveSets", |record| {
        let place = Place {
            order: LAST,
            ..Place::read(record)?
        };
        let last = links.block(record, "lastTimeBlock")?;
        let days = days(record)?;
        let Some((program, first)) = links.block(record, "timeBlock")? else {
            return Ok((place, None));
        };
        // ELECT-7.5: until a later block of the same program; otherwise its block alone.
        let last = last
            .filter(|(of, at)| *of == program && *at > first)
            .map_or(first, |(_, at)| at);
        let item = read_item(record, Kind::Electives)?;
        let set = ElectiveSet {
            who: links.who(&item),
            item,
            program,
            span: first..last + 1,
            days,
        };
        Ok((place.after(rank(first)), Some(set)))
    })?;
    Ok(rows.into_iter().flatten().collect())
}

/// The season's weeks in date order, each with what is off in it.
fn read_weeks(setup: &Value, held: &Held) -> Read<Vec<Week>> {
    let mut off: HashMap<String, Off> = HashMap::new();
    for row in list(setup, "weekExceptions")? {
        let off = off.entry(held.week(row)?).or_default();
        let mut named = 0;
        for (field, off) in [
            ("group", Some(&mut off.groups)),
            ("location", Some(&mut off.locations)),
            ("fixedActivity", Some(&mut off.fixed)),
            ("recurringActivity", Some(&mut off.recurring)),
            // An activity's closure is the week engine's: no set time is one.
            ("activity", None),
        ] {
            if let Some(id) = held.link(row, field)? {
                named += 1;
                off.map(|ids: &mut HashSet<String>| ids.insert(id));
            }
        }
        if named != 1 {
            return Err(missing("weekExceptions"));
        }
    }
    sorted(setup, "weeks", |w| {
        let id = id(w, "id")?;
        let week = Week {
            off: off.remove(&id).unwrap_or_default(),
            id,
            start: read_as(w, "startDate", Date::read)?,
            end: read_as(w, "endDate", Date::read)?,
        };
        Ok((Place::read(w)?.at_time(week.start.number()), week))
    })
}

fn read_special_dates(setup: &Value, held: &Held) -> Read<Vec<SpecialDate>> {
    list(setup, "specialDates")?
        .iter()
        .map(|row| {
            Ok(SpecialDate {
                week: held.week(row)?,
                day: read_as(row, "day", Weekday::named)?,
                special_day: id(row, "specialDay")?,
            })
        })
        .collect()
}
