//! The door's `linkedChoiceEdit` (`LinkedChoiceChecks.refuseLongName` and `refuse`, with
//! `LinkedChoiceDivisionChecks`; ELECT-4.12): what one gesture on a linked choice may change.
//!
//! The request is read once, each field into its own `Result`; [`decide`] raises them in the old
//! order, between the refusals, and reads only what the old code read (convention point 3).

use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};

use crate::camp_words::same_text;
use crate::failure::{Failure, Problem};

use super::fields::{ids, list, missing, opt_str, or_null, rows, str_of, ticked};

type Read<T> = Result<T, Failure>;

/// A period ticked on: its weekday and block.
struct Period<'a> {
    weekday: Option<&'a str>,
    block: Option<&'a str>,
}

impl Period<'_> {
    /// "Tuesday|<block>" (`LinkedChoiceChecks`).
    fn key(&self) -> String {
        format!("{}|{}", or_null(self.weekday), or_null(self.block))
    }
}

fn periods<'a>(v: Option<&'a Value>, field: &'static str) -> Read<Vec<Period<'a>>> {
    rows(v, field)?
        .iter()
        .map(|p| {
            Ok(Period {
                weekday: opt_str(p.get("weekday"), field)?,
                block: opt_str(p.get("block"), field)?,
            })
        })
        .collect()
}

fn keys(v: Option<&Value>, field: &'static str) -> Read<Vec<String>> {
    Ok(periods(v, field)?.iter().map(Period::key).collect())
}

/// The linked choice as held.
struct Choice<'a> {
    applies_to: Read<Option<&'a str>>,
    periods: Read<Vec<String>>,
    divisions: Read<Vec<Option<&'a str>>>,
}

/// Where the set sits: its cells' periods and divisions, and whether every schedule was read.
struct Placed<'a> {
    periods: Read<HashSet<String>>,
    complete: Read<bool>,
    divisions: Read<HashSet<Option<&'a str>>>,
}

/// A division as read: its season and whether it is a holding record.
struct Division<'a> {
    season: Read<Option<&'a str>>,
    no_division: Read<bool>,
}

struct Ask<'a> {
    name: Read<Option<&'a str>>,
    choice: Option<Choice<'a>>,
    applies_to: Read<Option<&'a str>>,
    on: Read<Vec<Option<&'a str>>>,
    off: Read<Vec<Option<&'a str>>>,
    placed: Read<Placed<'a>>,
    seen_periods: Read<Vec<String>>,
    periods_on: Read<Vec<Period<'a>>>,
    season: Read<Option<&'a str>>,
    /// By id; a later row of an id replaces an earlier one.
    divisions: Read<HashMap<&'a str, Division<'a>>>,
}

fn read(request: &Value) -> Ask<'_> {
    let choice = match request.get("choice") {
        None | Some(Value::Null) => None,
        Some(c) => Some(Choice {
            applies_to: opt_str(c.get("appliesTo"), "choice"),
            periods: keys(c.get("periods"), "choice"),
            divisions: ids(c.get("divisions"), "choice"),
        }),
    };
    let placed = request
        .get("placed")
        .ok_or_else(|| missing("placed"))
        .and_then(|placed| {
            let cells = rows(placed.get("cells"), "placed")?;
            Ok(Placed {
                periods: cells
                    .iter()
                    .map(|c| {
                        Ok(Period {
                            weekday: opt_str(c.get("weekday"), "placed")?,
                            block: opt_str(c.get("block"), "placed")?,
                        }
                        .key())
                    })
                    .collect(),
                // Every schedule was read unless the part says otherwise (Apex's Places starts
                // complete).
                complete: match placed.get("complete") {
                    None | Some(Value::Null) => Ok(true),
                    given => ticked(given, "placed"),
                },
                divisions: cells.iter().try_fold(HashSet::new(), |mut there, cell| {
                    there.extend(ids(cell.get("divisions"), "placed")?);
                    Ok(there)
                }),
            })
        });
    let season = request
        .get("set")
        .ok_or_else(|| missing("set"))
        .and_then(|set| opt_str(set.get("season"), "set"));
    let divisions = list(request, "divisions").and_then(|list| {
        let mut found = HashMap::new();
        for d in list {
            let division = Division {
                season: opt_str(d.get("season"), "divisions"),
                no_division: ticked(d.get("noDivision"), "divisions"),
            };
            found.insert(str_of(d.get("id"), "divisions")?, division);
        }
        Ok(found)
    });
    Ask {
        name: opt_str(request.get("name"), "name"),
        choice,
        applies_to: opt_str(request.get("appliesTo"), "appliesTo"),
        on: ids(request.get("divisionsOn"), "divisionsOn"),
        off: ids(request.get("divisionsOff"), "divisionsOff"),
        placed,
        seen_periods: keys(request.get("seenPeriods"), "seenPeriods"),
        periods_on: periods(request.get("periodsOn"), "periodsOn"),
        season,
        divisions,
    }
}

