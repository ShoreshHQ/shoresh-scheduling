//! What a run's campers chose, read from their choices as the camp keeps them (ELECT-2.10; ADR 0017
//! choice 16): which time each choice is for, by the day's name and the time block's name, number or
//! start (ADR 0018 choice 30), and each linked choice, a copy for each division it applies to (ADR 0016
//! "Slice E8"). A request with `saved` in it is seated by what is read here ([`Saved::fill`]), and
//! what is said of the choices ([`Saved::said`]) is the same reading, so the two can't differ.
//!
//! The rule is today's (`lwc/electiveSeats` `choiceTimes.js`, `linked.js`), held to it by
//! `rulebook/cases/seatChoices` and by random runs (`rulebook/differential/__tests__/seatChoices.test.js`).

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value, json};

use super::camp::Camp;
use super::choices::{Choices, Held};
use super::read::{Choice, Kind, Linked, LinkedTime, Request, id, missing, opt_id, opt_text, rows};
use crate::failure::Failure;
use crate::js::{js_space, num, string_to_number, text, to_number, truthy};
use crate::patterns::fold_name;
use crate::seat_saves::weekday_of;

/// A run's choices, read.
pub struct Saved<'a> {
    campers: Vec<Camper<'a>>,
    linked: Vec<LinkedChoice<'a>>,
}

/// A time of the run, with every name a choice may call it by.
struct Time<'a> {
    id: &'a str,
    weekday: &'static str,
    /// Its day's names, folded: "Tuesday", "Tue", and "Day 2" in a season that numbers its days.
    days: Vec<String>,
    block: &'a str,
    /// Its time block's name and start ("12:30"), folded.
    blocks: Vec<String>,
    division: Option<&'a str>,
}

struct Camper<'a> {
    id: &'a str,
    /// The times they take, in the week's order (places in the run's times).
    takes: Vec<&'a str>,
    /// `None`: not a list of choices, which is never taken for none.
    chose: Option<Vec<Chosen<'a>>>,
}

/// One choice, as it was saved and as it counts.
struct Chosen<'a> {
    saved: Value,
    /// The time it is for; `None` for the whole week.
    time: Option<&'a str>,
    /// Why it is for the whole week though it names a day or a time block.
    away: Option<Away>,
    /// The linked choice it asks for: its key, and what it is of (whatever activity was saved with it).
    asks: Option<(String, &'a str)>,
    /// The periods of that one its camper takes, where its activity is ranked by itself.
    periods: Vec<&'a str>,
    /// The linked choice it named, which isn't for this camper: it counts as its activity.
    uncovered: Option<&'a str>,
}

#[derive(Clone, Copy)]
enum Away {
    /// It names a day with no time block, or the other way round.
    HalfSaid,
    NotOnSchedule,
}

/// A linked choice that can be used: its offering confirmed, and with a period.
struct LinkedChoice<'a> {
    id: &'a str,
    key: String,
    name: Option<&'a str>,
    offering: &'a str,
    activity: &'a str,
    copies: Vec<Copy<'a>>,
    /// Its periods, "Tuesday|<block>".
    periods: Vec<String>,
}

/// A linked choice as one division has it.
struct Copy<'a> {
    id: String,
    division: Option<&'a str>,
    periods: Vec<Period<'a>>,
}

struct Period<'a> {
    weekday: &'a str,
    block: &'a str,
    /// Its time in the run, or a name no time has.
    time: Result<&'a str, String>,
}

impl Period<'_> {
    fn time(&self) -> &str {
        match &self.time {
            Ok(time) => time,
            Err(none) => none,
        }
    }
}

fn period_key(weekday: &str, block: &str) -> String {
    format!("{weekday}|{block}")
}

