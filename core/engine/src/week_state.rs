//! One week build's ledgers (`weekState.js`): what is in each cell, how often each group has had
//! each activity, who is at each place and activity in each block, and the two moves every step
//! makes, [`WeekState::place`] and its exact inverse [`WeekState::unplace`]. Every step reads and
//! writes this one value; none keeps ledgers of its own.
//!
//! Each ledger keeps the order its keys went in, as a JavaScript `Map` does (a key taken out and
//! put back goes last), since later steps walk them in that order.

use std::collections::{BTreeMap, HashMap};

use serde_json::Value;

use crate::js::text;
use crate::read::Model;
use crate::sameness::acts_as_built;
use crate::setup::{Activity, Block, Day};

/// A map in insertion order, with a key taken out and put back going last (a JavaScript `Map`),
/// quick to look up however large.
#[derive(Debug, Clone)]
pub struct Ledger<V> {
    next: u64,
    order: BTreeMap<u64, (String, V)>,
    at: HashMap<String, u64>,
}

impl<V> Default for Ledger<V> {
    fn default() -> Self {
        Self {
            next: 0,
            order: BTreeMap::new(),
            at: HashMap::new(),
        }
    }
}

impl<V> Ledger<V> {
    /// The key's value.
    pub fn get(&self, key: &str) -> Option<&V> {
        self.at
            .get(key)
            .and_then(|i| self.order.get(i))
            .map(|(_, v)| v)
    }

    /// The key's value, to change.
    pub fn get_mut(&mut self, key: &str) -> Option<&mut V> {
        let i = *self.at.get(key)?;
        self.order.get_mut(&i).map(|(_, v)| v)
    }

    /// Sets the key's value, keeping its place if it has one.
    pub fn set(&mut self, key: &str, value: V) {
        if let Some(v) = self.get_mut(key) {
            *v = value;
            return;
        }
        self.at.insert(key.to_owned(), self.next);
        self.order.insert(self.next, (key.to_owned(), value));
        self.next += 1;
    }

    /// Takes the key out.
    pub fn delete(&mut self, key: &str) {
        if let Some(i) = self.at.remove(key) {
            self.order.remove(&i);
        }
    }

    /// Whether it has the key.
    pub fn has(&self, key: &str) -> bool {
        self.at.contains_key(key)
    }

    /// The entries in order.
    pub fn iter(&self) -> impl Iterator<Item = (&str, &V)> {
        self.order.values().map(|(k, v)| (k.as_str(), v))
    }

    /// How many keys.
    pub fn len(&self) -> usize {
        self.at.len()
    }

    /// Whether it has no keys.
    pub fn is_empty(&self) -> bool {
        self.at.is_empty()
    }
}

/// Someone at a place in a block.
#[derive(Debug, Clone, PartialEq)]
pub struct Occupant {
    /// The group.
    pub group_id: String,
    /// Its division, or null.
    pub division: Value,
    /// The activity it is doing there (none for an elective set's session).
    pub act_id: Option<String>,
    /// Whether that activity is same division only.
    pub same_division: bool,
}

/// A group doing an activity in a block.
#[derive(Debug, Clone, PartialEq)]
pub struct User {
    /// The group.
    pub group_id: String,
    /// Its division, or null.
    pub division: Value,
}

/// Block id to the ids of the day's blocks whose clock times overlap it (GEN-3.9: touching ones
/// don't).
pub fn overlapping_peers(blocks: &[Block]) -> Vec<(String, Vec<String>)> {
    let timed: Vec<(&Block, f64, f64)> = blocks
        .iter()
        .filter_map(|b| match (b.start, b.end) {
            (Some(s), Some(e)) if e > s => Some((b, s, e)),
            _ => None,
        })
        .collect();
    let mut peers: Vec<(String, Vec<String>)> = Vec::new();
    for (x, xs, xe) in &timed {
        for (y, ys, ye) in &timed {
            if x.id != y.id && xs < ye && ys < xe {
                let (xk, yk) = (text(Some(&x.key())), text(Some(&y.key())));
                match peers.iter_mut().find(|(k, _)| *k == xk) {
                    Some(p) => p.1.push(yk),
                    None => peers.push((xk, vec![yk])),
                }
            }
        }
    }
    peers
}

