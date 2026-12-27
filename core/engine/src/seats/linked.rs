//! Linked choices, placed as sets before any time is solved (ELECT-4.2, 4.3; `linkedSetPlan` and
//! `placeLinkedChoices`): which are sets here, over which periods, and who gets each, as one
//! matching of campers to sets. What can't be placed as a set is filled one period at a time, and
//! [`split`] says of whom and why, by the same reading the seating goes by.

use std::collections::{HashMap, HashSet};

use crate::js::compare_text;
use crate::min_cost::{FORBIDDEN, min_cost_assign};

use super::camp::{Camp, Camper};
use super::choices::{Choices, Held};
use super::output::{How, NotWhole, Seat, SetAside, Split};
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
    /// Another set keeps the seats of one of its periods ([`Sets::aside`]).
    pub is_aside: bool,
}

/// A run's sets, by id, and those of them set aside, by name.
pub struct Sets<'a> {
    pub all: Vec<Set<'a>>,
    pub aside: Vec<SetAside<'a>>,
}

/// Whether a camper who asked for a set, and is at camp for some of it, can take it whole.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Standing {
    Whole,
    Not(NotWhole),
}

impl Set<'_> {
    /// `None` for a camper who didn't ask for the set at place `at`, or takes none of its times.
    /// One away at a time of it, or holding a locked seat at one (the lock stands), can't take it whole.
    fn standing(&self, camp: &Camp, camper: Camper, asked: Option<Held>) -> Option<Standing> {
        asked?;
        let mut times = self.times.iter().filter_map(|t| camp.times.get(*t));
        if !times.clone().any(|t| t.attends(camper)) {
            return None;
        }
        Some(if self.is_aside {
            Standing::Not(NotWhole::Shared)
        } else if !times.clone().all(|t| t.attends(camper)) {
            Standing::Not(NotWhole::Absent)
        } else if times.any(|t| t.holds_lock(camper)) {
            Standing::Not(NotWhole::Locked)
        } else {
            Standing::Whole
        })
    }
}

/// A time and an activity or offering, as one text joined by a NUL: two pairs that join alike
/// are one, as they always were.
fn slot(time: &str, other: &str) -> String {
    format!("{time}\u{0}{other}")
}

/// The run's sets, by id. Linked means more than one time. A period the run can't give (its time
/// isn't in the run, or its offering isn't offered then) is left out. Of sets holding the same
/// seats, the first by name, then id, keeps them; the others are set aside, no sets to seat by.
pub fn sets<'a>(request: &'a Request<'a>, camp: &Camp<'a>) -> Sets<'a> {
    let mut periods: HashMap<&str, Vec<&LinkedTime>> = HashMap::new();
    for p in &request.linked_times {
        periods.entry(p.linked).or_default().push(p);
    }
    periods.retain(|_, all| {
        all.iter()
            .any(|p| all.first().is_some_and(|f| f.time != p.time))
    });
    if periods.is_empty() {
        return Sets {
            all: Vec::new(),
            aside: Vec::new(),
        };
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
                is_aside: false,
            });
        }
    }

    // One comparison for both orders, so the WebAssembly holds one sort.
    let order = |by_name: bool| {
        move |a: &Set, b: &Set| {
            let names = if by_name { (a.name, b.name) } else { ("", "") };
            compare_text(names.0, names.1).then_with(|| compare_text(a.id, b.id))
        }
    };
    sets.sort_by(order(true));
    let time_of = |time: usize| camp.times.get(time).map_or("", |t| t.id);
    // The periods whose seats are kept, and by which set.
    let mut holding: Vec<(String, &str)> = Vec::new();
    let mut aside = Vec::new();
    for set in &mut sets {
        let from = holding.len();
        for (time, activity) in &set.periods {
            let slot = slot(time_of(*time), activity);
            let held = holding.iter().take(from).find(|(held, _)| *held == slot);
            if let Some((_, kept)) = held {
                let (id, time) = (set.id, time_of(*time));
                aside.push(SetAside { id, kept, time });
                set.is_aside = true;
                holding.truncate(from);
                break;
            }
            holding.push((slot, set.id));
        }
    }
    sets.sort_by(order(false));
    Sets { all: sets, aside }
}

/// Who gets each set, none of them set aside: the seats at each of the run's times, in camper order.
pub fn place<'a>(camp: &Camp<'a>, sets: &[Set<'a>], choices: &Choices) -> Vec<Vec<Seat<'a>>> {
    let mut seats: Vec<Vec<Seat>> = camp.times.iter().map(|_| Vec::new()).collect();
    let wants = |camper: Camper, at: usize, set: &Set| -> Option<Held> {
        let held = choices.for_set(camper, at, &set.times);
        held.filter(|_| set.standing(camp, camper, held) == Some(Standing::Whole))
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
                seats.push(Seat {
                    camper: *camper,
                    activity,
                    how: How::Linked {
                        set_id: set.id,
                        key: set.key,
                        held: *held,
                    },
                });
            }
        }
    }
    seats
}

/// Whoever asked for a linked choice and can't take it whole (ELECT-6.9), by linked choice, then in
/// the order the campers were `listed`. Sets sharing a key are one linked choice, a copy for each
/// division: a camper who can take one copy whole is told nothing of the others, and a reason is
/// given once.
pub fn split<'a>(
    camp: &Camp<'a>,
    sets: &'a Sets<'a>,
    choices: &Choices,
    listed: &[&'a str],
) -> Vec<Split<'a>> {
    let standings = |camper: Camper| -> Vec<(&str, Option<Standing>)> {
        let each = sets.all.iter().enumerate().map(|(i, set)| {
            let asked = choices.for_set(camper, i, &set.times);
            (set.key, set.standing(camp, camper, asked))
        });
        each.collect()
    };
    let mut seen: HashSet<&str> = HashSet::new();
    let once = listed.iter().filter(|id| seen.insert(id));
    let campers = once.filter_map(|id| camp.camper(id));
    let campers: Vec<_> = campers.map(|c| (c.id, standings(c))).collect();

    let mut split = Vec::new();
    for (i, set) in sets.all.iter().enumerate() {
        for (camper, standings) in &campers {
            let Some(here @ (key, Some(Standing::Not(why)))) = standings.get(i).copied() else {
                continue;
            };
            let whole = standings.contains(&(key, Some(Standing::Whole)));
            if !whole && !standings.iter().take(i).any(|before| *before == here) {
                split.push(Split {
                    camper,
                    id: set.id,
                    why,
                    aside: sets.aside.iter().find(|aside| aside.id == set.id),
                });
            }
        }
    }
    split
}
