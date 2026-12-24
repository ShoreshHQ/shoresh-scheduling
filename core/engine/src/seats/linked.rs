//! Linked choices, placed as sets before any time is solved (ELECT-4.2, 4.3; `linkedSetPlan` and
//! `placeLinkedChoices`): which are sets here, over which periods, and who gets each, as one
//! matching of campers to sets. What can't be placed as a set is filled one period at a time.

use std::collections::{HashMap, HashSet};

use crate::js::compare_text;
use crate::min_cost::{FORBIDDEN, min_cost_assign};

use super::camp::{Camp, Camper};
use super::choices::{Choices, Held};
use super::read::{LinkedTime, Request};

/// A linked choice taken whole: every period the run can give it, or none.
pub struct Set<'a> {
    pub id: &'a str,
    /// What its seats say was chosen: its key, else its id.
    pub key: &'a str,
    name: &'a str,
    /// Each period's time (its place) and activity, by time id, then activity.
    periods: Vec<(usize, &'a str)>,
    /// The periods' times, each once.
    times: Vec<usize>,
    /// The fewest seats left at any period, after locks.
    room: u32,
}

/// A seat a set gives.
pub struct SetSeat<'a> {
    pub camper: Camper<'a>,
    pub activity: &'a str,
    pub set_id: &'a str,
    pub key: &'a str,
    pub held: Held,
}

/// A time and an activity or offering, as one text joined by a NUL: two pairs that join alike
/// are one, as they always were.
fn slot(time: &str, other: &str) -> String {
    format!("{time}\u{0}{other}")
}

/// The run's sets, by id. Linked means more than one time. A period the run can't give (its time
/// isn't in the run, or its offering isn't offered then) is left out. Of sets holding the same
/// seats, the first by name, then id, keeps them; the others aren't sets here.
pub fn sets<'a>(request: &'a Request<'a>, camp: &Camp<'a>) -> Vec<Set<'a>> {
    let mut periods: HashMap<&str, Vec<&LinkedTime>> = HashMap::new();
    for p in &request.linked_times {
        periods.entry(p.linked).or_default().push(p);
    }
    periods.retain(|_, all| {
        all.iter()
            .any(|p| all.first().is_some_and(|f| f.time != p.time))
    });
    if periods.is_empty() {
        return Vec::new();
    }

    let mut offered: HashSet<String> = HashSet::new();
    // Of offerings sharing a time and activity, the last gives the seats.
    let mut seats_left: HashMap<String, u32> = HashMap::new();
    for o in &request.offerings {
        offered.insert(slot(o.time, o.named));
        if camp.time(o.time).is_some() {
            seats_left.insert(slot(o.time, o.activity), o.seats);
        }
    }
    for l in &request.locks {
        if let Some(left) = seats_left.get_mut(&slot(l.time, l.activity)) {
            *left = left.saturating_sub(1);
        }
    }

    let mut sets: Vec<Set> = Vec::new();
    // Of linked choices sharing an id, the last is the one meant.
    for l in request.linked.iter().rev() {
        let Some(mut all) = periods.remove(l.id) else {
            continue;
        };
        all.retain(|p| camp.time(p.time).is_some() && offered.contains(&slot(p.time, p.offering)));
        all.sort_by(|a, b| {
            compare_text(a.time, b.time).then_with(|| compare_text(a.activity, b.activity))
        });
        let left = |p: &&LinkedTime| seats_left.get(&slot(p.time, p.activity)).copied();
        let room = all.iter().map(|p| left(p).unwrap_or(0)).min();
        let place = |p: &LinkedTime<'a>| Some((camp.time(p.time)?, p.activity));
        let periods: Vec<(usize, &str)> = all.into_iter().filter_map(place).collect();
        let mut times: Vec<usize> = periods.iter().map(|p| p.0).collect();
        times.dedup();
        // No room worked out: no period to give.
        if let Some(room) = room {
            sets.push(Set {
                id: l.id,
                key: l.key.unwrap_or(l.id),
                name: l.name,
                periods,
                times,
                room,
            });
        }
    }

    sets.sort_by(|a, b| compare_text(a.name, b.name).then_with(|| compare_text(a.id, b.id)));
    let mut holding: HashSet<String> = HashSet::new();
    sets.retain(|set| {
        let slot = |(time, activity): &(usize, &str)| {
            slot(camp.times.get(*time).map_or("", |t| t.id), activity)
        };
        let keeps = !set.periods.iter().any(|p| holding.contains(&slot(p)));
        if keeps {
            holding.extend(set.periods.iter().map(slot));
        }
        keeps
    });
    sets.sort_by(|a, b| compare_text(a.id, b.id));
    sets
}

/// Who gets each set: the seats at each of the run's times, in camper order.
pub fn place<'a>(camp: &Camp<'a>, sets: &[Set<'a>], choices: &Choices) -> Vec<Vec<SetSeat<'a>>> {
    let mut seats: Vec<Vec<SetSeat>> = camp.times.iter().map(|_| Vec::new()).collect();
    // A camper away at one of a set's times, or holding a locked seat at one (the lock stands),
    // can't take it whole.
    let wants = |camper: Camper, at: usize, set: &Set| -> Option<Held> {
        let held = choices.for_set(camper, at, &set.times)?;
        let mut times = set.times.iter().filter_map(|t| camp.times.get(*t));
        let free = times.all(|t| t.attends(camper) && !t.holds_lock(camper));
        free.then_some(held)
    };
    let mut wanting: Vec<(Camper, Vec<Option<Held>>)> = Vec::new();
    for camper in &camp.listed {
        let sets = sets.iter().enumerate();
        let wanted: Vec<Option<Held>> = sets.map(|(i, set)| wants(*camper, i, set)).collect();
        if wanted.iter().any(Option::is_some) {
            wanting.push((*camper, wanted));
        }
    }

    // A set not asked for is forbidden, not costed: filling each time guarantees a seat.
    let cost: Vec<f64> = wanting
        .iter()
        .flat_map(|(_, wanted)| wanted)
        .map(|held| held.map_or(FORBIDDEN, |h| h.rank))
        .collect();
    let room: Vec<u32> = sets.iter().map(|s| s.room).collect();
    let placed = min_cost_assign(&cost, &room);
    for ((camper, wanted), at) in wanting.iter().zip(placed) {
        let Some(at) = at else {
            continue;
        };
        let (Some(set), Some(Some(held))) = (sets.get(at), wanted.get(at)) else {
            continue;
        };
        for (time, activity) in &set.periods {
            if let Some(seats) = seats.get_mut(*time) {
                seats.push(SetSeat {
                    camper: *camper,
                    activity,
                    set_id: set.id,
                    key: set.key,
                    held: *held,
                });
            }
        }
    }
    seats
}