/// A cell's key: `group|day index|block`.
pub fn cell_key(g: &str, d: usize, b: &str) -> String {
    format!("{g}|{d}|{b}")
}

/// The ledgers of one build.
#[derive(Debug, Clone)]
pub struct WeekState {
    /// The week's days, as read (step 1).
    pub days: Vec<Day>,
    /// GEN-9.10: the activities in settings order, as built.
    pub acts: Vec<Activity>,
    /// Each group's division, by id.
    divisions: HashMap<String, Value>,
    /// Whether the minimum repair may leave a cell for never-blank (GEN-8.4).
    pub lenient_repair: bool,
    /// Whether any repair chain did.
    pub left_for_never_blank: bool,
    /// GEN-8.8: how many times a placement was checked against the rules: the build's work.
    pub rule_checks: u64,
    /// The run's work still allowed when this build began.
    pub run_work_left: Option<u64>,
    /// Cells the step 8 search looked at.
    pub looks_used: u64,
    /// Cell to activity id (kept and generated).
    pub assigned: Ledger<String>,
    /// Cells that carry on a multi-block placement.
    pub span_tails: Ledger<()>,
    /// Group and activity (`g|a`) to sessions this week.
    pub usage_count: Ledger<u32>,
    /// Group, day and activity (`g|d|a`) to sessions that day.
    pub daily_usage: Ledger<u32>,
    /// Place, day and block (`loc|d|b`) to who is there.
    pub place_usage: Ledger<Vec<Occupant>>,
    /// Activity, day and block (`a|d|b`) to the groups doing it.
    pub activity_users: Ledger<Vec<User>>,
    /// Place, day and block to the divisions holding an elective offered there (GEN-9.11).
    pub elective_divisions: Ledger<Vec<Value>>,
    /// An elective set's sessions already counted at a place (GEN-2.2).
    sessions: Ledger<()>,
    /// The cells the build fills, once the grid is read (step 2).
    pub open_slots: Option<Ledger<()>>,
    /// Open cells nothing is in yet.
    pub empty_cells: i64,
}

impl WeekState {
    /// A build's ledgers, empty, over the model step 1 read.
    pub fn new(model: &Model) -> Self {
        let divisions = model
            .groups
            .iter()
            .map(|(id, g)| (text(Some(id)), g.division.clone()))
            .collect();
        Self {
            days: model.days.clone(),
            acts: acts_as_built(model),
            divisions,
            lenient_repair: true,
            left_for_never_blank: false,
            rule_checks: 0,
            run_work_left: None,
            looks_used: 0,
            assigned: Ledger::default(),
            span_tails: Ledger::default(),
            usage_count: Ledger::default(),
            daily_usage: Ledger::default(),
            place_usage: Ledger::default(),
            activity_users: Ledger::default(),
            elective_divisions: Ledger::default(),
            sessions: Ledger::default(),
            open_slots: None,
            empty_cells: 0,
        }
    }

    fn division_of(&self, g: &str) -> Value {
        self.divisions.get(g).cloned().unwrap_or(Value::Null)
    }

    /// Adds to a count, taking the key out at 0.
    fn bump(map: &mut Ledger<u32>, key: &str, by: i64) {
        let n = map.get(key).map_or(0, |n| i64::from(*n)) + by;
        match u32::try_from(n) {
            Ok(n) if n > 0 => map.set(key, n),
            _ => map.delete(key),
        }
    }

    /// Sessions of an activity a group has this week.
    pub fn count(&self, g: &str, act_id: &str) -> u32 {
        self.usage_count
            .get(&format!("{g}|{act_id}"))
            .copied()
            .unwrap_or(0)
    }

    /// Whether a group has the activity that day.
    pub fn on_day(&self, g: &str, d: usize, act_id: &str) -> bool {
        self.daily_usage
            .get(&format!("{g}|{d}|{act_id}"))
            .is_some_and(|n| *n > 0)
    }

