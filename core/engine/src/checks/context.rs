//! What every rule reads, worked out once per check: each placement with its facts (its
//! activity, its place, whether it is a placed elective set, its group's division, whether the
//! director kept it), and each day's time block with what is in it, by place.

use std::collections::HashMap;
use std::hash::Hash;

use crate::terms::Terms;
use crate::week_rules::Rule;
use crate::words::{Named, reason_for};

use super::day::ShownDay;
use super::model::{Act, CheckModel, Division, Others, SetPlace};
use super::placements::{Kind, Placement};

/// Items by a key, keys in the order first met, each key's items in order.
pub fn grouped<K: Eq + Hash + Clone, T>(
    items: impl IntoIterator<Item = T>,
    key: impl Fn(&T) -> Option<K>,
) -> Vec<(K, Vec<T>)> {
    let mut out: Vec<(K, Vec<T>)> = Vec::new();
    let mut at: HashMap<K, usize> = HashMap::new();
    for item in items {
        let Some(k) = key(&item) else { continue };
        match at.get(&k).and_then(|&i| out.get_mut(i)) {
            Some((_, list)) => list.push(item),
            None => {
                at.insert(k.clone(), out.len());
                out.push((k, vec![item]));
            }
        }
    }
    out
}

/// Pushes an item unless the list has it.
pub fn push_new<T: PartialEq>(list: &mut Vec<T>, item: T) {
    if !list.contains(&item) {
        list.push(item);
    }
}

/// A placement with what the rules read of it.
pub struct Placed<'c> {
    /// Its place in the week's list of placements.
    pub n: usize,
    /// The placement.
    pub p: Placement,
    /// Its day.
    pub day: &'c ShownDay,
    /// For an activity, the activity checked (none when it isn't running this week).
    pub act: Option<&'c Act<'c>>,
    /// Where it takes place, if it is a place the camp has set up.
    pub place: Option<String>,
    /// GEN-2.2: an elective set placed on the grid by its record.
    pub elective: bool,
    /// Its group's division.
    pub division: Division,
    /// The director kept it.
    pub locked: bool,
    /// For a placed elective set, each place its offerings take up, for its group.
    pub sets: Vec<SetPlace>,
}

impl PartialEq for Placed<'_> {
    fn eq(&self, other: &Self) -> bool {
        self.n == other.n
    }
}

impl Placed<'_> {
    /// Whether it is an activity.
    pub fn is_activity(&self) -> bool {
        self.p.is_activity()
    }

    /// Whether it is an activity whose id is this.
    pub fn is_activity_id(&self, id: &str) -> bool {
        self.is_activity() && self.p.id == id
    }

    /// GEN-9.11: an activity set up for one division at a time.
    pub fn strict(&self) -> bool {
        self.act.is_some_and(|a| a.raw.same_division)
    }

    /// The places its elective set takes up that the camp has set up, each once, in order.
    fn set_places(&self) -> Vec<&str> {
        let mut out = Vec::new();
        for s in self.sets.iter().filter(|s| s.known) {
            push_new(&mut out, s.location.as_str());
        }
        out
    }
}

/// Every placement of the week with its facts, in the order met.
pub fn placed<'c>(
    days: &'c [ShownDay],
    list: Vec<Placement>,
    m: &'c CheckModel<'c>,
) -> Vec<Placed<'c>> {
    list.into_iter()
        .enumerate()
        .filter_map(|(n, p)| {
            let day = days.get(p.d)?;
            let act = p.is_activity().then(|| m.act(&p.id)).flatten();
            let place = match p.kind {
                Kind::Activity => m.activity_place(&p.id),
                Kind::Fixed | Kind::Recurring => m.set_time_place(&p.id),
                Kind::Other(_) => None,
            }
            .filter(|l| m.places.get(l).is_some())
            .map(str::to_owned);
            let elective = day.placed_elective(&p.identity());
            let sets = if elective {
                m.set_places(&p.id, &p.group_id)
            } else {
                Vec::new()
            };
            Some(Placed {
                n,
                day,
                act,
                place,
                elective,
                division: m.division(&p.group_id),
                locked: m.locked.contains(&p.key),
                sets,
                p,
            })
        })
        .collect()
}

/// A day's time block, by the day's index and the block's.
pub type At = (usize, usize);

/// A day's time block and what is in it.
pub struct Slot<'c> {
    /// Which block.
    pub at: At,
    /// Its day.
    pub day: &'c ShownDay,
    /// Each placement covering it, in the order met.
    pub here: Vec<&'c Placed<'c>>,
    /// The placements at each place: each at its own place, and an elective set at every
    /// place its offerings use (GEN-9.11). Places in the order met.
    pub places: Vec<(String, Vec<&'c Placed<'c>>)>,
}

impl Slot<'_> {
    /// The block's id.
    pub fn block_id(&self) -> &str {
        self.day.block_id(self.at.1)
    }

    /// The placements at a place.
    pub fn at_place(&self, loc: &str) -> &[&Placed<'_>] {
        self.places
            .iter()
            .find(|(k, _)| k == loc)
            .map_or(&[][..], |(_, l)| l.as_slice())
    }
}

