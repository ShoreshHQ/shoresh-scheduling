//! The seat rules that read records in Apex today (electives slices E7, E8; repo ADR 0018): what
//! Assign seats' preview counts (API-1.106, CORE-6.22), the places Finalize finds double-booked
//! (ELECT-5.15) with other programs' groups there (ELECT-5.13), what Clear says of seats left on
//! an earlier published schedule (ELECT-2.12), and what one gesture on a linked choice may change
//! (ELECT-4.12). Pure rules: the part reads the records; these answer from what it read.
//!
//! Ported from Apex (`AssignSeatsChange.hold` and `counted`, `ElectivePlaceClashes.overOf`,
//! `ElectivePlaceOthers.addAt`, `ElectiveClearEarlier.earlierOf`, `LinkedChoiceChecks` with
//! `LinkedChoiceDivisionChecks`), with Apex's own rules kept: `==` on text ignores capitals (who
//! a linked choice applies to), a set or map's key doesn't, an id is matched by its
//! text, a map keeps the last row of a key, and a missing value is written "null" in a key.

use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};

use crate::camp_words::same_text;
use crate::failure::{Failure, Problem};
use crate::js::compare_text;
use crate::seat_rules::{day_of, list, missing, opt_int, opt_text, or_null, text, ticked};

/// Ids as a part sends them; null kept (Apex lists hold it).
fn ids(v: Option<&Value>, field: &'static str) -> Result<Vec<Option<String>>, Failure> {
    match v {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(a)) => a.iter().map(|id| opt_text(Some(id), field)).collect(),
        Some(_) => Err(missing(field)),
    }
}

fn rows<'a>(v: Option<&'a Value>, field: &'static str) -> Result<&'a [Value], Failure> {
    match v {
        None | Some(Value::Null) => Ok(&[]),
        Some(Value::Array(a)) => Ok(a),
        Some(_) => Err(missing(field)),
    }
}

fn refused(problem: &'static str) -> Failure {
    Failure::Refused {
        problem: Problem::of(problem),
    }
}

/// Ids in Apex's `List<Id>.sort()` order, by their text.
fn by_text(a: &Option<String>, b: &Option<String>) -> std::cmp::Ordering {
    compare_text(or_null(a.as_deref()), or_null(b.as_deref()))
}

/// "camper|2027-07-06|block": a seat's camper, day and time (`ElectiveSeatChecks.seatKey`, a
/// time block, else a special day's own).
fn seat_key(v: &Value, field: &'static str) -> Result<String, Failure> {
    let block = opt_text(v.get("timeBlock"), field)?.or(opt_text(v.get("specialBlock"), field)?);
    Ok(format!(
        "{}|{}|{}",
        or_null(opt_text(v.get("camper"), field)?.as_deref()),
        day_of(v.get("day"), field)?,
        or_null(block.as_deref())
    ))
}

/// The door's `seatChange` (`AssignSeatsChange.hold` and `counted`; API-1.106, CORE-6.22): what
/// Assign of the seats `sent` would do to the run's seats `there` now. A locked seat stays (each
/// camper, day and time counted once); a seat sent where a locked one is stays with it; else it
/// is placed, stays (the same offering) or moves to another; an unlocked seat nothing was sent
/// for is taken out. Answers `{ placed, moved, takenOut, same, locked }`.
pub fn seat_change(request: &Value) -> Result<Value, Failure> {
    let mut unlocked: HashMap<String, Option<String>> = HashMap::new();
    let mut locked: HashSet<String> = HashSet::new();
    for t in list(request, "there")? {
        let key = seat_key(t, "there")?;
        if ticked(t.get("locked"), "there")? {
            locked.insert(key);
        } else {
            unlocked.insert(key, opt_text(t.get("offering"), "there")?);
        }
    }
    let locked_count = locked.len();
    let (mut placed, mut moved, mut same) = (0, 0, 0);
    for s in list(request, "sent")? {
        let key = seat_key(s, "sent")?;
        if locked.remove(&key) {
            continue;
        }
        match unlocked.remove(&key) {
            None => placed += 1,
            Some(there) if there == opt_text(s.get("offering"), "sent")? => same += 1,
            Some(_) => moved += 1,
        }
    }
    Ok(json!({
        "placed": placed,
        "moved": moved,
        "takenOut": unlocked.len(),
        "same": same,
        "locked": locked_count,
    }))
}

