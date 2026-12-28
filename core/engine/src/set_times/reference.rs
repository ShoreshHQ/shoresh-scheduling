//! Tests only: today's Apex, line for line, over the same request. It is a reading of
//! `SetTimePlanReader`, `SetTimePlan`, `BlankWeek`, `BlankDay`, `ElectiveSetTimes`,
//! `ElectiveSetPlacing`, `SpecialDaySeed`, `SpecialDayStart` and the three clash finders, not the
//! Apex itself: a rule misread here and in the core alike is caught only by the recorded cases.
//! Kept apart from the core on purpose: it reads the JSON itself and shares no function with it.

use std::cmp::Ordering;
use std::collections::BTreeSet;

use serde_json::{Value, json};

const WEEKDAYS: [&str; 7] = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
];

fn rows<'a>(setup: &'a Value, list: &str) -> Vec<&'a Value> {
    setup[list].as_array().unwrap().iter().collect()
}

fn lower(v: &Value) -> String {
    v.as_str().unwrap_or_default().to_lowercase()
}

fn nulls_last(a: &Value, b: &Value) -> Ordering {
    let key = |v: &Value| v.as_i64().unwrap_or(i64::MAX);
    key(a).cmp(&key(b))
}

fn nulls_first(a: &Value, b: &Value) -> Ordering {
    let key = |v: &Value| v.as_i64().unwrap_or(i64::MIN);
    key(a).cmp(&key(b))
}

fn text(a: &Value, b: &Value) -> Ordering {
    a.as_str().cmp(&b.as_str())
}

/// `ORDER BY SortOrder__c NULLS LAST, Name`: the id is not a key of its own.
fn order_and_name(a: &Value, b: &Value) -> Ordering {
    nulls_last(&a["sortOrder"], &b["sortOrder"]).then(lower(&a["name"]).cmp(&lower(&b["name"])))
}

/// `ORDER BY SortOrder__c NULLS LAST, Name, Id`.
fn setup_order(a: &Value, b: &Value) -> Ordering {
    order_and_name(a, b).then(text(&a["id"], &b["id"]))
}

fn by_id<'a>(setup: &'a Value, list: &str, id: &Value) -> &'a Value {
    let found = rows(setup, list).into_iter().find(|r| r["id"] == *id);
    found.unwrap_or(&Value::Null)
}

fn ticked(record: &Value, day: &str) -> bool {
    record["days"].as_array().unwrap().contains(&json!(day))
}

fn at_camp(group: &Value, block: &Value) -> bool {
    match group["availability"].as_str() {
        Some("MorningOnly") => block["partOfDay"] == "Morning",
        availability => availability != Some("AfternoonOnly") || block["partOfDay"] == "Afternoon",
    }
}

struct Item<'a> {
    kind: &'static str,
    record: &'a Value,
    program: &'a Value,
    blocks: Vec<&'a Value>,
    groups: Vec<&'a Value>,
    start: Option<usize>,
    length: usize,
    days: Vec<&'static str>,
    group_ids: Vec<&'a Value>,
    early_day: &'a Value,
    early: usize,
}

impl Item<'_> {
    fn run_days(&self) -> Vec<&'static str> {
        let runs = self.days.iter().filter(|d| ticked(self.program, d));
        runs.copied().collect()
    }

    fn span(&self) -> Vec<usize> {
        let start = self.start.unwrap();
        (start..(start + self.length).min(self.blocks.len())).collect()
    }

    fn span_on(&self, day: &Value) -> Vec<usize> {
        let result = self.span();
        if day.is_null() || day != self.early_day || self.early == 0 || result.is_empty() {
            return result;
        }
        let start = self.start.unwrap();
        let mut before: Vec<usize> = (start.saturating_sub(self.early)..start).collect();
        before.extend(result);
        before
    }

    fn at_camp_part(&self, group: &Value, span: &[usize]) -> Vec<usize> {
        let mut part = Vec::new();
        for &b in span {
            if at_camp(group, self.blocks[b]) {
                part.push(b);
            } else if !part.is_empty() {
                break;
            }
        }
        part
    }

    fn takes(&self, group: &Value) -> bool {
        self.group_ids.contains(&&group["id"])
    }

    fn groups_in(&self, block: usize) -> Vec<&Value> {
        let here = |g: &&&Value| self.takes(g) && at_camp(g, self.blocks[block]);
        self.groups.iter().filter(here).copied().collect()
    }

    fn named(&self) -> Value {
        json!({ "kind": self.kind, "id": self.record["id"] })
    }

    fn off_field(&self) -> &'static str {
        if self.kind == "F" {
            "fixedActivity"
        } else {
            "recurringActivity"
        }
    }
}