    /// A group at a place in a block, doing an activity or not.
    pub fn occupy(&mut self, loc: &Value, g: &str, d: usize, b: &str, act: Option<&Activity>) {
        if loc.is_null() {
            return;
        }
        let k = format!("{}|{d}|{b}", text(Some(loc)));
        let o = Occupant {
            group_id: g.to_owned(),
            division: self.division_of(g),
            act_id: act.map(|a| text(Some(&a.id))),
            same_division: act.is_some_and(|a| a.same_division),
        };
        match self.place_usage.get_mut(&k) {
            Some(list) => list.push(o),
            None => self.place_usage.set(&k, vec![o]),
        }
    }

    /// GEN-2.2, GEN-9.11: an elective set's group at one of its offerings' places: the groups
    /// sharing a session are one occupant, but each one's division is there.
    pub fn occupy_elective(
        &mut self,
        set_id: &str,
        place: &crate::check_inputs::ElectivePlace,
        g: &str,
        d: usize,
        b: &str,
    ) {
        let k = format!("{}|{d}|{b}", text(Some(&place.location_id)));
        let division = self.division_of(g);
        match self.elective_divisions.get_mut(&k) {
            Some(list) => crate::js::push_once(list, division),
            None => self.elective_divisions.set(&k, vec![division]),
        }
        let session = place.session_of(&Value::from(g));
        let held = format!(
            "{set_id}|{}|{}|{d}|{b}",
            text(Some(&place.activity_id)),
            text(Some(&session))
        );
        if !session.is_null() && !self.sessions.has(&held) {
            self.sessions.set(&held, ());
            let loc = place.location_id.clone();
            self.occupy(&loc, g, d, b, None);
        }
    }

    fn join_activity(&mut self, act: &Activity, g: &str, d: usize, b: &str) {
        let k = format!("{}|{d}|{b}", text(Some(&act.id)));
        let u = User {
            group_id: g.to_owned(),
            division: self.division_of(g),
        };
        match self.activity_users.get_mut(&k) {
            Some(list) => list.push(u),
            None => self.activity_users.set(&k, vec![u]),
        }
    }

    /// The blocks a placement at block `b` covers: its head and whatever of its tail fits.
    pub fn own_blocks(&self, act: &Activity, d: usize, b: &str) -> Vec<String> {
        let mut own = vec![b.to_owned()];
        let Some(day) = self.days.get(d) else {
            return own;
        };
        let idx = day.blocks.iter().position(|x| text(Some(&x.key())) == b);
        if let Some(idx) = idx {
            #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
            for i in 1..(act.span as usize) {
                if let Some(next) = day.blocks.get(idx + i) {
                    own.push(text(Some(&next.key())));
                }
            }
        }
        own
    }

    fn is_open_slot(&self, k: &str) -> bool {
        self.open_slots.as_ref().is_some_and(|s| s.has(k))
    }

    /// Places an activity for a group at a cell, its tail included.
    pub fn place(&mut self, act: &Activity, g: &str, d: usize, b: &str) {
        let id = text(Some(&act.id));
        self.assigned.set(&cell_key(g, d, b), id.clone());
        Self::bump(&mut self.usage_count, &format!("{g}|{id}"), 1);
        Self::bump(&mut self.daily_usage, &format!("{g}|{d}|{id}"), 1);
        for (i, block) in self.own_blocks(act, d, b).into_iter().enumerate() {
            let k = cell_key(g, d, &block);
            if self.is_open_slot(&k) {
                self.empty_cells -= 1;
            }
            if i > 0 {
                self.assigned.set(&k, id.clone());
                self.span_tails.set(&k, ());
            }
            self.occupy(&act.location_id, g, d, &block, Some(act));
            self.join_activity(act, g, d, &block);
        }
    }

