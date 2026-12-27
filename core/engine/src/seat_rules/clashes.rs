//! The door's `placeClashes` (`ElectivePlaceClashes.overOf` with `addOne` and `fitOf`,
//! ELECT-5.15): the places an elective set's groups double-book.

use std::collections::HashMap;

use serde_json::{Value, json};

use crate::failure::Failure;
use crate::js::compare_text;

use super::fields::{day_str, list, missing, opt_str, or_null, slot_of, str_of};
use crate::order::sort_by;

/// A period of the week: its slot ("2027-07-06|tb1"), day and block.
struct Period<'a> {
    slot: String,
    day: &'a str,
    block: Option<&'a str>,
}

fn period<'a>(v: &'a Value, field: &'static str) -> Result<Period<'a>, Failure> {
    let day = day_str(v.get("day"), field)?;
    let block = opt_str(v.get("block"), field)?;
    Ok(Period {
        slot: slot_of(day, block),
        day,
        block,
    })
}

/// A place's name and the groups that fit.
struct Place<'a> {
    name: Option<&'a str>,
    fit: i64,
}

struct Ask<'a> {
    /// Each group's slot and place (a group of no place counts nowhere).
    groups: Vec<(String, Option<&'a str>)>,
    /// By id; a later row of an id replaces an earlier one.
    places: HashMap<&'a str, Place<'a>>,
    periods: Vec<Period<'a>>,
}

fn read(request: &Value) -> Result<Ask<'_>, Failure> {
    let groups = list(request, "groups")?
        .iter()
        .map(|g| {
            Ok((
                period(g, "groups")?.slot,
                opt_str(g.get("place"), "groups")?,
            ))
        })
        .collect::<Result<_, Failure>>()?;
    let mut places = HashMap::new();
    for p in list(request, "places")? {
        let fit = match p.get("fit") {
            None | Some(Value::Null) => 1.0,
            Some(n) => n.as_f64().ok_or_else(|| missing("places"))?,
        };
        // A place's groups that fit: below 1 is 1; else its whole part (Apex Decimal.intValue).
        #[allow(clippy::cast_possible_truncation)]
        let fit = if fit < 1.0 { 1 } else { fit.trunc() as i64 };
        let id = str_of(p.get("id"), "places")?;
        let name = opt_str(p.get("name"), "places")?;
        places.insert(id, Place { name, fit });
    }
    let periods = list(request, "periods")?
        .iter()
        .map(|p| period(p, "periods"))
        .collect::<Result<_, Failure>>()?;
    Ok(Ask {
        groups,
        places,
        periods,
    })
}

/// Each place holding more groups than fit, at each time once (its first period), by name then
/// id, in the order of the periods. Answers `{ over: [{ day, block, place }] }`.
pub fn place_clashes(request: &Value) -> Result<Value, Failure> {
    let ask = read(request)?;
    // Slot -> each place's groups, places in the order first met.
    let mut counts: HashMap<&str, Vec<(&str, i64)>> = HashMap::new();
    let mut index: HashMap<(&str, &str), usize> = HashMap::new();
    for (slot, place) in &ask.groups {
        let here = counts.entry(slot).or_default();
        if let Some(place) = *place {
            let i = *index.entry((slot, place)).or_insert_with(|| {
                here.push((place, 0));
                here.len() - 1
            });
            if let Some(at) = here.get_mut(i) {
                at.1 += 1;
            }
        }
    }
    let mut over = Vec::new();
    for at in &ask.periods {
        let Some(here) = counts.remove(at.slot.as_str()) else {
            continue;
        };
        let mut found: Vec<(String, &str)> = here
            .into_iter()
            .filter_map(|(place, groups)| {
                let p = ask.places.get(place)?;
                (groups > p.fit).then(|| (format!("{}|{place}", or_null(p.name)), place))
            })
            .collect();
        sort_by(&mut found, |a, b| compare_text(&a.0, &b.0));
        for (_, place) in found {
            over.push(json!({ "day": at.day, "block": at.block, "place": place }));
        }
    }
    Ok(json!({ "over": over }))
}
