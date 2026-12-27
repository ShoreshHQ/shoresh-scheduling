//! The door's `otherProgramsUse`: what the season's other programs do in one week, for the places
//! and activities programs share (`OtherProgramUse` with `OtherProgramGrids` and
//! `OtherProgramSetTime`; PROG-4.1 to 4.3).

use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};

use crate::failure::{Failure, Problem};
use crate::grid::{activity_id, read_row};
use crate::js::compare_text;
use crate::order::sort_by;
use crate::seat_rules::{list, text};

use super::read::{id, read_season};
use super::season::{Off, Season, Week};

/// Answers `[{ date, startTime, endTime, locationId, activityId, groups, names }]`, what a camp's
/// `otherPrograms` holds (`read.rs`), in that order: how many groups of other programs are at a
/// place, or doing an activity, in one of their own time blocks, and what they do there by name.
///
/// A program counts by its week in `published` (`[{ program, days }]`, a day as a record keeps it),
/// cell by cell; on a day it has none, by its fixed and recurring activities where setup puts them,
/// both of two that overlap. The caller sends no draft. A group away, a place closed, and a fixed
/// or recurring activity off that week don't count; an activity off that week still does where it
/// is on a published week, though not at a place that is closed.
///
/// Refused as `startWeek` is, for a program or week that isn't there.
pub fn other_programs_use(request: &Value) -> Result<Value, Failure> {
    let program = id(request, "program")?;
    let week = id(request, "week")?;
    let season = read_season(request)?;
    let refused = |says| Failure::Refused {
        problem: Problem::of(says),
    };
    if !season.programs.iter().any(|p| p.id == program) {
        return Err(refused("programNotFound"));
    }
    let week = season
        .weeks
        .iter()
        .find(|w| w.id == week)
        .ok_or_else(|| refused("weekNotInSeason"))?;
    let setup = request.get("setup").unwrap_or(&Value::Null);
    let mut tally = Tally::default();
    let published = add_published(
        &mut tally,
        list(request, "published")?,
        &program,
        &Items::read(setup, &week.off)?,
    )?;
    add_set_times(&mut tally, &season, week, &program, &published);
    Ok(tally.answer())
}

/// One time block of one day, at a place, doing an activity.
struct Slot {
    date: String,
    start: String,
    end: String,
    location: Option<String>,
    activity: Option<String>,
}

impl Slot {
    /// Its parts as one text, in the order they are compared: NUL comes before all else a part holds.
    fn key(&self) -> String {
        [
            self.date.as_str(),
            &self.start,
            &self.end,
            self.location.as_deref().unwrap_or(""),
            self.activity.as_deref().unwrap_or(""),
        ]
        .join("\0")
    }
}

/// Each slot's groups, and what they do there, each name once. The maps and the one sort are kinds
/// the engine already has or shares, so the WebAssembly holds no copy of its own for each.
#[derive(Default)]
struct Tally {
    /// Where a slot is in `there`, by its key.
    at: HashMap<String, usize>,
    there: Vec<(Slot, usize, Vec<String>)>,
}

impl Tally {
    fn add(&mut self, slot: Slot, groups: usize, name: &str) {
        if groups == 0 || (slot.location.is_none() && slot.activity.is_none()) {
            return;
        }
        let next = self.there.len();
        let at = *self.at.entry(slot.key()).or_insert(next);
        if at == next {
            self.there.push((slot, 0, Vec::new()));
        }
        let Some((_, there, names)) = self.there.get_mut(at) else {
            return;
        };
        *there += groups;
        if !names.iter().any(|known| known == name) {
            names.push(name.to_owned());
        }
    }

    /// In one order whatever the request's: the same week always gives the same list.
    fn answer(self) -> Value {
        let mut keys: Vec<String> = self.at.keys().cloned().collect();
        sort_texts(&mut keys);
        keys.iter()
            .filter_map(|key| self.there.get(*self.at.get(key)?))
            .map(|(slot, groups, names)| {
                let mut names = names.clone();
                sort_texts(&mut names);
                json!({
                    "date": slot.date,
                    "startTime": slot.start,
                    "endTime": slot.end,
                    "locationId": slot.location,
                    "activityId": slot.activity,
                    "groups": groups,
                    "names": names,
                })
            })
            .collect()
    }
}

fn sort_texts(texts: &mut [String]) {
    sort_by(texts, |a, b| compare_text(a, b));
}