fn is_off(setup: &Value, field: &str, id: &Value, week: &Value) -> bool {
    let mut marks = rows(setup, "weekExceptions").into_iter();
    marks.any(|m| m["week"] == *week && !m[field].is_null() && m[field] == *id)
}

fn blocks_of<'a>(setup: &'a Value, program: &Value) -> Vec<&'a Value> {
    let mut found = rows(setup, "timeBlocks");
    found.retain(|b| b["program"] == *program);
    found.sort_by(|a, b| {
        text(&a["startTime"], &b["startTime"])
            .then(nulls_first(&a["sortOrder"], &b["sortOrder"]))
            .then(text(&a["id"], &b["id"]))
    });
    found
}

/// The program's groups (`ProgramReads.groupsOf`): `ORDER BY` the division's order and name, then the
/// group's own order, name and id, so two divisions that tie there mix their groups (register 171).
fn groups_of<'a>(setup: &'a Value, program: &Value) -> Vec<&'a Value> {
    let division = |g: &Value| by_id(setup, "divisions", &g["division"]);
    let mut found = rows(setup, "groups");
    found.retain(|g| division(g)["program"] == *program);
    found.sort_by(|a, b| order_and_name(division(a), division(b)).then(setup_order(a, b)));
    found
}

/// Every group of the camp (`SpecialDaySeed.groupsOf`): `ORDER BY` the program's order, name and id,
/// the division's order, name and id, then the group's own. The division's id is a key here, so tied
/// divisions keep their groups apart, as `groups_of` does not.
fn camp_groups_of(setup: &Value) -> Vec<&Value> {
    let division = |g: &Value| by_id(setup, "divisions", &g["division"]);
    let program = |g: &Value| by_id(setup, "programs", &division(g)["program"]);
    let mut found = rows(setup, "groups");
    found.sort_by(|a, b| {
        setup_order(program(a), program(b))
            .then(setup_order(division(a), division(b)))
            .then(setup_order(a, b))
    });
    found
}

fn weeks_of(setup: &Value) -> Vec<&Value> {
    let mut found = rows(setup, "weeks");
    found.sort_by(|a, b| {
        text(&a["startDate"], &b["startDate"])
            .then(nulls_first(&a["sortOrder"], &b["sortOrder"]))
            .then(text(&a["id"], &b["id"]))
    });
    found
}

/// Whether an owner's rows are for a group: none are, or one names it or its division. Salesforce's
/// ids are never shared between kinds; these seasons' are, so each kind is compared apart.
fn is_for(setup: &Value, owner: &str, id: &Value, group: &Value) -> bool {
    let mut whose = rows(setup, "coverages");
    whose.retain(|row| !row[owner].is_null() && row[owner] == *id);
    whose.is_empty()
        || whose
            .iter()
            .any(|row| row["division"] == group["division"] || row["group"] == group["id"])
}

fn items_of(setup: &Value) -> Vec<Item<'_>> {
    let mut result = Vec::new();
    for (kind, list) in [("F", "fixedActivities"), ("R", "recurringActivities")] {
        let program = |r: &Value| by_id(setup, "programs", &r["program"]);
        let mut records = rows(setup, list);
        records.sort_by(|a, b| {
            nulls_last(&program(a)["sortOrder"], &program(b)["sortOrder"]).then(setup_order(a, b))
        });
        for record in records {
            let blocks = blocks_of(setup, &record["program"]);
            let groups = groups_of(setup, &record["program"]);
            let owner = program(record);
            let days = WEEKDAYS.into_iter();
            let covered = groups
                .iter()
                .filter(|g| kind == "F" || is_for(setup, "recurringActivity", &record["id"], g));
            result.push(Item {
                kind,
                record,
                program: owner,
                start: blocks.iter().position(|b| b["id"] == record["timeBlock"]),
                length: record["length"].as_u64().unwrap_or(1) as usize,
                days: days
                    .filter(|d| ticked(if kind == "F" { owner } else { record }, d))
                    .collect(),
                group_ids: covered.map(|g| &g["id"]).collect(),
                blocks,
                groups,
                early_day: &record["earlyDay"],
                early: record["earlyBlocks"].as_u64().unwrap_or(0) as usize,
            });
        }
    }
    result
}

struct Day {
    items: Vec<Value>,
    rows: Vec<Vec<String>>,
}