/// Apex's `name.trim().length() > 80`: characters at or below a space off both ends, counted in
/// UTF-16 units (`LinkedChoiceChecks.LONGEST_NAME`, what the field holds).
fn too_long(name: Option<&str>) -> bool {
    name.is_some_and(|n| n.trim_matches(|c| c <= ' ').encode_utf16().count() > 80)
}

fn refused(problem: Problem) -> Failure {
    Failure::Refused { problem }
}

/// A field read before, raised again where the old code read it.
fn raise<T: Clone>(field: &Read<T>) -> Read<T> {
    field.clone()
}

/// Refused, in this order: a name longer than 80 (`nameTooLong`); a division ticked or unticked
/// while it applies to All (`divisionsWhileAll`); a period ticked that it doesn't hold, wasn't
/// seen holding and the set doesn't sit at (`periodNotThere`); a division ticked it doesn't name
/// that isn't one of the season's, is a holding record, or isn't where the set sits
/// (`divisionNotThere`). The last two name the `period` or `division` and whether every schedule
/// was read (`complete`), as today's sentence does. Unticking is never refused.
fn decide(ask: &Ask) -> Read<()> {
    if too_long(raise(&ask.name)?) {
        return Err(refused(Problem::of("nameTooLong")));
    }
    let applies_to = match raise(&ask.applies_to)? {
        Some(a) => Some(a),
        None => match &ask.choice {
            None => Some("All"),
            Some(c) => raise(&c.applies_to)?,
        },
    };
    let on = raise(&ask.on)?;
    let off = raise(&ask.off)?;
    if applies_to.is_some_and(|a| same_text(a, "All")) && !(on.is_empty() && off.is_empty()) {
        return Err(refused(Problem::of("divisionsWhileAll")));
    }
    let placed = ask.placed.as_ref().map_err(Clone::clone)?;
    let mut held: HashSet<String> = HashSet::new();
    if let Some(c) = &ask.choice {
        held.extend(raise(&c.periods)?);
        held.extend(raise(&ask.seen_periods)?);
    }
    let sits = placed.periods.as_ref().map_err(Clone::clone)?;
    let complete = raise(&placed.complete)?;
    for period in ask.periods_on.as_ref().map_err(Clone::clone)? {
        let key = period.key();
        if !held.contains(&key) && !sits.contains(&key) {
            let about = json!({ "weekday": period.weekday, "block": period.block });
            return Err(refused(
                Problem::of("periodNotThere")
                    .with("period", about)
                    .with("complete", json!(complete)),
            ));
        }
    }
    let mut asked: Vec<&str> = on.into_iter().flatten().collect();
    if let Some(c) = &ask.choice {
        let named = c.divisions.as_ref().map_err(Clone::clone)?;
        asked.retain(|d| !named.contains(&Some(d)));
    }
    if asked.is_empty() {
        return Ok(());
    }
    let there = placed.divisions.as_ref().map_err(Clone::clone)?;
    let season = raise(&ask.season)?;
    let found = ask.divisions.as_ref().map_err(Clone::clone)?;
    for d in asked {
        let offered = match found.get(d) {
            None => false,
            Some(division) => {
                raise(&division.season)? == season
                    // DIV-1.1: a holding record is no division.
                    && !raise(&division.no_division)?
                    && (there.is_empty() || there.contains(&Some(d)))
            }
        };
        if !offered {
            return Err(refused(
                Problem::of("divisionNotThere")
                    .with("division", json!(d))
                    .with("complete", json!(complete)),
            ));
        }
    }
    Ok(())
}

/// Answers `{ "ok": true }`, or the refusal.
pub fn linked_choice_edit(request: &Value) -> Result<Value, Failure> {
    decide(&read(request))?;
    Ok(json!({ "ok": true }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_counted_as_apex_counts_them() {
        assert!(!too_long(Some(&format!("  {}  ", "a".repeat(80)))));
        assert!(too_long(Some(&"a".repeat(81))));
        assert!(!too_long(None));
    }
}