/// Minutes after midnight of "09:00" (`ElectivePlaceOthers.minutesOf`): one or two digits, a
/// colon, two digits, then anything but a line's end; None when it isn't a time.
fn minutes_of(clock: Option<&str>) -> Option<i64> {
    let clock = clock?;
    let (hours, rest) = clock.split_once(':')?;
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit());
    let minutes = rest.get(..2)?;
    let after = rest.get(2..)?;
    let line_end = |c: char| matches!(c, '\n' | '\r' | '\u{85}' | '\u{2028}' | '\u{2029}');
    if hours.len() > 2 || !digits(hours) || !digits(minutes) || after.chars().any(line_end) {
        return None;
    }
    Some(hours.parse::<i64>().ok()? * 60 + minutes.parse::<i64>().ok()?)
}

/// The door's `othersAt` (`ElectivePlaceOthers.addAt`, ELECT-5.13): `block` the set's time block
/// (`start`, `end`), `here` the groups at each place the run's bunks use then, `entries` other
/// programs' (`start`, `end`, `groups`, `place`, `names`). Each place gains the most other groups
/// there at any one moment of the block, with what they do there by name; nothing when the block
/// has no times. Answers `{ places: [{ place, groups, inUseBy }] }` by place.
pub fn others_at(request: &Value) -> Result<Value, Failure> {
    let block = request.get("block").ok_or_else(|| missing("block"))?;
    let start = minutes_of(opt_text(block.get("start"), "block")?.as_deref());
    let finish = minutes_of(opt_text(block.get("end"), "block")?.as_deref());
    let block = match (start, finish) {
        (Some(s), Some(f)) if f > s => Some((s, f)),
        _ => None,
    };
    let mut here: Vec<(Option<String>, i64)> = Vec::new();
    for h in list(request, "here")? {
        let place = opt_text(h.get("place"), "here")?;
        let groups = opt_int(h.get("groups"), "here")?.ok_or_else(|| missing("here"))?;
        match here.iter_mut().find(|(p, _)| *p == place) {
            Some(at) => at.1 = groups,
            None => here.push((place, groups)),
        }
    }
    // place -> [from, to, groups] spans inside the block, and the names there.
    let mut spans: HashMap<Option<String>, Vec<(i64, i64, i64)>> = HashMap::new();
    let mut named: HashMap<Option<String>, Vec<String>> = HashMap::new();
    for e in list(request, "entries")? {
        let place = opt_text(e.get("place"), "entries")?;
        let groups = opt_int(e.get("groups"), "entries")?.unwrap_or(0);
        let mut names = Vec::new();
        for n in rows(e.get("names"), "entries")? {
            names.push(or_null(opt_text(Some(n), "entries")?.as_deref()).to_string());
        }
        let begins = minutes_of(opt_text(e.get("start"), "entries")?.as_deref());
        let ends = minutes_of(opt_text(e.get("end"), "entries")?.as_deref());
        let Some((b0, b1)) = block else { continue };
        let (Some(begins), Some(ends)) = (begins, ends) else {
            continue;
        };
        // A place of no id isn't one the run's bunks use (Apex's map holds no null key there).
        if !(begins < b1 && b0 < ends) || place.is_none() || !here.iter().any(|(p, _)| *p == place)
        {
            continue;
        }
        spans
            .entry(place.clone())
            .or_default()
            .push((begins.max(b0), ends.min(b1), groups));
        let these = named.entry(place).or_default();
        for n in names {
            if !these.contains(&n) {
                these.push(n);
            }
        }
    }
    let mut places: Vec<Value> = Vec::new();
    here.sort_by(|a, b| by_text(&a.0, &b.0));
    for (place, groups) in here {
        let most = spans.get(&place).map_or(0, |s| most_at_once(s));
        let mut names = named.remove(&place).unwrap_or_default();
        names.sort_by(|a, b| compare_text(a, b));
        places.push(json!({ "place": place, "groups": groups + most, "inUseBy": names }));
    }
    Ok(json!({ "places": places }))
}