impl Day {
    fn open(groups: usize, blocks: usize) -> Self {
        Self {
            items: Vec::new(),
            rows: vec![vec![String::new(); blocks]; groups],
        }
    }

    fn free(&self, row: usize, first: usize, length: usize) -> bool {
        (first..first + length).all(|b| self.rows[row].get(b).is_some_and(String::is_empty))
    }

    fn put(&mut self, row: usize, first: usize, length: usize, position: &str) {
        self.rows[row][first] = position.to_owned();
        self.rows[row][first + 1..first + length].fill("^".to_owned());
    }

    fn add(&mut self, kind: &str, record: &Value) -> String {
        self.items
            .push(json!({ "kind": kind, "id": record["id"], "name": record["name"] }));
        self.items.len().to_string()
    }

    fn written(&self, blocks: Vec<Value>, groups: &[&Value]) -> Value {
        let groups: Vec<Value> = groups
            .iter()
            .map(|g| json!({ "id": g["id"], "name": g["name"] }))
            .collect();
        let rows: Vec<String> = self.rows.iter().map(|r| r.join(",")).collect();
        json!({ "blocks": blocks, "groups": groups, "items": self.items, "rows": rows })
    }
}

fn refused(says: &str) -> Value {
    json!({ "failure": { "kind": "refused", "problem": { "says": says } } })
}

/// `ManualDrafts.startWith` (Start a blank week) as far as `BlankWeek`'s week. `dates`: each date of the week with its weekday, worked out by the test.
pub(super) fn start_week(request: &Value, dates: &[(String, &str)]) -> Value {
    let setup = &request["setup"];
    let program = by_id(setup, "programs", &request["program"]);
    if program.is_null() {
        return refused("programNotFound");
    }
    let week = by_id(setup, "weeks", &request["week"]);
    if week.is_null() {
        return refused("weekNotInSeason");
    }
    // ManualDrafts.startWith: BlankWeek.checkActivities, and only then the week with its blocks.
    if rows(setup, "activities").is_empty() {
        return refused("noActivities");
    }
    let blocks = blocks_of(setup, &program["id"]);
    if blocks.is_empty() {
        return refused("noTimeBlocks");
    }
    let mut groups = groups_of(setup, &program["id"]);
    groups.retain(|g| !is_off(setup, "group", &g["id"], &week["id"]));
    if groups.is_empty() {
        return refused("noGroupsAtCamp");
    }
    let mut items = items_of(setup);
    items.retain(|i| {
        i.program["id"] == program["id"]
            && !is_off(setup, i.off_field(), &i.record["id"], &week["id"])
            && i.start.is_some()
    });
    let (mut days, mut not_placed) = (Vec::new(), Vec::new());
    for (date, weekday) in dates.iter().filter(|(_, weekday)| ticked(program, weekday)) {
        let mut day = Day::open(groups.len(), blocks.len());
        for item in items.iter().filter(|i| i.run_days().contains(weekday)) {
            let span = item.span_on(&json!(weekday));
            let mut position = None;
            for (row, group) in groups.iter().enumerate() {
                if !item.takes(group) {
                    continue;
                }
                let part = item.at_camp_part(group, &span);
                if part.is_empty() {
                    continue;
                }
                if !day.free(row, part[0], part.len()) {
                    not_placed.push(json!({
                        "kind": item.kind, "id": item.record["id"], "group": group["id"], "date": date
                    }));
                    continue;
                }
                let position = position.get_or_insert_with(|| day.add(item.kind, item.record));
                day.put(row, part[0], part.len(), position);
            }
        }
        for (first, block) in blocks.iter().enumerate() {
            let mut sets = rows(setup, "electiveSets");
            sets.retain(|s| s["timeBlock"] == block["id"] && ticked(s, weekday));
            sets.sort_by(|a, b| {
                lower(&a["name"])
                    .cmp(&lower(&b["name"]))
                    .then(text(&a["id"], &b["id"]))
            });
            for set in sets {
                let mut span = vec![*block];
                if let Some(after) = blocks[first + 1..]
                    .iter()
                    .position(|b| b["id"] == set["lastTimeBlock"])
                {
                    span.extend(&blocks[first + 1..=first + 1 + after]);
                }
                let mut position = None;
                for (row, group) in groups.iter().enumerate() {
                    let is_for = is_for(setup, "electiveSet", &set["id"], group);
                    let mut part = Vec::new();
                    for (i, b) in span.iter().enumerate() {
                        if at_camp(group, b) {
                            part.push(i);
                        } else if !part.is_empty() {
                            break;
                        }
                    }
                    if !is_for || part.is_empty() {
                        continue;
                    }
                    if !day.free(row, first + part[0], part.len()) {
                        not_placed.push(json!({
                            "kind": "E", "id": set["id"], "group": group["id"], "date": date
                        }));
                        continue;
                    }
                    let position = position.get_or_insert_with(|| day.add("E", set));
                    day.put(row, first + part[0], part.len(), position);
                }
            }
        }
        let shown = blocks
            .iter()
            .map(|b| json!({ "id": b["id"], "name": b["name"], "startTime": b["startTime"], "endTime": b["endTime"] }))
            .collect();
        let mut written = day.written(shown, &groups);
        written["date"] = json!(date);
        days.push(written);
    }
    if days.is_empty() {
        return refused("noDaysInWeek");
    }
    // WeekSpecials.replacedDates: the first date of the week with the weekday.
    let mut replaced = Vec::new();
    for (date, weekday) in dates {
        for row in rows(setup, "specialDates") {
            let first = dates.iter().find(|(_, d)| row["day"] == *d);
            if row["week"] == week["id"]
                && row["day"] == *weekday
                && first.is_some_and(|(d, _)| d == date)
            {
                replaced.push(json!({ "date": date, "specialDay": row["specialDay"] }));
            }
        }
    }
    json!({ "answer": { "days": days, "notPlaced": not_placed, "replaced": replaced } })
}

