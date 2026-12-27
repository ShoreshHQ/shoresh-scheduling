//! What each camper asked for: the best rank they gave each key, and each linked choice, at each
//! time.

use std::collections::HashMap;
use std::hash::Hash;

use super::camp::{Camp, Camper};
use super::linked::Set;
use super::read::{Kind, Linked, Request};

/// The best rank a camper gave (1 is their first choice; lower is better).
#[derive(Clone, Copy)]
pub struct Held {
    pub rank: f64,
    /// Whether every row giving this rank came from a sheet with an order (`rankKind.js`
    /// hasOrderingEvidence).
    ordered: bool,
    /// How the first row giving it was written.
    pub kind: Option<Kind>,
}

impl Held {
    /// Ranked, not first, and the sheet showed an order.
    pub fn not_top_choice(self) -> bool {
        self.rank > 1.0 && self.ordered
    }
}

/// The better (lower) of two ranks.
fn better(held: Option<Held>, other: Option<Held>) -> Option<Held> {
    match (held, other) {
        (Some(h), Some(o)) if h.rank < o.rank => Some(h),
        (Some(h), Some(o)) if h.rank == o.rank => Some(Held {
            ordered: h.ordered && o.ordered,
            kind: h.kind,
            ..o
        }),
        (held, other) => other.or(held),
    }
}

/// Ranks by camper and by what they chose, `None` for the time where the choice is for the whole
/// week. A row with a blank rank is kept: at its time, it stands in place of the whole week's.
struct Ranks<K>(HashMap<(usize, K, Option<usize>), Option<Held>>);

impl<K: Copy + Eq + Hash> Ranks<K> {
    fn add(&mut self, camper: Camper, chosen: K, time: Option<usize>, given: Option<Held>) {
        let held = self.0.entry((camper.at, chosen, time)).or_default();
        *held = better(*held, given);
    }

    fn get(&self, camper: Camper, chosen: K, time: Option<usize>) -> Option<Option<Held>> {
        self.0.get(&(camper.at, chosen, time)).copied()
    }
}

pub struct Choices<'a> {
    by_key: Ranks<&'a str>,
    /// By a linked choice's place among the sets.
    by_set: Ranks<usize>,
}

impl<'a> Choices<'a> {
    pub fn of(request: &'a Request<'a>, camp: &Camp<'a>, sets: &[Set<'a>]) -> Self {
        // Of linked choices sharing an id, the last gives the key.
        let known: HashMap<&str, &Linked> = request.linked.iter().map(|l| (l.id, l)).collect();
        let place: HashMap<&str, usize> = sets.iter().enumerate().map(|(i, s)| (s.id, i)).collect();
        // A set offered to two divisions arrives as one linked choice each, sharing a key.
        let mut sharing: HashMap<&str, Vec<usize>> = HashMap::new();
        for l in &request.linked {
            if let (Some(key), Some(set)) = (l.key, place.get(l.id)) {
                sharing.entry(key).or_default().push(*set);
            }
        }

        let mut choices = Choices {
            by_key: Ranks(HashMap::new()),
            by_set: Ranks(HashMap::new()),
        };
        for c in &request.choices {
            // No one reads a choice of no camper in the run, or for a time not in it.
            let Some(camper) = c.camper.and_then(|id| camp.camper(id)) else {
                continue;
            };
            let time = c.time.map(|id| camp.time(id));
            if time == Some(None) {
                continue;
            }
            let time = time.flatten();
            let given = c.rank.map(|rank| Held {
                rank,
                ordered: matches!(c.kind, Some(Kind::Cell | Kind::Ordered)),
                kind: c.kind,
            });
            let linked = c.linked.and_then(|id| known.get(id));
            if let Some(key) = c.key.or(linked.and_then(|l| l.key)) {
                choices.by_key.add(camper, key, time, given);
            }
            // A choice naming a linked choice the run knows reaches that one alone; otherwise its
            // key reaches every linked choice sharing it.
            let sets = match (linked, c.key) {
                (Some(l), _) => place.get(l.id).map(std::slice::from_ref),
                (None, Some(key)) => sharing.get(key).map(Vec::as_slice),
                (None, None) => None,
            };
            for set in sets.unwrap_or_default() {
                choices.by_set.add(camper, *set, time, given);
            }
        }
        choices
    }

    /// What a camper gave a key at a time: their choice for that time, else the whole week's.
    pub fn at(&self, camper: Camper, key: Option<&'a str>, time: usize) -> Option<Held> {
        let there = self.by_key.get(camper, key?, Some(time));
        there.or_else(|| self.by_key.get(camper, key?, None))?
    }

    /// What a camper gave the set at place `set`: the best of the whole week's and its own times'.
    /// A time they didn't rank is silent, not a vote against.
    pub fn for_set(&self, camper: Camper, set: usize, times: &[usize]) -> Option<Held> {
        let whole_week = self.by_set.get(camper, set, None).flatten();
        times.iter().fold(whole_week, |best, time| {
            better(best, self.by_set.get(camper, set, Some(*time)).flatten())
        })
    }
}