/// The most groups there at any one moment: some span's start is always such a moment.
fn most_at_once(spans: &[(i64, i64, i64)]) -> i64 {
    spans
        .iter()
        .map(|at| {
            spans
                .iter()
                .filter(|s| s.0 <= at.0 && at.0 < s.1)
                .map(|s| s.2)
                .sum::<i64>()
        })
        .fold(0, i64::max)
}

/// "2027-07-06|tb1" (`ElectiveTimes.slotOf`).
fn slot_of(v: &Value, field: &'static str) -> Result<(String, String, Option<String>), Failure> {
    let day = day_of(v.get("day"), field)?;
    let block = opt_text(v.get("block"), field)?;
    Ok((format!("{day}|{}", or_null(block.as_deref())), day, block))
}

/// The door's `placeClashes` (`ElectivePlaceClashes.overOf` with `addOne` and `fitOf`,
/// ELECT-5.15): `periods` the run's set's times in the order of the week, `groups` each group at
/// a place then (one each; a group of no place counts nowhere), `places` each place's name and
/// groups that fit (at least 1, a fraction dropped). Each place holding more than fit, at each
/// time once (its first period), by name then id. Answers `{ over: [{ day, block, place }] }`.
pub fn place_clashes(request: &Value) -> Result<Value, Failure> {
    let mut counts: HashMap<String, HashMap<String, i64>> = HashMap::new();
    for g in list(request, "groups")? {
        let (slot, _, _) = slot_of(g, "groups")?;
        let here = counts.entry(slot).or_default();
        if let Some(place) = opt_text(g.get("place"), "groups")? {
            *here.entry(place).or_insert(0) += 1;
        }
    }
    let mut fits: HashMap<String, (Option<String>, i64)> = HashMap::new();
    for p in list(request, "places")? {
        let fit = match p.get("fit") {
            None | Some(Value::Null) => 1.0,
            Some(n) => n.as_f64().ok_or_else(|| missing("places"))?,
        };
        // A place's groups that fit: below 1 is 1; else its whole part (Apex Decimal.intValue).
        #[allow(clippy::cast_possible_truncation)]
        let fit = if fit < 1.0 { 1 } else { fit.trunc() as i64 };
        fits.insert(
            text(p.get("id"), "places")?,
            (opt_text(p.get("name"), "places")?, fit),
        );
    }
    let mut over = Vec::new();
    for at in list(request, "periods")? {
        let (slot, day, block) = slot_of(at, "periods")?;
        let Some(here) = counts.remove(&slot) else {
            continue;
        };
        let mut found: Vec<(String, &String)> = Vec::new();
        for (place, groups) in &here {
            if let Some((name, fit)) = fits.get(place)
                && groups > fit
            {
                found.push((format!("{}|{place}", or_null(name.as_deref())), place));
            }
        }
        found.sort_by(|a, b| compare_text(&a.0, &b.0));
        for (_, place) in found {
            over.push(json!({ "day": day, "block": block, "place": place }));
        }
    }
    Ok(json!({ "over": over }))
}

/// "week:program:" (`ElectiveClearEarlier.placeOf`).
fn place_of(week: Option<&str>, program: Option<&str>) -> String {
    format!("{}:{}:", or_null(week), or_null(program))
}