/// `SpecialDaySeed.startOf` with `SpecialDayStart.bringIn`.
pub(super) fn start_special_day(request: &Value) -> Value {
    let setup = &request["setup"];
    let mut programs = rows(setup, "programs");
    programs.sort_by(|a, b| setup_order(a, b));
    let with_blocks = programs
        .iter()
        .find(|p| !blocks_of(setup, &p["id"]).is_empty());
    let Some(program) = with_blocks else {
        return json!({ "answer": null });
    };
    let blocks = blocks_of(setup, &program["id"]);
    let groups = camp_groups_of(setup);
    let key = |b: &Value| format!("{}|{}|{}", b["name"], b["startTime"], b["endTime"]);
    let block_at = |b: &Value| blocks.iter().position(|own| key(own) == key(b));
    let mut day = Day::open(groups.len(), blocks.len());
    let mut lists: [Vec<(Value, &Value)>; 4] = Default::default();
    fn add_once<'a>(list: &mut Vec<(Value, &'a Value)>, item: &Item<'a>) {
        if !list.iter().any(|(_, name)| **name == item.record["name"]) {
            list.push((item.named(), &item.record["name"]));
        }
    }
    let mut slot_taken = Vec::new();
    let weeks = weeks_of(setup);
    for item in items_of(setup) {
        if item.start.is_none() {
            // SPECIAL-2.10: another program's time block, or none, is said.
            add_once(&mut lists[3], &item);
            continue;
        }
        let span = item.span();
        let run_days = item.run_days();
        let off = |w: &&Value| is_off(setup, item.off_field(), &item.record["id"], &w["id"]);
        let mut here = Some(Vec::new());
        let mut previous = None;
        for &b in &span {
            let at = block_at(item.blocks[b]);
            if at.is_none() || (previous.is_some() && at != previous.map(|p| p + 1)) {
                here = None;
                break;
            }
            here.as_mut().unwrap().push((b, at.unwrap()));
            previous = at;
        }
        if run_days.is_empty() || run_days.len() < item.program["days"].as_array().unwrap().len() {
            add_once(&mut lists[1], &item);
        } else if weeks.iter().any(off) {
            add_once(&mut lists[2], &item);
        } else if let Some(here) = here {
            let mut position = None;
            for group in &item.groups {
                let part = if item.takes(group) {
                    item.at_camp_part(group, &span)
                } else {
                    Vec::new()
                };
                if part.is_empty() {
                    continue;
                }
                let row = groups.iter().position(|g| g["id"] == group["id"]).unwrap();
                let first = here.iter().find(|(b, _)| *b == part[0]).unwrap().1;
                if !day.free(row, first, part.len()) {
                    let mut line = item.named();
                    line["group"] = group["id"].clone();
                    slot_taken.push(line);
                    continue;
                }
                if position.is_none() {
                    position = Some(day.add(item.kind, item.record));
                    add_once(&mut lists[0], &item);
                }
                day.put(row, first, part.len(), position.as_deref().unwrap());
            }
        } else {
            add_once(&mut lists[3], &item);
        }
    }
    let own = blocks
        .iter()
        .enumerate()
        .map(|(i, b)| json!({ "id": format!("b{}", i + 1), "name": b["name"], "startTime": b["startTime"], "endTime": b["endTime"] }))
        .collect();
    let listed = |i: usize| -> Vec<Value> { lists[i].iter().map(|(v, _)| v.clone()).collect() };
    json!({ "answer": {
        "program": program["id"],
        "day": day.written(own, &groups),
        "broughtIn": listed(0),
        "notEveryDay": listed(1),
        "notEveryWeek": listed(2),
        "otherTimes": listed(3),
        "slotTaken": slot_taken,
    } })
}