impl<'a> Saved<'a> {
    /// What the request holds as `saved`; `None` for a request that brings its choices read.
    pub fn read(input: &'a Value) -> Result<Option<Self>, Failure> {
        let saved = match input.get("saved") {
            None | Some(Value::Null) => return Ok(None),
            Some(saved) if saved.is_object() => saved,
            Some(_) => return Err(missing("saved")),
        };
        let times = rows(saved, "times", time)?;
        let linked = linked_choices(saved, &times)?;
        let at: HashMap<&str, &Time> = times.iter().map(|t| (t.id, t)).collect();
        let campers = rows(saved, "campers", |c| {
            let takes = c.get("times").and_then(Value::as_array);
            let takes: Option<Vec<&Time>> = takes
                .ok_or_else(|| missing("times"))?
                .iter()
                .map(|t| at.get(t.as_str()?).copied())
                .collect();
            let takes = takes.ok_or_else(|| missing("times"))?;
            let choices = choices_of(opt_text(c, "choices")?);
            Ok(Camper {
                id: id(c, "id")?,
                chose: choices.map(|all| {
                    let each = all.into_iter();
                    each.map(|saved| chosen(saved, &takes, &linked)).collect()
                }),
                takes: takes.iter().map(|t| t.id).collect(),
            })
        })?;
        Ok(Some(Saved { campers, linked }))
    }

    /// Puts the choices and linked choices in a request, as the seating takes them. Choices in no order
    /// are a tie among equals: rank 1, never an order.
    pub fn fill<'b>(&'b self, request: &mut Request<'b>) {
        request.choices.clear();
        for camper in &self.campers {
            for chosen in camper.chose.iter().flatten() {
                let row = |key: Option<&'b str>, time: Option<&'b str>| Choice {
                    camper: Some(camper.id),
                    key,
                    linked: None,
                    time,
                    rank: chosen.rank(),
                    kind: chosen.kind(),
                };
                match &chosen.asks {
                    None => request.choices.push(row(chosen.activity(), chosen.time)),
                    // The linked choice, and its activity at each of its periods: a camper who can't
                    // have it whole still has it ranked one period at a time.
                    Some((key, activity)) => {
                        request.choices.push(row(Some(key), chosen.time));
                        let periods = chosen.periods.iter();
                        let each = periods.map(|time| row(Some(activity), Some(time)));
                        request.choices.extend(each);
                    }
                }
            }
        }
        request.linked.clear();
        request.linked_times.clear();
        for linked in &self.linked {
            for copy in &linked.copies {
                request.linked.push(Linked {
                    id: &copy.id,
                    key: Some(&linked.key),
                    name: linked.name.unwrap_or(&linked.key),
                });
                let each = copy.periods.iter().map(|period| LinkedTime {
                    linked: &copy.id,
                    time: period.time(),
                    activity: linked.activity,
                    offering: linked.offering,
                });
                request.linked_times.extend(each);
            }
        }
    }

    /// What was read, added to an answer: each camper's choices with the time each is for and how they
    /// ranked each activity then, by the `ranked` the seating went by, and what the linked choices can't give.
    pub fn say(
        &self,
        request: &Request,
        camp: &Camp,
        ranked: &Choices,
        answer: &mut Map<String, Value>,
    ) {
        let offered: HashSet<(&str, &str)> = request
            .offerings
            .iter()
            .map(|o| (o.time, o.named))
            .collect();
        let mut uncovered: Vec<Value> = Vec::new();
        let mut campers: Vec<Value> = Vec::new();
        for camper in &self.campers {
            let mut said: HashSet<&str> = HashSet::new();
            for linked in camper.chose.iter().flatten().filter_map(|c| c.uncovered) {
                if said.insert(linked) {
                    uncovered.push(json!({ "camperId": camper.id, "linkedChoiceId": linked }));
                }
            }
            campers.push(camper.to_json(&self.linked, camp, ranked));
        }
        let gaps = self.linked.iter().flat_map(|l| l.gaps(&offered)).collect();
        let linked = self.linked.iter().map(LinkedChoice::to_json).collect();
        answer.insert("campers".into(), Value::Array(campers));
        answer.insert("uncovered".into(), Value::Array(uncovered));
        answer.insert("linked".into(), Value::Array(linked));
        answer.insert("gaps".into(), Value::Array(gaps));
    }
}