/// Each time block with something in it, in the order first met.
pub fn slots<'c>(placed: &'c [Placed<'c>]) -> Vec<Slot<'c>> {
    let covers = placed
        .iter()
        .flat_map(|x| x.p.blocks().map(move |b| ((x.p.d, b), x)));
    grouped(covers, |(at, _)| Some(*at))
        .into_iter()
        .filter_map(|(at, list)| {
            let here: Vec<&Placed<'_>> = list.into_iter().map(|(_, x)| x).collect();
            // Every block listed holds at least the placement that put it in the list.
            let day = here.first()?.day;
            let mut places = grouped(here.iter().copied(), |x| x.place.clone());
            for x in here.iter().filter(|x| x.elective) {
                for loc in x.set_places() {
                    match places.iter_mut().find(|(k, _)| k == loc) {
                        Some((_, list)) => list.push(x),
                        None => places.push((loc.to_owned(), vec![x])),
                    }
                }
            }
            Some(Slot {
                at,
                day,
                here,
                places,
            })
        })
        .collect()
}

/// A rule broken: the placement, the rule, the reason, the block it is broken in for the rules
/// a block shares with other cells, and the placement's one sentence for a rule broken in
/// several of its blocks.
#[derive(Clone)]
pub struct Mark<'c> {
    /// The placement.
    pub p: &'c Placed<'c>,
    /// The rule.
    pub rule: Rule,
    /// Why, in the camp's words.
    pub reason: String,
    /// The block it is broken in, for a rule a block shares with other cells.
    pub b: Option<usize>,
    /// The placement's one sentence for a rule broken in several of its blocks.
    pub whole: Option<String>,
}

/// The rules some marks break, each once, in the order met.
pub fn rules_of(marks: &[&Mark<'_>]) -> Vec<Rule> {
    let mut rules = Vec::new();
    for m in marks {
        push_new(&mut rules, m.rule);
    }
    rules
}

/// Reasons as one line, each once.
pub fn said_once<'a>(reasons: impl IntoIterator<Item = &'a String>) -> String {
    let mut said: Vec<&str> = Vec::new();
    for reason in reasons {
        push_new(&mut said, reason);
    }
    said.join(" · ")
}

/// The week as the rules see it.
pub struct Ctx<'c> {
    /// The days.
    pub days: &'c [ShownDay],
    /// The placements.
    pub placed: &'c [Placed<'c>],
    /// The time blocks with something in them.
    pub slots: Vec<Slot<'c>>,
    /// The camp's model.
    pub m: &'c CheckModel<'c>,
    /// The camp's words.
    pub t: &'c Terms,
}

impl<'c> Ctx<'c> {
    /// The week's context.
    pub fn new(
        days: &'c [ShownDay],
        placed: &'c [Placed<'c>],
        m: &'c CheckModel<'c>,
        t: &'c Terms,
    ) -> Self {
        Self {
            days,
            placed,
            slots: slots(placed),
            m,
            t,
        }
    }

    /// The activity placements.
    pub fn activities(&self) -> impl Iterator<Item = &'c Placed<'c>> + use<'c> {
        self.placed.iter().filter(|x| x.is_activity())
    }

    /// A mark on a placement, with a reason that names nothing.
    pub fn mark(&self, p: &'c Placed<'c>, rule: Rule, b: Option<usize>) -> Mark<'c> {
        self.mark_with(p, rule, &Named::default(), b)
    }

    /// A mark on a placement, its reason naming `n`.
    pub fn mark_with(
        &self,
        p: &'c Placed<'c>,
        rule: Rule,
        n: &Named,
        b: Option<usize>,
    ) -> Mark<'c> {
        Mark {
            p,
            rule,
            reason: reason_for(rule, n, self.t),
            b,
            whole: None,
        }
    }

    /// Other programs' count in a block.
    pub fn others(&self, of: Others, id: &str, s: &Slot<'_>) -> f64 {
        self.m.others(of, id, s.at.0, s.block_id())
    }

    /// GEN-2.2: how many groups are at a place: each placement, but an elective once however
    /// many bunks of a division take it together.
    pub fn groups_there(list: &[&Placed<'_>], loc: &str) -> f64 {
        let mut sessions: Vec<String> = Vec::new();
        let mut placed = 0.0;
        for x in list {
            if !x.elective {
                placed += 1.0;
                continue;
            }
            for s in &x.sets {
                if let (true, Some(session)) = (s.location == loc, &s.session) {
                    push_new(
                        &mut sessions,
                        format!("{}|{}|{session}", x.p.id, s.activity),
                    );
                }
            }
        }
        #[allow(clippy::cast_precision_loss)]
        let n = sessions.len() as f64;
        placed + n
    }

    /// How many groups do an activity in a block, other programs' too.
    pub fn room_activity(&self, id: &str, s: &Slot<'_>) -> f64 {
        #[allow(clippy::cast_precision_loss)]
        let n = s.here.iter().filter(|x| x.is_activity_id(id)).count() as f64;
        n + self.others(Others::Doing, id, s)
    }

    /// How many groups are at a place in a block, other programs' too.
    pub fn room_place(&self, loc: &str, s: &Slot<'_>) -> f64 {
        Self::groups_there(s.at_place(loc), loc) + self.others(Others::AtPlace, loc, s)
    }
}