/// The door's `clearEarlier` (`ElectiveClearEarlier.earlierOf`, `statusesOf`, `namedOf`;
/// ELECT-2.12): `runs` the season's (name, week, program, whether it is `finalized` and whether
/// it is on an `earlier` published schedule), `schedules` each week and program's (whether it
/// `hasDraft` and `hasPublished`), `programs` the season's. The finalized runs on an earlier
/// published schedule, by week and program in the order of their first run, each with its
/// program's name (none in a season of one program), whether the week is built first (no draft)
/// and unpublished first (one is published). Answers
/// `{ earlier: [{ week, program, runs, build, unpublish }] }`.
pub fn clear_earlier(request: &Value) -> Result<Value, Failure> {
    let mut has: HashMap<String, (bool, bool)> = HashMap::new();
    for s in list(request, "schedules")? {
        let place = place_of(
            opt_text(s.get("week"), "schedules")?.as_deref(),
            opt_text(s.get("program"), "schedules")?.as_deref(),
        );
        let (draft, published) = has.entry(place).or_default();
        *draft |= ticked(s.get("hasDraft"), "schedules")?;
        *published |= ticked(s.get("hasPublished"), "schedules")?;
    }
    let mut named: HashMap<Option<String>, Option<String>> = HashMap::new();
    for p in list(request, "programs")? {
        named.insert(
            opt_text(p.get("id"), "programs")?,
            opt_text(p.get("name"), "programs")?,
        );
    }
    if named.len() <= 1 {
        named.clear();
    }
    let mut places: Vec<String> = Vec::new();
    let mut earlier: Vec<Value> = Vec::new();
    for r in list(request, "runs")? {
        if !(ticked(r.get("finalized"), "runs")? && ticked(r.get("earlier"), "runs")?) {
            continue;
        }
        let week = opt_text(r.get("week"), "runs")?;
        let program = opt_text(r.get("program"), "runs")?;
        let place = place_of(week.as_deref(), program.as_deref());
        let name = opt_text(r.get("name"), "runs")?;
        let at = match places.iter().position(|p| *p == place) {
            Some(at) => at,
            None => {
                let (draft, published) = has.get(&place).copied().unwrap_or_default();
                places.push(place);
                earlier.push(json!({
                    "week": week,
                    "program": named.get(&program).cloned().flatten(),
                    "runs": [],
                    "build": !draft,
                    "unpublish": published,
                }));
                places.len() - 1
            }
        };
        if let Some(Value::Array(runs)) = earlier.get_mut(at).and_then(|e| e.get_mut("runs")) {
            runs.push(json!(name));
        }
    }
    Ok(json!({ "earlier": earlier }))
}

/// "Tuesday|<block>": a period (`LinkedChoiceChecks`).
fn periods(v: Option<&Value>, field: &'static str) -> Result<Vec<String>, Failure> {
    rows(v, field)?
        .iter()
        .map(|p| {
            Ok(format!(
                "{}|{}",
                or_null(opt_text(p.get("weekday"), field)?.as_deref()),
                or_null(opt_text(p.get("block"), field)?.as_deref())
            ))
        })
        .collect()
}

/// Apex's `name.trim().length() > 80`: characters at or below a space off both ends, counted in
/// UTF-16 units (`LinkedChoiceChecks.LONGEST_NAME`, what the field holds).
fn too_long(name: Option<&str>) -> bool {
    name.is_some_and(|n| n.trim_matches(|c| c <= ' ').encode_utf16().count() > 80)
}