impl Camper<'_> {
    fn to_json(&self, linked: &[LinkedChoice], camp: &Camp, ranked: &Choices) -> Value {
        let read = match &self.chose {
            None => "unreadable",
            Some(all) if all.is_empty() => "none",
            Some(_) => "some",
        };
        let all = || self.chose.iter().flatten();
        let choices: Vec<Value> = all().map(Chosen::to_json).collect();
        let mut seen: HashSet<&str> = HashSet::new();
        // What they named, then what a linked choice they named is of.
        let of_linked = linked.iter().map(|l| l.activity);
        let activities = all().filter_map(Chosen::activity).chain(of_linked);
        let once = activities.filter(|activity| seen.insert(activity));
        let ranks: Vec<Value> = once
            .flat_map(|activity| self.ranks(activity, camp, ranked))
            .collect();
        json!({ "id": self.id, "read": read, "choices": choices, "ranks": ranks })
    }

    /// How they ranked an activity at the times they take: a row for each rank, with its times.
    fn ranks(&self, activity: &str, camp: &Camp, ranked: &Choices) -> Vec<Value> {
        let Some(camper) = camp.camper(self.id) else {
            return Vec::new();
        };
        let held_at = |id: &str| ranked.at(camper, Some(activity), camp.time(id)?);
        let mut rows: Vec<(Held, Vec<&str>)> = Vec::new();
        for id in &self.takes {
            let Some(held) = held_at(id) else {
                continue;
            };
            let alike = |row: &Held| row.rank == held.rank && row.kind == held.kind;
            match rows.iter_mut().find(|(row, _)| alike(row)) {
                Some((_, times)) => times.push(id),
                None => rows.push((held, vec![id])),
            }
        }
        let each = rows.into_iter().map(|(held, times)| {
            json!({
                "activityId": activity,
                "rank": num(held.rank),
                "kind": held.kind.map(Kind::as_str),
                "timeIds": times,
            })
        });
        each.collect()
    }
}

impl Chosen<'_> {
    fn activity(&self) -> Option<&str> {
        self.saved.get("a").and_then(Value::as_str)
    }

    fn kind(&self) -> Option<Kind> {
        match self.saved.get("k").and_then(Value::as_str) {
            Some("ranked") => Some(Kind::Ordered),
            Some("cell") => Some(Kind::Cell),
            Some("unordered") => Some(Kind::Unordered),
            _ => None,
        }
    }

    /// 1 for a choice in no order, or with no rank; none for a rank that is no number.
    fn rank(&self) -> Option<f64> {
        match self.saved.get("r") {
            Some(rank) if !rank.is_null() && self.kind() != Some(Kind::Unordered) => {
                Some(to_number(rank)).filter(|rank| rank.is_finite())
            }
            _ => Some(1.0),
        }
    }

    fn to_json(&self) -> Value {
        let mut row = Map::new();
        row.insert("choice".into(), self.saved.clone());
        row.insert("timeId".into(), self.time.into());
        if let Some(away) = self.away {
            let away = match away {
                Away::HalfSaid => "halfSaid",
                Away::NotOnSchedule => "notOnSchedule",
            };
            row.insert("away".into(), away.into());
        }
        Value::Object(row)
    }
}

