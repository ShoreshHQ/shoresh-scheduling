//! Who and when: the run's campers and elective times, each once and in the order the solver
//! takes them, and what each time holds. Orders are over ids, compared by UTF-16 code unit
//! (GEN-1.1), never the order the rows arrived in (ELECT-5.1).

use std::collections::{HashMap, HashSet};

use crate::js::compare_text;

use super::read::{Offering, Request, Time};
use crate::order::sort_by;

/// A camper, with their place in id order.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Camper<'a> {
    pub at: usize,
    pub id: &'a str,
}

pub struct ElectiveTime<'a> {
    pub id: &'a str,
    /// What is offered then, by key, then activity.
    pub offered: Vec<&'a Offering<'a>>,
    /// The listed campers at camp then (ELECT-4.6), in order.
    pub here: Vec<Camper<'a>>,
    /// The seats locked then, by camper, then activity.
    pub locked: Vec<Locked<'a>>,
}

pub struct Locked<'a> {
    pub camper: Camper<'a>,
    pub activity: &'a str,
}

impl ElectiveTime<'_> {
    pub fn attends(&self, camper: Camper) -> bool {
        self.here.binary_search_by_key(&camper.at, |c| c.at).is_ok()
    }

    pub fn holds_lock(&self, camper: Camper) -> bool {
        let place = |l: &Locked| l.camper.at;
        self.locked.binary_search_by_key(&camper.at, place).is_ok()
    }
}

pub struct Camp<'a> {
    /// The campers listed, in order.
    pub listed: Vec<Camper<'a>>,
    /// The times in the order they are solved: by date, block, division, id.
    pub times: Vec<ElectiveTime<'a>>,
    campers: HashMap<&'a str, Camper<'a>>,
    time_places: HashMap<&'a str, usize>,
}

impl<'a> Camp<'a> {
    pub fn of(request: &'a Request<'a>) -> Self {
        let in_list: HashSet<&str> = request.campers.iter().copied().collect();
        // A lock may seat someone the list leaves out.
        let locked = request.locks.iter().map(|l| l.camper);
        let mut ids: Vec<&str> = request.campers.iter().copied().chain(locked).collect();
        sort_by(&mut ids, |a, b| compare_text(a, b));
        ids.dedup();
        let everyone = ids.iter().enumerate().map(|(at, id)| Camper { at, id });
        let listed: Vec<Camper> = everyone
            .clone()
            .filter(|c| in_list.contains(c.id))
            .collect();

        let mut camp = Camp {
            campers: everyone.map(|c| (c.id, c)).collect(),
            times: Vec::new(),
            time_places: HashMap::new(),
            listed,
        };
        for id in time_order(&request.times) {
            camp.time_places.entry(id).or_insert_with(|| {
                camp.times.push(ElectiveTime {
                    id,
                    offered: Vec::new(),
                    here: Vec::new(),
                    locked: Vec::new(),
                });
                camp.times.len() - 1
            });
        }
        camp.fill(request);
        camp
    }

    /// What each time holds; rows for a time not in the run are left out.
    fn fill(&mut self, request: &'a Request<'a>) {
        for o in &request.offerings {
            if let Some(time) = self.time_mut(o.time) {
                time.offered.push(o);
            }
        }
        for l in &request.locks {
            if let Some(camper) = self.camper(l.camper)
                && let Some(time) = self.time_mut(l.time)
            {
                time.locked.push(Locked {
                    camper,
                    activity: l.activity,
                });
            }
        }
        if let Some(attendance) = &request.attendance {
            for camper in self.listed.clone() {
                for id in attendance.get(camper.id).into_iter().flatten() {
                    if let Some(time) = self.time_mut(id)
                        && time.here.last() != Some(&camper)
                    {
                        time.here.push(camper);
                    }
                }
            }
        }
        for time in &mut self.times {
            if request.attendance.is_none() {
                time.here.clone_from(&self.listed);
            }
            sort_by(&mut time.offered, |a, b| {
                let key = |o: &Offering<'a>| o.key.name().unwrap_or("");
                compare_text(key(a), key(b)).then_with(|| compare_text(a.activity, b.activity))
            });
            sort_by(&mut time.locked, |a, b| {
                let camper = a.camper.at.cmp(&b.camper.at);
                camper.then_with(|| compare_text(a.activity, b.activity))
            });
        }
    }

    fn time_mut(&mut self, id: &str) -> Option<&mut ElectiveTime<'a>> {
        self.times.get_mut(*self.time_places.get(id)?)
    }

    /// The camper of this id, if listed or locked.
    pub fn camper(&self, id: &str) -> Option<Camper<'a>> {
        self.campers.get(id).copied()
    }

    /// The place of the time of this id, if in the run.
    pub fn time(&self, id: &str) -> Option<usize> {
        self.time_places.get(id).copied()
    }
}

/// The times' ids as they are solved. One listed twice comes twice, its first place its own.
fn time_order<'a>(times: &[Time<'a>]) -> impl Iterator<Item = &'a str> {
    let mut order: Vec<&Time> = times.iter().collect();
    // Adding 0 makes -0 a plain 0, equal to it.
    let number = |a: f64, b: f64| (a + 0.0).total_cmp(&(b + 0.0));
    sort_by(&mut order, |a, b| {
        compare_text(a.date, b.date)
            .then_with(|| number(a.block_order, b.block_order))
            .then_with(|| number(a.division_order, b.division_order))
            .then_with(|| compare_text(a.id, b.id))
    });
    order.into_iter().map(|t| t.id)
}