/// The door's `linkedChoiceEdit` (`LinkedChoiceChecks.refuseLongName` and `refuse`, with
/// `LinkedChoiceDivisionChecks`; ELECT-4.12): one gesture on a linked choice (`name`,
/// `appliesTo`, `periodsOn`, `seenPeriods`, `divisionsOn`, `divisionsOff`), on `choice` as held
/// (null for a new one), where its `set` (its `season`) sits (`placed` cells, with their
/// divisions), with the `divisions` ticked as read. Refused, in this order: a name longer than 80
/// (`nameTooLong`); a division ticked or unticked while it applies to All
/// (`divisionsWhileAll`); a period ticked that it doesn't hold, wasn't seen holding and the set
/// doesn't sit at (`periodNotThere`); a division ticked it doesn't name that isn't one of the
/// season's, is a holding record, or isn't where the set sits (`divisionNotThere`). The last two
/// name the `period` or `division` and whether every schedule was read (`complete`), as today's
/// sentence does. Unticking is never refused. Answers `{ "ok": true }`.
pub fn linked_choice_edit(request: &Value) -> Result<Value, Failure> {
    if too_long(opt_text(request.get("name"), "name")?.as_deref()) {
        return Err(refused("nameTooLong"));
    }
    let choice = match request.get("choice") {
        None | Some(Value::Null) => None,
        Some(c) => Some(c),
    };
    let applies_to = match opt_text(request.get("appliesTo"), "appliesTo")? {
        Some(a) => Some(a),
        None => match choice {
            None => Some("All".to_string()),
            Some(c) => opt_text(c.get("appliesTo"), "choice")?,
        },
    };
    let on = ids(request.get("divisionsOn"), "divisionsOn")?;
    let off = ids(request.get("divisionsOff"), "divisionsOff")?;
    if applies_to.is_some_and(|a| same_text(&a, "All")) && !(on.is_empty() && off.is_empty()) {
        return Err(refused("divisionsWhileAll"));
    }
    let placed = request.get("placed").ok_or_else(|| missing("placed"))?;
    let cells = rows(placed.get("cells"), "placed")?;
    let mut held: HashSet<String> = HashSet::new();
    if let Some(c) = choice {
        held.extend(periods(c.get("periods"), "choice")?);
        held.extend(periods(request.get("seenPeriods"), "seenPeriods")?);
    }
    let sits: HashSet<String> = periods(Some(&Value::Array(cells.to_vec())), "placed")?
        .into_iter()
        .collect();
    // Every schedule was read unless the part says otherwise (Apex's Places starts complete).
    let complete = match placed.get("complete") {
        None | Some(Value::Null) => true,
        given => ticked(given, "placed")?,
    };
    let on_periods = rows(request.get("periodsOn"), "periodsOn")?;
    for (key, period) in periods(request.get("periodsOn"), "periodsOn")?
        .into_iter()
        .zip(on_periods)
    {
        if !held.contains(&key) && !sits.contains(&key) {
            // What today's sentence names: the period, and whether every schedule was read.
            let about = json!({
                "weekday": opt_text(period.get("weekday"), "periodsOn")?,
                "block": opt_text(period.get("block"), "periodsOn")?,
            });
            return Err(Failure::Refused {
                problem: Problem::of("periodNotThere")
                    .with("period", about)
                    .with("complete", json!(complete)),
            });
        }
    }
    let mut asked: Vec<String> = on.into_iter().flatten().collect();
    if let Some(c) = choice {
        let named = ids(c.get("divisions"), "choice")?;
        asked.retain(|d| !named.contains(&Some(d.clone())));
    }
    if asked.is_empty() {
        return Ok(json!({ "ok": true }));
    }
    let mut there: HashSet<Option<String>> = HashSet::new();
    for cell in cells {
        there.extend(ids(cell.get("divisions"), "placed")?);
    }
    let set = request.get("set").ok_or_else(|| missing("set"))?;
    let season = opt_text(set.get("season"), "set")?;
    let mut found: HashMap<String, &Value> = HashMap::new();
    for d in list(request, "divisions")? {
        found.insert(text(d.get("id"), "divisions")?, d);
    }
    for d in &asked {
        let offered = match found.get(d) {
            None => false,
            Some(division) => {
                opt_text(division.get("season"), "divisions")? == season
                    // DIV-1.1: a holding record is no division.
                    && !ticked(division.get("noDivision"), "divisions")?
                    && (there.is_empty() || there.contains(&Some(d.clone())))
            }
        };
        if !offered {
            return Err(Failure::Refused {
                problem: Problem::of("divisionNotThere")
                    .with("division", json!(d))
                    .with("complete", json!(complete)),
            });
        }
    }
    Ok(json!({ "ok": true }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn times_as_apex_reads_them() {
        assert_eq!(minutes_of(Some("09:00")), Some(540));
        assert_eq!(minutes_of(Some("9:30 AM")), Some(570));
        assert_eq!(minutes_of(Some("123:00")), None);
        assert_eq!(minutes_of(Some("9:3")), None);
        assert_eq!(minutes_of(Some("9:30\n")), None);
        assert_eq!(minutes_of(None), None);
    }

    #[test]
    fn names_counted_as_apex_counts_them() {
        assert!(!too_long(Some(&format!("  {}  ", "a".repeat(80)))));
        assert!(too_long(Some(&"a".repeat(81))));
        assert!(!too_long(None));
    }
}