impl LinkedChoice<'_> {
    /// The times it holds, each once.
    fn times(&self) -> Vec<&str> {
        let mut seen: HashSet<&str> = HashSet::new();
        let periods = self.copies.iter().flat_map(|copy| &copy.periods);
        let times = periods.filter_map(|period| period.time.as_ref().ok().copied());
        times.filter(|time| seen.insert(time)).collect()
    }

    fn to_json(&self) -> Value {
        json!({ "id": self.id, "timeIds": self.times() })
    }

    /// The periods a division can't be given: not on this schedule, or its offering not offered then.
    fn gaps(&self, offered: &HashSet<(&str, &str)>) -> Vec<Value> {
        let mut gaps = Vec::new();
        for copy in &self.copies {
            for period in &copy.periods {
                let why = match period.time {
                    Err(_) => "missing",
                    Ok(time) if !offered.contains(&(time, self.offering)) => "closed",
                    Ok(_) => continue,
                };
                gaps.push(json!({
                    "id": self.id,
                    "divisionId": copy.division,
                    "weekday": period.weekday,
                    "blockId": period.block,
                    "why": why,
                }));
            }
        }
        gaps
    }
}

// ---- Reading ----

fn time(t: &Value) -> Result<Time<'_>, Failure> {
    let weekday = weekday_of(opt_text(t, "day")?.ok_or_else(|| missing("day"))?);
    let short = weekday.get(..3).unwrap_or(weekday);
    let mut days = vec![fold_name(weekday), fold_name(short)];
    days.extend(opt_text(t, "dayNumber")?.map(fold_name));
    let mut blocks = vec![fold_name(opt_text(t, "blockName")?.unwrap_or_default())];
    blocks.extend(opt_text(t, "startTime")?.and_then(start));
    Ok(Time {
        id: id(t, "id")?,
        weekday,
        days,
        block: id(t, "blockId")?,
        blocks,
        division: opt_id(t, "divisionId")?,
    })
}

/// A start as a sheet writes it, folded: "13:05" is "1:05", so "105".
fn start(clock: &str) -> Option<String> {
    let mut parts = clock.split(':').map(string_to_number);
    let (hour, minute) = (parts.next()?, parts.next()?);
    let hour = if hour % 12.0 == 0.0 {
        12.0
    } else {
        hour % 12.0
    };
    Some(format!("{hour}{minute:02}"))
}

/// A camper's saved choices that name an activity; `None` when they are not a list of choices.
fn choices_of(saved: Option<&str>) -> Option<Vec<Value>> {
    let saved = saved.unwrap_or_default();
    if saved.trim_matches(js_space).is_empty() {
        return Some(Vec::new());
    }
    let Ok(Value::Array(all)) = serde_json::from_str(saved) else {
        return None;
    };
    // An empty entry names nothing.
    if !all.iter().all(|c| c.is_null() || c.is_object()) {
        return None;
    }
    Some(all.into_iter().filter(|c| truthy(c.get("a"))).collect())
}

