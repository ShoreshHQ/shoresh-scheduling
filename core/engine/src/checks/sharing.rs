//! The rules a time block shares between cells: too many groups doing an activity at once, a
//! one-division activity sharing with another division (GEN-9.11), a place over what fits, and
//! a place crowded by elective sets with no activity to carry a dot (GEN-9.12). Each is marked
//! in the block it is broken in, and said once for the whole placement.

use crate::js::compare_text;
use crate::week_rules::rule;
use crate::words::{Named, reason_for};

use super::context::{Ctx, Mark, Placed, grouped, push_new};
use super::model::Others;

/// Groups doing an activity at once, over its limit.
pub fn groups_at_once<'c>(cx: &Ctx<'c>) -> Vec<Mark<'c>> {
    let mut out: Vec<(Mark<'c>, f64)> = Vec::new();
    // A placement over several blocks says it once: "with another program" if any has them.
    let mut with_others: Vec<&str> = Vec::new();
    for s in &cx.slots {
        let acts = s.here.iter().copied().filter(|x| x.is_activity());
        for (id, list) in grouped(acts, |x| Some(x.p.id.clone())) {
            let Some(limit) = cx.m.act(&id).and_then(|a| a.raw.at_once) else {
                continue;
            };
            if cx.room_activity(&id, s) <= limit {
                continue;
            }
            let other_program = cx.others(Others::Doing, &id, s) > 0.0;
            let n = Named {
                groups_at_once: limit,
                other_program,
                ..Named::default()
            };
            for x in list {
                if other_program {
                    with_others.push(&x.p.key);
                }
                out.push((
                    cx.mark_with(x, rule::GROUPS_AT_ONCE, &n, Some(s.at.1)),
                    limit,
                ));
            }
        }
    }
    out.into_iter()
        .map(|(mut m, limit)| {
            let n = Named {
                groups_at_once: limit,
                other_program: with_others.contains(&m.p.p.key.as_str()),
                ..Named::default()
            };
            m.whole = Some(reason_for(rule::GROUPS_AT_ONCE, &n, cx.t));
            m
        })
        .collect()
}

fn place_name(cx: &Ctx<'_>, loc: &str) -> String {
    cx.m.places
        .get(loc)
        .map(|p| p.name.clone())
        .unwrap_or_default()
}

/// GEN-9.11: a one-division activity shares its place, or itself, with no other division.
pub fn same_division<'c>(cx: &Ctx<'c>) -> Vec<Mark<'c>> {
    let mut out = Vec::new();
    for s in &cx.slots {
        let b = Some(s.at.1);
        for (loc, list) in &s.places {
            let n = Named {
                place: place_name(cx, loc),
                ..Named::default()
            };
            let others = cx.others(Others::AtPlace, loc, s) > 0.0;
            let mut clashing: Vec<&Placed<'_>> = Vec::new();
            for &x in list.iter().filter(|x| x.strict()) {
                if others {
                    push_new(&mut clashing, x);
                }
                for &y in list {
                    if y != x && y.division != x.division {
                        push_new(&mut clashing, x);
                        push_new(&mut clashing, y);
                    }
                }
            }
            for x in clashing.into_iter().filter(|x| x.is_activity()) {
                out.push(cx.mark_with(x, rule::SAME_DIVISION, &n, b));
            }
        }
        let strict = s.here.iter().copied().filter(|x| x.strict());
        for (id, list) in grouped(strict, |x| Some(x.p.id.clone())) {
            let loc = list.first().and_then(|x| x.place.as_deref());
            let mut divisions = Vec::new();
            for x in &list {
                push_new(&mut divisions, &x.division);
            }
            let mixed = loc.is_none() && divisions.len() > 1;
            if !mixed && cx.others(Others::Doing, &id, s) == 0.0 {
                continue;
            }
            let n = Named {
                place: loc.map(|l| place_name(cx, l)).unwrap_or_default(),
                ..Named::default()
            };
            for x in list {
                out.push(cx.mark_with(x, rule::SAME_DIVISION, &n, b));
            }
        }
    }
    out
}

/// A place over what fits: each activity there, which could move.
pub fn place_capacity<'c>(cx: &Ctx<'c>) -> Vec<Mark<'c>> {
    let mut out: Vec<(Mark<'c>, String)> = Vec::new();
    // A placement over several blocks says it once, naming what is there in any of them.
    let mut in_use: Vec<(&str, Vec<String>)> = Vec::new();
    for s in &cx.slots {
        for (loc, list) in &s.places {
            let Some(place) = cx.m.places.get(loc) else {
                continue;
            };
            let movable: Vec<&Placed<'_>> =
                list.iter().copied().filter(|x| x.is_activity()).collect();
            if cx.room_place(loc, s) <= place.fit || movable.is_empty() {
                continue;
            }
            let in_use_by = if cx.others(Others::AtPlace, loc, s) > 0.0 {
                cx.m.other_names(loc, s.at.0, s.block_id())
            } else {
                Vec::new()
            };
            let n = Named {
                place: place.name.clone(),
                in_use_by,
                ..Named::default()
            };
            for x in movable {
                let key = x.p.key.as_str();
                let names = match in_use.iter().position(|(k, _)| *k == key) {
                    Some(i) => in_use.get_mut(i),
                    None => {
                        in_use.push((key, Vec::new()));
                        in_use.last_mut()
                    }
                };
                if let Some((_, names)) = names {
                    for name in &n.in_use_by {
                        push_new(names, name.clone());
                    }
                }
                out.push((
                    cx.mark_with(x, rule::PLACE_CAPACITY, &n, Some(s.at.1)),
                    place.name.clone(),
                ));
            }
        }
    }
    out.into_iter()
        .map(|(mut m, place)| {
            let mut in_use_by = in_use
                .iter()
                .find(|(k, _)| *k == m.p.p.key)
                .map(|(_, names)| names.clone())
                .unwrap_or_default();
            in_use_by.sort_by(|a, b| compare_text(a, b));
            let n = Named {
                place,
                in_use_by,
                ..Named::default()
            };
            m.whole = Some(reason_for(rule::PLACE_CAPACITY, &n, cx.t));
            m
        })
        .collect()
}

/// GEN-9.12: a place over what fits at a time an elective set is on, with no activity there to
/// carry a dot: listed once, never dotted.
pub fn crowded_by_electives<'c>(cx: &Ctx<'c>) -> Vec<Mark<'c>> {
    let mut out = Vec::new();
    for s in cx
        .slots
        .iter()
        .filter(|s| s.here.iter().any(|x| x.elective))
    {
        for (loc, list) in &s.places {
            let Some(place) = cx.m.places.get(loc) else {
                continue;
            };
            if list.iter().any(|x| x.is_activity())
                || Ctx::groups_there(list, loc) == 0.0
                || cx.room_place(loc, s) <= place.fit
            {
                continue;
            }
            let Some(&p) = list
                .iter()
                .find(|x| x.elective && Ctx::groups_there(&[x], loc) > 0.0)
                .or_else(|| list.first())
            else {
                continue;
            };
            let n = Named {
                place: place.name.clone(),
                in_use_by: cx.m.other_names(loc, s.at.0, s.block_id()),
                ..Named::default()
            };
            out.push(cx.mark_with(p, rule::PLACE_CAPACITY, &n, Some(s.at.1)));
        }
    }
    out
}
