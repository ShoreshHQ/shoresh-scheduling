//! The edge: a season's setup, read once from the request into typed records and put in setup's
//! own order (the order the Apex reads ask Salesforce for). The records' shapes are
//! `docs/conversion/core-shape.md`, section 4. A record that can't be read, or that names a
//! program, division or time block the setup doesn't hold, refuses the request naming the field.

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

/// A link to another record, or none.
fn link(record: &Value, field: &'static str) -> Read<Option<String>> {
    match record.get(field) {
        None | Some(Value::Null) => Ok(None),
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

/// Setup's order for rows of one list: the order a camp gave them, then a name, then the id.
struct Place {
    order: Option<i64>,
    name: String,
    id: String,
}

impl Place {
    fn read(record: &Value) -> Read<Self> {
        let order = match record.get("sortOrder") {
            None | Some(Value::Null) => None,
            Some(n) => Some(n.as_i64().ok_or_else(|| missing("sortOrder"))?),
        };
        Ok(Self {
            order,
            name: text(record.get("name"), "name")?,
            id: id(record, "id")?,
        })
    }

    /// By order, a row with none last.
    fn by_order(&self, other: &Self) -> Ordering {
        (self.order.is_none(), self.order).cmp(&(other.order.is_none(), other.order))
    }

    /// By name whatever its capitals, then id by code unit (GEN-1.1).
    fn by_name(&self, other: &Self) -> Ordering {
        compare_text(&self.name.to_lowercase(), &other.name.to_lowercase())
            .then_with(|| compare_text(&self.id, &other.id))
    }

    fn compare(&self, other: &Self) -> Ordering {
        self.by_order(other).then_with(|| self.by_name(other))
    }

    /// Time blocks and weeks, already in the order of time: a row with no order goes first here
    /// (`ORDER BY StartTime__c, SortOrder__c, Id` has no `NULLS LAST`), and a name says nothing.
    fn compare_in_time(&self, other: &Self) -> Ordering {
        self.order
            .cmp(&other.order)
            .then_with(|| compare_text(&self.id, &other.id))
    }
}

/// Reads each record of the setup's list `field`, sorted by `order`.
fn sorted<T>(
    setup: &Value,
    field: &'static str,
    read: impl FnMut(&Value) -> Read<T>,
    order: impl Fn(&T, &T) -> Ordering,
) -> Read<Vec<T>> {
    let mut rows = list(setup, field)?
        .iter()
        .map(read)
        .collect::<Read<Vec<T>>>()?;
    rows.sort_by(order);
    Ok(rows)
}

/// Where the record a link names is in its list.
fn found(places: &HashMap<String, usize>, id: &str, field: &'static str) -> Read<usize> {
    places.get(id).copied().ok_or_else(|| missing(field))
}

/// The request's `setup`, every list there even when empty.
pub(super) fn read_season(request: &Value) -> Read<Season> {
    let setup = request
        .get("setup")
        .filter(|s| s.is_object())
        .ok_or_else(|| missing("setup"))?;
    let (mut programs, program_places) = read_programs(setup)?;
    let program_at: HashMap<String, usize> = programs
        .iter()
        .enumerate()
        .map(|(at, p)| (p.id.clone(), at))
        .collect();
    read_groups(setup, &program_at, &mut programs)?;
    let block_at = read_blocks(setup, &program_at, &mut programs)?;
    let links = Links {
        program_places,
        program_at,
        block_at,
        who: read_who(setup)?,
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
        weeks: read_weeks(setup)?,
        set_times,
        elective_sets,
        locations,
        special_dates: read_special_dates(setup)?,
        has_activities: !list(setup, "activities")?.is_empty(),
    })
}

/// What a set time's record links to.
struct Links {
    program_places: Vec<Place>,
    program_at: HashMap<String, usize>,
    /// Each time block's program and its place in that program's day.
    block_at: HashMap<String, (usize, usize)>,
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

/// The programs in the screens' order, with what orders them.
fn read_programs(setup: &Value) -> Read<(Vec<Program>, Vec<Place>)> {
    let rows = sorted(
        setup,
        "programs",
        |p| Ok((Place::read(p)?, days(p)?)),
        |a, b| a.0.compare(&b.0),
    )?;
    Ok(rows
        .into_iter()
        .map(|(place, days)| {
            let program = Program {
                id: place.id.clone(),
                days,
                blocks: Vec::new(),
                groups: Vec::new(),
            };
            (program, place)
        })
        .unzip())
}

/// Each program's groups, division by division.
fn read_groups(
    setup: &Value,
    program_at: &HashMap<String, usize>,
    programs: &mut [Program],
) -> Read<()> {
    let divisions = sorted(
        setup,
        "divisions",
        |d| {
            let program = found(program_at, &id(d, "program")?, "program")?;
            Ok((Place::read(d)?, program))
        },
        |a, b| a.0.compare(&b.0),
    )?;
    let division_at: HashMap<String, usize> = divisions
        .iter()
        .enumerate()
        .map(|(at, (place, _))| (place.id.clone(), at))
        .collect();
    let groups = sorted(
        setup,
        "groups",
        |g| {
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
            Ok((at, Place::read(g)?, division, availability))
        },
        |a, b| a.0.cmp(&b.0).then_with(|| a.1.compare(&b.1)),
    )?;
    for (at, place, division, availability) in groups {
        let program = divisions.get(at).and_then(|(_, p)| programs.get_mut(*p));
        if let Some(program) = program {
            program.groups.push(Group {
                id: place.id,
                name: place.name,
                division,
                availability,
            });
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
    let rows = sorted(
        setup,
        "timeBlocks",
        |b| {
            let place = Place::read(b)?;
            let block = Block {
                id: place.id.clone(),
                name: place.name.clone(),
                start: read_as(b, "startTime", Clock::read)?,
                end: read_as(b, "endTime", Clock::read)?,
                part_of_day: read_as(b, "partOfDay", |part| match part {
                    "Morning" => Some(PartOfDay::Morning),
                    "Afternoon" => Some(PartOfDay::Afternoon),
                    _ => None,
                })?,
            };
            let program = found(program_at, &id(b, "program")?, "program")?;
            Ok((place, block, program))
        },
        |a, b| {
            a.1.start
                .cmp(&b.1.start)
                .then_with(|| a.0.compare_in_time(&b.0))
        },
    )?;
    let mut places = HashMap::new();
    for (place, block, at) in rows {
        if let Some(program) = programs.get_mut(at) {
            places.insert(place.id, (at, program.blocks.len()));
            program.blocks.push(block);
        }
    }
    Ok(places)
}

/// Who each recurring activity and elective set is for: each row one of them, and one division or
/// group.
fn read_who(setup: &Value) -> Read<HashMap<(Kind, String), Vec<Target>>> {
    let mut who: HashMap<_, Vec<Target>> = HashMap::new();
    for row in list(setup, "coverages")? {
        let whose = match (link(row, "recurringActivity")?, link(row, "electiveSet")?) {
            (Some(id), None) => (Kind::Recurring, id),
            (None, Some(id)) => (Kind::Electives, id),
            _ => return Err(missing("coverages")),
        };
        let target = match (link(row, "division")?, link(row, "group")?) {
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
    let rows = sorted(
        setup,
        field,
        |record| {
            let place = Place::read(record)?;
            let item = Item {
                kind,
                id: place.id.clone(),
                name: place.name.clone(),
            };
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
                location: link(record, "location")?,
                early,
            };
            Ok((place, set_time))
        },
        |a, b| {
            let program = |s: &SetTime| links.program_places.get(s.program);
            match (program(&a.1), program(&b.1)) {
                (Some(x), Some(y)) => x.by_order(y),
                _ => Ordering::Equal,
            }
            .then_with(|| a.0.compare(&b.0))
        },
    )?;
    Ok(rows.into_iter().map(|(_, set_time)| set_time).collect())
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
    let rows = sorted(
        setup,
        "electiveSets",
        |record| {
            let place = Place::read(record)?;
            let last = links.block(record, "lastTimeBlock")?;
            let days = days(record)?;
            let Some((program, first)) = links.block(record, "timeBlock")? else {
                return Ok(None);
            };
            // ELECT-7.5: until a later block of the same program; otherwise its block alone.
            let last = last
                .filter(|(of, at)| *of == program && *at > first)
                .map_or(first, |(_, at)| at);
            let item = Item {
                kind: Kind::Electives,
                id: place.id.clone(),
                name: place.name.clone(),
            };
            let set = ElectiveSet {
                who: links.who(&item),
                item,
                program,
                span: first..last + 1,
                days,
            };
            Ok(Some((place, set)))
        },
        |a, b| match (a, b) {
            (Some(a), Some(b)) => {
                a.1.span
                    .start
                    .cmp(&b.1.span.start)
                    .then_with(|| a.0.by_name(&b.0))
            }
            _ => a.is_some().cmp(&b.is_some()),
        },
    )?;
    Ok(rows.into_iter().flatten().map(|(_, set)| set).collect())
}

/// The season's weeks in date order, each with what is off in it.
fn read_weeks(setup: &Value) -> Read<Vec<Week>> {
    let mut off: HashMap<String, Off> = HashMap::new();
    for row in list(setup, "weekExceptions")? {
        let off = off.entry(id(row, "week")?).or_default();
        let mut named = 0;
        for (field, off) in [
            ("group", Some(&mut off.groups)),
            ("location", Some(&mut off.locations)),
            ("fixedActivity", Some(&mut off.fixed)),
            ("recurringActivity", Some(&mut off.recurring)),
            // An activity's closure is the week engine's: no set time is one.
            ("activity", None),
        ] {
            if let Some(id) = link(row, field)? {
                named += 1;
                off.map(|ids: &mut HashSet<String>| ids.insert(id));
            }
        }
        if named != 1 {
            return Err(missing("weekExceptions"));
        }
    }
    let rows = sorted(
        setup,
        "weeks",
        |w| {
            let place = Place::read(w)?;
            let week = Week {
                off: off.remove(&place.id).unwrap_or_default(),
                id: place.id.clone(),
                start: read_as(w, "startDate", Date::read)?,
                end: read_as(w, "endDate", Date::read)?,
            };
            Ok((place, week))
        },
        |a, b| {
            a.1.start
                .cmp(&b.1.start)
                .then_with(|| a.0.compare_in_time(&b.0))
        },
    )?;
    Ok(rows.into_iter().map(|(_, week)| week).collect())
}

fn read_special_dates(setup: &Value) -> Read<Vec<SpecialDate>> {
    list(setup, "specialDates")?
        .iter()
        .map(|row| {
            Ok(SpecialDate {
                week: id(row, "week")?,
                day: read_as(row, "day", Weekday::named)?,
                special_day: id(row, "specialDay")?,
            })
        })
        .collect()
}