fn chosen<'a>(saved: Value, takes: &[&Time<'a>], linked: &[LinkedChoice<'a>]) -> Chosen<'a> {
    let written = |field: &str| Some(saved.get(field)).filter(|v| truthy(*v)).map(text);
    let (time, away) = match (written("d"), written("p")) {
        (None, None) => (None, None),
        (Some(day), Some(period)) => {
            let (day, periods) = (fold_name(&day), names_of(&period));
            let named = |t: &&&Time| {
                t.days.contains(&day) && t.blocks.iter().any(|block| periods.contains(block))
            };
            let found = takes.iter().find(named).map(|t| t.id);
            (found, found.is_none().then_some(Away::NotOnSchedule))
        }
        _ => (None, Some(Away::HalfSaid)),
    };
    let named = saved.get("l").and_then(Value::as_str);
    let named = named.and_then(|id| linked.iter().rfind(|l| l.id == id));
    let covers = |l: &&LinkedChoice| {
        let times = l.times();
        takes.iter().any(|t| times.contains(&t.id))
    };
    let asked = named.filter(covers);
    let its = |t: &&&Time| {
        let period = period_key(t.weekday, t.block);
        asked.is_some_and(|l| l.periods.contains(&period)) && time.is_none_or(|time| time == t.id)
    };
    Chosen {
        time,
        away,
        asks: asked.map(|l| (l.key.clone(), l.activity)),
        periods: takes.iter().filter(its).map(|t| t.id).collect(),
        uncovered: named.filter(|_| asked.is_none()).map(|l| l.id),
        saved,
    }
}

/// A period's names, folded: a bare number is that "Period" or "Block" too, and "Period 2" is "2" (desktop
/// `preferenceCoordinateKeys.js`).
fn names_of(period: &str) -> Vec<String> {
    let raw = period.trim_matches(js_space);
    let is_number = |t: &str| !t.is_empty() && t.bytes().all(|b| b.is_ascii_digit());
    let mut names = vec![fold_name(raw)];
    if is_number(raw) {
        names.extend([format!("period{raw}"), format!("block{raw}")]);
    }
    for word in ["period", "block"] {
        if raw
            .get(..word.len())
            .is_some_and(|w| w.eq_ignore_ascii_case(word))
        {
            let bare = raw.get(word.len()..).unwrap_or_default();
            let bare = bare.trim_start_matches(js_space);
            names.extend(is_number(bare).then(|| bare.to_owned()));
        }
    }
    names
}

/// The linked choices that can be used, each a copy for every division it applies to that has one of its
/// periods, in the order the run's times name the divisions.
fn linked_choices<'a>(
    saved: &'a Value,
    times: &[Time<'a>],
) -> Result<Vec<LinkedChoice<'a>>, Failure> {
    let confirmed = rows(saved, "offerings", |o| {
        Ok((id(o, "id")?, id(o, "activityId")?))
    })?;
    let confirmed: HashMap<&str, &str> = confirmed.into_iter().collect();
    let mut divisions: Vec<Option<&str>> = Vec::new();
    for t in times {
        if !divisions.contains(&t.division) {
            divisions.push(t.division);
        }
    }
    let all = rows(saved, "linkedChoices", |l| {
        let mut periods: Vec<(&str, &str)> = Vec::new();
        for period in rows(l, "periods", |p| Ok((id(p, "weekday")?, id(p, "blockId")?)))? {
            if !periods.contains(&period) {
                periods.push(period);
            }
        }
        let (linked, offering) = (id(l, "id")?, opt_id(l, "offeringId")?);
        let named = l.get("divisionIds").and_then(Value::as_array);
        let is_named = |division: Option<&str>| {
            named.is_some_and(|all| all.iter().any(|d| d.as_str() == division))
        };
        let applies = opt_text(l, "appliesTo")?;
        let Some((offering, activity)) = offering.and_then(|o| Some((o, *confirmed.get(o)?)))
        else {
            return Ok(None);
        };
        if periods.is_empty() {
            return Ok(None);
        }
        let mut copies = Vec::new();
        for division in &divisions {
            let is_for = match applies {
                Some("OnlyThese") => is_named(*division),
                Some("AllExcept") => !is_named(*division),
                _ => true,
            };
            let time_of = |weekday: &str, block: &str| {
                times
                    .iter()
                    .rfind(|t| t.weekday == weekday && t.block == block && t.division == *division)
            };
            if !is_for || !periods.iter().any(|(w, b)| time_of(w, b).is_some()) {
                continue;
            }
            let said = division.unwrap_or("null");
            let each = periods.iter().map(|&(weekday, block)| Period {
                weekday,
                block,
                time: time_of(weekday, block)
                    .map(|t| t.id)
                    .ok_or_else(|| format!("missing|{weekday}|{block}|{said}")),
            });
            copies.push(Copy {
                id: format!("{linked}|{said}"),
                division: *division,
                periods: each.collect(),
            });
        }
        Ok(Some(LinkedChoice {
            id: linked,
            key: format!("linked|{linked}"),
            name: opt_text(l, "name")?,
            offering,
            activity,
            copies,
            periods: periods.iter().map(|(w, b)| period_key(w, b)).collect(),
        }))
    })?;
    Ok(all.into_iter().flatten().collect())
}