/// What a published cell may hold that counts: an activity, a fixed or a recurring one, by its kind's
/// letter and id, with its name and the place it is at as setup has it now, none while closed.
struct Items<'a> {
    off: &'a Off,
    /// Where each is in `held`, by its kind's letter and its id.
    at: HashMap<String, usize>,
    held: Vec<Held>,
}

struct Held {
    name: String,
    location: Option<String>,
}

impl<'a> Items<'a> {
    fn read(setup: &Value, off: &'a Off) -> Result<Self, Failure> {
        let (mut at, mut held) = (HashMap::new(), Vec::new());
        for (kind, records, off_now) in [
            ("A", "activities", None),
            ("F", "fixedActivities", Some(&off.fixed)),
            ("R", "recurringActivities", Some(&off.recurring)),
        ] {
            for record in list(setup, records)? {
                let id = id(record, "id")?;
                if off_now.is_some_and(|off| off.contains(&id)) {
                    continue;
                }
                let location = record
                    .get("location")
                    .and_then(Value::as_str)
                    .filter(|place| !off.locations.contains(*place));
                let name = text(record.get("name"), "name")?;
                let location = location.map(str::to_owned);
                at.insert(kind.to_owned() + &id, held.len());
                held.push(Held { name, location });
            }
        }
        Ok(Self { off, at, held })
    }

    /// What this item of a day is, if it counts: never an elective set, a trip or one gone from setup.
    fn of(&self, item: &Value) -> Option<&Held> {
        let field = |name| item.get(name).and_then(Value::as_str);
        let kind = field("kind").filter(|kind| kind.len() == 1)?;
        self.held
            .get(*self.at.get(&(kind.to_owned() + field("id")?))?)
    }
}

/// Counts the published weeks. Answers which program's which dates they hold (`program_day`).
fn add_published(
    tally: &mut Tally,
    published: &[Value],
    own: &str,
    items: &Items,
) -> Result<HashSet<String>, Failure> {
    let mut counted = HashSet::new();
    for schedule in published {
        let program = id(schedule, "program")?;
        if program == own {
            continue;
        }
        for day in list(schedule, "days")? {
            let date = text(day.get("date"), "date")?;
            let blocks = list(day, "blocks")?
                .iter()
                .map(|b| {
                    Ok((
                        text(b.get("startTime"), "startTime")?,
                        text(b.get("endTime"), "endTime")?,
                    ))
                })
                .collect::<Result<Vec<_>, Failure>>()?;
            for (group, row) in list(day, "groups")?.iter().zip(list(day, "rows")?) {
                if items.off.groups.contains(&id(group, "id")?) {
                    continue;
                }
                for (cell, (start, end)) in
                    read_row(Some(row), day.get("items")).iter().zip(&blocks)
                {
                    let Some(cell) = cell else { continue };
                    let Some(held) = items.of(&cell.item) else {
                        continue;
                    };
                    let slot = Slot {
                        date: date.clone(),
                        start: start.clone(),
                        end: end.clone(),
                        location: held.location.clone(),
                        activity: activity_id(&cell.item)
                            .and_then(Value::as_str)
                            .map(str::to_owned),
                    };
                    tally.add(slot, 1, &held.name);
                }
            }
            counted.insert(program_day(&program, &date));
        }
    }
    Ok(counted)
}

/// One program's one date as one text: a date is always as long, so no two are the same.
fn program_day(program: &str, date: &str) -> String {
    [date, program].join(" ")
}