    /// The exact inverse of [`WeekState::place`], span tails included.
    pub fn unplace(&mut self, act: &Activity, g: &str, d: usize, b: &str) {
        let id = text(Some(&act.id));
        Self::bump(&mut self.usage_count, &format!("{g}|{id}"), -1);
        Self::bump(&mut self.daily_usage, &format!("{g}|{d}|{id}"), -1);
        for block in self.own_blocks(act, d, b) {
            let k = cell_key(g, d, &block);
            if self.is_open_slot(&k) {
                self.empty_cells += 1;
            }
            self.assigned.delete(&k);
            self.span_tails.delete(&k);
            if !act.location_id.is_null() {
                let pk = format!("{}|{d}|{block}", text(Some(&act.location_id)));
                if let Some(list) = self.place_usage.get_mut(&pk)
                    && let Some(i) = list
                        .iter()
                        .position(|o| o.group_id == g && o.act_id.as_deref() == Some(&id))
                {
                    list.remove(i);
                }
            }
            if let Some(list) = self.activity_users.get_mut(&format!("{id}|{d}|{block}"))
                && let Some(i) = list.iter().position(|u| u.group_id == g)
            {
                list.remove(i);
            }
        }
    }

    /// Whether the run's work is spent: the repairs stop then.
    pub fn out_of_run_work(&self) -> bool {
        self.run_work_left
            .is_some_and(|left| self.rule_checks + self.looks_used >= left)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use serde_json::json;

    fn camp() -> Value {
        json!({
            "programId": "p", "weekId": "w",
            "groups": [{ "id": "g1", "name": "Bunk 1", "division": "jr" }],
            "activities": [
                { "id": "hike", "name": "Hike", "length": 2, "location": "trail", "groupsAtOnce": 2 },
                { "id": "swim", "name": "Swim", "location": "lake", "groupsAtOnce": 1 }
            ],
            "locations": [{ "id": "lake", "groupsThatFit": 1 }],
            "days": [{ "dateValue": "2026-07-06",
                "blocks": [
                    { "id": "b0", "startTime": "09:00", "endTime": "10:00" },
                    { "id": "b1", "startTime": "09:30", "endTime": "11:00" },
                    { "id": "b2", "startTime": "11:00", "endTime": "12:00" }
                ],
                "groups": [{ "id": "g1" }], "items": [], "rows": [",,"] }]
        })
    }

    /// unplace is place's exact inverse, a multi-block activity's tail included.
    #[test]
    fn unplace_undoes_place() {
        let model = read_setup(&camp()).unwrap();
        let mut st = WeekState::new(&model);
        let hike = st
            .acts
            .iter()
            .find(|a| a.id == json!("hike"))
            .unwrap()
            .clone();
        st.place(&hike, "g1", 0, "b1");
        assert_eq!(st.assigned.get("g1|0|b2").map(String::as_str), Some("hike"));
        assert!(st.span_tails.has("g1|0|b2"));
        assert_eq!(st.count("g1", "hike"), 1);
        assert!(st.on_day("g1", 0, "hike"));
        st.unplace(&hike, "g1", 0, "b1");
        assert!(st.assigned.is_empty() && st.span_tails.is_empty() && st.usage_count.is_empty());
        assert!(!st.on_day("g1", 0, "hike"));
    }

    /// GEN-9.10: an activity alone at its place is built with no place, its groups at once
    /// lowered to the groups that fit.
    #[test]
    fn gen_9_10_a_place_of_its_own_is_folded_into_groups_at_once() {
        let st = WeekState::new(&read_setup(&camp()).unwrap());
        let swim = st.acts.iter().find(|a| a.id == json!("swim")).unwrap();
        assert_eq!(
            (swim.location_id.clone(), swim.at_once),
            (Value::Null, Some(1.0))
        );
    }

    /// GEN-3.9: blocks that overlap in time are peers; blocks that only touch are not.
    #[test]
    fn gen_3_9_overlapping_blocks() {
        let model = read_setup(&camp()).unwrap();
        let peers = overlapping_peers(&model.days[0].blocks);
        assert_eq!(
            peers,
            vec![
                ("b0".to_owned(), vec!["b1".to_owned()]),
                ("b1".to_owned(), vec!["b0".to_owned()])
            ]
        );
    }
}