/// `SetTimeClashes.first`.
pub(super) fn set_time_clash(request: &Value) -> Value {
    let setup = &request["setup"];
    let items = items_of(setup);
    let mut weeks: Vec<&Value> = weeks_of(setup).iter().map(|w| &w["id"]).collect();
    if weeks.is_empty() {
        weeks.push(&Value::Null);
    }
    let runs = |i: &Item, week: &Value| !is_off(setup, i.off_field(), &i.record["id"], week);
    for item in &items {
        if item
            .start
            .is_none_or(|s| s + item.length > item.blocks.len())
        {
            return json!({ "answer": { "says": "pastEnd", "item": item.named() } });
        }
        for day in &item.days {
            if !ticked(item.program, day) {
                return json!({ "answer": { "says": "closedDay", "item": item.named(), "day": day } });
            }
        }
    }
    let mut taken: Vec<(String, usize)> = Vec::new();
    for (at, item) in items.iter().enumerate() {
        for day in item.run_days() {
            for block in item.span_on(&json!(day)) {
                for group in item.groups_in(block) {
                    let cell = format!("{}|{}|{}", group["id"], item.blocks[block]["id"], day);
                    for (_, other) in taken.iter().filter(|(key, _)| *key == cell) {
                        let other = &items[*other];
                        for week in &weeks {
                            if runs(other, week)
                                && runs(item, week)
                                && !is_off(setup, "group", &group["id"], week)
                            {
                                return json!({ "answer": {
                                    "says": "sameGroup", "item": item.named(), "other": other.named(),
                                    "group": group["id"], "block": item.blocks[block]["id"],
                                    "day": day, "week": week
                                } });
                            }
                        }
                    }
                    taken.push((cell, at));
                }
            }
        }
    }
    let mut places: Vec<&Value> = Vec::new();
    for item in &items {
        let place = &item.record["location"];
        if !by_id(setup, "locations", place).is_null() && !places.contains(&place) {
            places.push(place);
        }
    }
    for place in places {
        let fits = by_id(setup, "locations", place)["groupsThatFit"]
            .as_u64()
            .unwrap_or(1) as usize;
        for week in &weeks {
            for day in WEEKDAYS {
                // (item, block, groups there that week)
                let mut visits: Vec<(&Item, &Value, usize)> = Vec::new();
                for item in items.iter().filter(|i| i.record["location"] == *place) {
                    let every_day = item.span();
                    for block in item.span_on(item.early_day) {
                        if runs(item, week)
                            && !is_off(setup, "location", place, week)
                            && item.run_days().contains(&day)
                            && (every_day.contains(&block) || *item.early_day == day)
                        {
                            let there = item.groups_in(block);
                            let count = there
                                .iter()
                                .filter(|g| !is_off(setup, "group", &g["id"], week))
                                .count();
                            visits.push((item, item.blocks[block], count));
                        }
                    }
                }
                let mut busiest: Option<(usize, Value)> = None;
                for (item, block, _) in &visits {
                    let start = block["startTime"].as_str();
                    let (mut count, mut names, mut there) = (0, BTreeSet::new(), Vec::new());
                    for (other, at, groups) in &visits {
                        if *groups > 0
                            && at["startTime"].as_str() <= start
                            && at["endTime"].as_str() > start
                        {
                            count += groups;
                            if names.insert(other.record["name"].as_str()) {
                                there.push(other.named());
                            }
                        }
                    }
                    if count > fits && busiest.as_ref().is_none_or(|(most, _)| count > *most) {
                        busiest = Some((
                            count,
                            json!({
                                "says": "overLocation", "item": item.named(), "items": there,
                                "location": place, "count": count, "block": block["id"],
                                "day": day, "week": week
                            }),
                        ));
                    }
                }
                if let Some((_, clash)) = busiest {
                    return json!({ "answer": clash });
                }
            }
        }
    }
    json!({ "answer": null })
}