/// Counts the other programs' fixed and recurring activities with a place, on each day of the week
/// no published schedule counted: each group at camp in the block, wherever another set time is.
fn add_set_times(
    tally: &mut Tally,
    season: &Season,
    week: &Week,
    own: &str,
    published: &HashSet<String>,
) {
    for item in season.set_times.iter().filter(|item| week.runs(item)) {
        let (Some(program), Some(location)) =
            (season.programs.get(item.program), item.location.as_ref())
        else {
            continue;
        };
        if program.id == own || week.off.locations.contains(location) {
            continue;
        }
        for date in week.start.to(week.end) {
            let text = date.text();
            if !item.runs_on(program, date.weekday())
                || published.contains(&program_day(&program.id, &text))
            {
                continue;
            }
            let span = item.span_on(program, date.weekday());
            for block in program.blocks.get(span).unwrap_or_default() {
                let groups = program.groups.iter().filter(|group| {
                    item.who.covers(group) && group.at_camp_in(block) && week.has_group(&group.id)
                });
                let slot = Slot {
                    date: text.clone(),
                    start: block.start.text(),
                    end: block.end.text(),
                    location: Some(location.clone()),
                    activity: None,
                };
                tally.add(slot, groups.count(), &item.item.name);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    //! The camps and answers of today's Apex test (`GeneratedOtherProgramsTest`), through the door.

    use serde_json::{Value, json};

    const TEEN_DAYS: [&str; 4] = ["Monday", "Tuesday", "Wednesday", "Thursday"];

    /// Main beside Teens, whose own time blocks cut across Main's, in the week of 2026-06-29.
    fn setup() -> Value {
        let block = |id: &str, program: &str, from: &str, to: &str, part: &str| json!({ "id": id, "name": id, "program": program, "startTime": from, "endTime": to, "partOfDay": part });
        json!({
            "programs": [
                { "id": "Main", "name": "Main", "days": TEEN_DAYS },
                { "id": "Teens", "name": "Teens", "days": TEEN_DAYS }
            ],
            "weeks": [{ "id": "w1", "name": "Week 1", "startDate": "2026-06-29", "endDate": "2026-07-02" }],
            "divisions": [
                { "id": "Juniors", "name": "Juniors", "program": "Main" },
                { "id": "Teen groups", "name": "Teen groups", "program": "Teens" }
            ],
            "groups": [
                { "id": "Bunk 1", "name": "Bunk 1", "division": "Juniors" },
                { "id": "Teen 1", "name": "Teen 1", "division": "Teen groups" },
                { "id": "Teen 2", "name": "Teen 2", "division": "Teen groups" }
            ],
            "timeBlocks": [
                block("Period 2", "Main", "10:00", "10:45", "Morning"),
                block("Swim hour", "Teens", "10:30", "11:15", "Morning"),
                block("Afternoon", "Teens", "13:00", "13:45", "Afternoon"),
                block("Rest hour", "Teens", "14:00", "14:45", "Afternoon")
            ],
            "locations": [
                { "id": "Pool", "name": "Pool" },
                { "id": "Gym", "name": "Gym" },
                { "id": "Field A", "name": "Field A" }
            ],
            "activities": [
                { "id": "Swim", "name": "Swim", "location": "Pool" },
                { "id": "Soccer", "name": "Soccer", "location": "Field A" }
            ],
            "fixedActivities": [],
            "recurringActivities": [],
            "electiveSets": [],
            "coverages": [],
            "weekExceptions": [],
            "specialDates": []
        })
    }

    fn with(changes: &[(&str, Value)]) -> Value {
        let mut setup = setup();
        for (list, rows) in changes {
            setup[*list] = rows.clone();
        }
        setup
    }

    fn set_time(name: &str, block: &str, location: &str, more: &Value) -> Value {
        let mut row = json!({ "id": name, "name": name, "program": "Teens", "timeBlock": block, "location": location });
        for (field, value) in more.as_object().unwrap() {
            row[field] = value.clone();
        }
        row
    }

    /// Teens' week with only its Monday, holding these items in these rows.
    fn monday(items: &[(&str, &str)], rows: [&str; 2]) -> Value {
        let at = |from: &str, to: &str| json!({ "startTime": from, "endTime": to });
        let items: Vec<Value> = items
            .iter()
            .map(|(kind, id)| json!({ "kind": kind, "id": id, "name": "As it was called then" }))
            .collect();
        json!([{ "program": "Teens", "days": [{
            "date": "2026-06-29",
            "blocks": [at("10:30", "11:15"), at("13:00", "13:45"), at("14:00", "14:45")],
            "groups": [{ "id": "Teen 1" }, { "id": "Teen 2" }],
            "items": items,
            "rows": rows
        }] }])
    }

    fn ask(program: &str, week: &str, setup: &Value, published: &Value) -> Value {
        let request = json!({
            "call": "otherProgramsUse", "program": program, "week": week, "setup": setup, "published": published
        });
        serde_json::from_str(&crate::answer(&request.to_string())).unwrap()
    }

    /// "06-29 10:30-11:15 Pool Swim x1 [Swim]", a line an entry, in the order answered.
    fn lines(setup: &Value, published: &Value) -> Vec<String> {
        let reply = ask("Main", "w1", setup, published);
        let entries = reply["answer"].as_array().unwrap().iter();
        entries
            .map(|e| {
                let said = |field: &str| e[field].as_str().unwrap_or("-").to_owned();
                let names: Vec<&str> = e["names"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .filter_map(Value::as_str)
                    .collect();
                format!(
                    "{} {}-{} {} {} x{} [{}]",
                    said("date").trim_start_matches("2026-"),
                    said("startTime"),
                    said("endTime"),
                    said("locationId"),
                    said("activityId"),
                    e["groups"],
                    names.join(", ")
                )
            })
            .collect()
    }

    #[test]
    fn prog_4_3_a_published_week_counts_at_its_own_times_and_setup_on_the_other_days() {
        let setup = with(&[
            (
                "fixedActivities",
                json!([set_time("Teen lunch", "Rest hour", "Gym", &json!({}))]),
            ),
            (
                "recurringActivities",
                json!([set_time(
                    "Canoe",
                    "Swim hour",
                    "Field A",
                    &json!({ "length": 2, "days": ["Monday", "Tuesday"] })
                )]),
            ),
            (
                "coverages",
                json!([{ "recurringActivity": "Canoe", "group": "Teen 1" }]),
            ),
        ]);
        assert_eq!(
            lines(&setup, &monday(&[("A", "Swim")], ["1,,", ",,"])),
            [
                "06-29 10:30-11:15 Pool Swim x1 [Swim]",
                "06-30 10:30-11:15 Field A - x1 [Canoe]",
                "06-30 13:00-13:45 Field A - x1 [Canoe]",
                "06-30 14:00-14:45 Gym - x2 [Teen lunch]",
                "07-01 14:00-14:45 Gym - x2 [Teen lunch]",
                "07-02 14:00-14:45 Gym - x2 [Teen lunch]",
            ]
        );
    }

    #[test]
    fn a_group_away_a_place_closed_or_a_set_time_off_that_week_does_not_count() {
        let setup = with(&[
            (
                "fixedActivities",
                json!([
                    set_time("Teen lunch", "Afternoon", "Gym", &json!({})),
                    set_time("Morning dip", "Swim hour", "Gym", &json!({})),
                    set_time("Drills", "Rest hour", "Field A", &json!({}))
                ]),
            ),
            (
                "weekExceptions",
                json!([
                    { "week": "w1", "group": "Teen 2" },
                    { "week": "w1", "fixedActivity": "Morning dip" },
                    { "week": "w1", "location": "Field A" }
                ]),
            ),
        ]);
        let lunches = ["06-29", "06-30", "07-01", "07-02"]
            .map(|day| format!("{day} 13:00-13:45 Gym - x1 [Teen lunch]"));
        assert_eq!(lines(&setup, &json!([])), lunches);
        // Published, the same are left out; soccer is still played, though not at its closed field.
        let held = [("A", "Soccer"), ("F", "Morning dip"), ("A", "Swim")];
        assert_eq!(
            lines(&setup, &monday(&held, ["1,2,", "3,,"]))[..2],
            [
                "06-29 10:30-11:15 - Soccer x1 [Soccer]",
                "06-30 13:00-13:45 Gym - x1 [Teen lunch]"
            ]
        );
    }

    #[test]
    fn published_cells_carry_on_and_set_times_count_at_their_place() {
        let setup = with(&[
            (
                "fixedActivities",
                json!([set_time("Morning dip", "Swim hour", "Gym", &json!({}))]),
            ),
            (
                "recurringActivities",
                json!([set_time(
                    "Canoe",
                    "Rest hour",
                    "Field A",
                    &json!({ "days": ["Monday"] })
                )]),
            ),
        ]);
        let held = [("A", "Swim"), ("R", "Canoe"), ("F", "Morning dip")];
        assert_eq!(
            lines(&setup, &monday(&held, ["1,^,2", "3,,"])),
            [
                "06-29 10:30-11:15 Gym - x1 [Morning dip]",
                "06-29 10:30-11:15 Pool Swim x1 [Swim]",
                "06-29 13:00-13:45 Pool Swim x1 [Swim]",
                "06-29 14:00-14:45 Field A - x1 [Canoe]",
                "06-30 10:30-11:15 Gym - x2 [Morning dip]",
                "07-01 10:30-11:15 Gym - x2 [Morning dip]",
                "07-02 10:30-11:15 Gym - x2 [Morning dip]",
            ]
        );
    }

    #[test]
    fn a_recurring_activity_covers_who_it_names_and_only_groups_at_camp() {
        let mut setup = with(&[
            (
                "recurringActivities",
                json!([
                    set_time("Choir", "Afternoon", "Gym", &json!({ "days": ["Tuesday"] })),
                    set_time(
                        "Hike",
                        "Swim hour",
                        "Field A",
                        &json!({ "days": ["Wednesday"] })
                    )
                ]),
            ),
            (
                "coverages",
                json!([{ "recurringActivity": "Hike", "division": "Teen groups" }]),
            ),
        ]);
        setup["groups"][2]["availability"] = json!("MorningOnly");
        assert_eq!(
            lines(&setup, &json!([])),
            [
                "06-30 13:00-13:45 Gym - x1 [Choir]",
                "07-01 10:30-11:15 Field A - x2 [Hike]"
            ]
        );
    }

    /// An empty published day is that day's word (nothing from setup), and what isn't set up as an
    /// activity, or is gone since, is nowhere. One off this week still counts where it is.
    #[test]
    fn what_a_published_day_says_and_what_counts_nowhere() {
        let mut setup = with(&[(
            "recurringActivities",
            json!([set_time(
                "Canoe",
                "Rest hour",
                "Field A",
                &json!({ "days": ["Monday"] })
            )]),
        )]);
        assert!(lines(&setup, &monday(&[], [",,", ",,"])).is_empty());
        let held = [("E", "Swim"), ("T", "Swim"), ("A", "Gone")];
        assert!(lines(&setup, &monday(&held, ["1,2,3", ",,"])).is_empty());
        setup["weekExceptions"] = json!([{ "week": "w1", "activity": "Swim" }]);
        assert_eq!(
            lines(&setup, &monday(&[("A", "Swim")], ["1,,", ",,"])),
            ["06-29 10:30-11:15 Pool Swim x1 [Swim]"]
        );
    }

    /// Two set times at one place and time both count, by name in order; early blocks are held only
    /// on their day (CORE-3.7).
    #[test]
    fn set_times_that_overlap_both_count_and_an_early_day_is_early() {
        let setup = with(&[(
            "fixedActivities",
            json!([
                set_time(
                    "Rest",
                    "Rest hour",
                    "Gym",
                    &json!({ "earlyDay": "Tuesday", "earlyBlocks": 1 })
                ),
                set_time("Quiet", "Rest hour", "Gym", &json!({}))
            ]),
        )]);
        assert_eq!(
            lines(&setup, &json!([]))[..3],
            [
                "06-29 14:00-14:45 Gym - x4 [Quiet, Rest]",
                "06-30 13:00-13:45 Gym - x2 [Rest]",
                "06-30 14:00-14:45 Gym - x4 [Quiet, Rest]"
            ]
        );
    }

    /// Both groups at one thing are one entry with its name once; a recurring activity off this week
    /// is nowhere, and neither is one with no place, which nobody else could be in the way of.
    #[test]
    fn a_published_name_is_said_once_and_one_off_or_nowhere_not_at_all() {
        let mut nowhere = set_time("Lineup", "Rest hour", "Gym", &json!({}));
        nowhere["location"] = Value::Null;
        let canoe = set_time(
            "Canoe",
            "Afternoon",
            "Field A",
            &json!({ "days": ["Monday"] }),
        );
        let setup = with(&[
            ("fixedActivities", json!([nowhere])),
            ("recurringActivities", json!([canoe])),
            (
                "weekExceptions",
                json!([{ "week": "w1", "recurringActivity": "Canoe" }]),
            ),
        ]);
        let held = [("A", "Swim"), ("R", "Canoe"), ("F", "Lineup")];
        assert_eq!(
            lines(&setup, &monday(&held, ["1,2,3", "1,,"])),
            ["06-29 10:30-11:15 Pool Swim x2 [Swim]"]
        );
    }

    #[test]
    fn a_program_never_counts_itself() {
        let setup = with(&[(
            "fixedActivities",
            json!([set_time("Teen lunch", "Afternoon", "Gym", &json!({}))]),
        )]);
        let published = monday(&[("A", "Swim")], ["1,,", ",,"]);
        assert_eq!(
            ask("Teens", "w1", &setup, &published),
            json!({ "answer": [] })
        );
    }

    #[test]
    fn what_is_not_there_is_refused() {
        let refused =
            |says| json!({ "failure": { "kind": "refused", "problem": { "says": says } } });
        let none = json!([]);
        assert_eq!(
            ask("Gone", "w1", &setup(), &none),
            refused("programNotFound")
        );
        assert_eq!(
            ask("Main", "w9", &setup(), &none),
            refused("weekNotInSeason")
        );
    }
}
