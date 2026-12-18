//! Steps 4, 5 and 6 of the protocol (`docs/engine/protocol.md`; `weekPlace.js`): place by
//! priority. A round for high-priority activities, then one for low (GEN-4.1). Each round puts
//! multi-block activities first, up to each group's weekly minimum, spread across days (GEN-4.2,
//! 4.3); in the high round, scarce activities next, a matching per period (GEN-4.4); then every
//! cell still empty, fewest choices first, each taking the activity that best keeps the
//! early-week goal, then the one the group has had least (GEN-4.5, 6.1, 6.2), areas of camp the
//! last tie-break before the tie key (GEN-4.6).
//!
//! Every number here follows JavaScript's arithmetic (`js::max`, `js::min`, `x || 0`), every sort
//! is stable with JavaScript's `||` comparator (`js::compare_by`), and every rule check is made in
//! the same order, so the count of rule checks (GEN-8.8) matches too.

use std::collections::HashSet;

use serde_json::Value;

use crate::js::{self, JsMap, Ledger, compare_by, or_zero, text};
use crate::progress::Now;
use crate::random::stream_for;
use crate::setup::Activity;
use crate::week_options::{can_place, early_score, tie_of, walks_added};
use crate::week_rules::lex_less;
use crate::week_state::{Slot, WeekState, block_text};

/// An activity as built, with its index in [`WeekState::acts`] (what a slot's `eligible` holds).
type Act<'a> = (usize, &'a Activity);

/// `getMin`: the weekly minimum of the activity with this id as built.
fn min_of(st: &WeekState, act: &Activity) -> f64 {
    st.act_by_id(&text(Some(&act.id)))
        .and_then(|i| st.acts.get(i))
        .map_or(f64::NAN, |a| a.min)
}

/// `getCount`: the group's sessions of the activity this week.
fn count_of(st: &WeekState, g: &Value, act: &Activity) -> f64 {
    f64::from(st.count(&text(Some(g)), &text(Some(&act.id))))
}

/// The cell's tie-break draw for the activity; NaN when it has none, as `undefined` subtracts.
///
/// A key is always there: step 3 (`draw_tie_keys`) draws one for every free cell and every
/// activity, and every cell placed here is a free cell with an activity set up for it. A key
/// missing would make the sorts below compare NaN, which passes to the next term instead of
/// ordering (`compare_by`), so a later change that drops one is caught here in every debug build
/// and test run.
fn tie(st: &WeekState, s: &Slot, act: &Activity) -> f64 {
    let key = tie_of(st, s, act);
    debug_assert!(key.is_some(), "no tie key for {}", WeekState::key_of(s));
    key.unwrap_or(f64::NAN)
}

/// The cells to fill for a group, in order.
fn slots_of(st: &WeekState, g: &Value) -> Vec<Slot> {
    st.open_slots_by_group
        .get(g)
        .map(|list| {
            list.iter()
                .filter_map(|i| st.open_slots.get(*i).cloned())
                .collect()
        })
        .unwrap_or_default()
}

/// GEN-4.2, 4.3, 4.6: multi-block activities first in their round, longest first. Round-robin
/// over groups, one session per group per sweep, up to the weekly minimum; the cell is the free
/// fit that best keeps the early goal, then whose day holds fewest of this activity so far, then
/// the fewest walks between areas of camp, then the stable key.
fn place_spans_first(
    st: &mut WeekState,
    acts: &[Activity],
    fill: &HashSet<String>,
    priority: &str,
) {
    let mut span_acts: Vec<Act> = acts
        .iter()
        .enumerate()
        .filter(|(_, a)| a.priority == priority && a.span > 1.0)
        .collect();
    span_acts.sort_by(|(_, a), (_, b)| compare_by(&[b.span - a.span]));
    let mut day_load: Ledger<u32> = Ledger::new();
    for (ai, act) in span_acts {
        let id = text(Some(&act.id));
        let min = min_of(st, act);
        let mut session = 0.0;
        while session < min {
            for group in st.model.group_ids.clone() {
                if count_of(st, &group, act) >= min {
                    continue;
                }
                let mut best: Option<(Slot, [f64; 4])> = None;
                for s in slots_of(st, &group) {
                    let k = WeekState::key_of(&s);
                    if fill.contains(&k)
                        && !st.assigned.has(&k)
                        && s.eligible.contains(&ai)
                        && can_place(st, act, &s.group, s.day, &s.block)
                    {
                        let load = day_load.get(&format!("{id}|{}", s.day)).copied();
                        let rank = [
                            f64::from(early_score(st, act, &s.g, s.day)),
                            f64::from(load.unwrap_or(0)),
                            f64::from(walks_added(st, act, &s.g, s.day, &s.block)),
                            tie(st, &s, act),
                        ];
                        if best.as_ref().is_none_or(|(_, r)| lex_less(&rank, r)) {
                            best = Some((s, rank));
                        }
                    }
                }
                if let Some((s, _)) = best {
                    st.place(act, &s.g, s.day, &s.block);
                    let lk = format!("{id}|{}", s.day);
                    let n = day_load.get(&lk).copied().unwrap_or(0);
                    day_load.set(lk, n + 1);
                }
            }
            session += 1.0;
        }
    }
}

/// GEN-4.4: an activity capped to a few groups at once, with a minimum, that more groups are set
/// up for than it holds at once.
fn is_scarce(st: &WeekState, act: &Activity) -> bool {
    #[allow(clippy::cast_precision_loss)]
    let set_up = st.model.eligibility.get(&act.id).map_or(0, Vec::len) as f64;
    act.span == 1.0
        && act
            .at_once
            .is_some_and(|n| min_of(st, act) > 0.0 && n < set_up)
}

/// Each group with cells to fill: its free cells less the cells its weekly minimums still need.
fn spare_cells(st: &WeekState) -> Vec<f64> {
    let mut spare = Vec::new();
    for group in &st.model.group_ids {
        let Some(list) = st.open_slots_by_group.get(group) else {
            continue;
        };
        #[allow(clippy::cast_precision_loss)]
        let free = list
            .iter()
            .filter_map(|i| st.open_slots.get(*i))
            .filter(|s| !st.assigned.has(&WeekState::key_of(s)))
            .count() as f64;
        let mut need = 0.0;
        for a in &st.acts {
            if st.eligible(a, group) {
                need += js::max(0.0, min_of(st, a) - count_of(st, group, a)) * a.span;
            }
        }
        spare.push(free - need);
    }
    spare
}

/// What a group still owes of a scarce activity: to its minimum, no further than its maximum.
fn owed(st: &WeekState, act: &Activity, g: &Value) -> f64 {
    let had = count_of(st, g, act);
    let n = min_of(st, act) - had;
    act.max.map_or(n, |max| js::min(n, max - had))
}

/// One period's matching of its free groups to the scarce activities they still owe
/// (`placeScarceSessions`' holders and assign).
struct Matching<'a> {
    scarce: &'a [Act<'a>],
    /// Each free group's candidates, as indexes into `scarce`, best first.
    candidates: JsMap<Vec<usize>>,
    /// Each free group's cell.
    slot_of: JsMap<Slot>,
    /// Activity id to the groups holding it this period, in the order they were set.
    holders: JsMap<Vec<Value>>,
    /// While set, only these activities (the critical ones) may be matched.
    critical: Option<Vec<Value>>,
}

impl Matching<'_> {
    /// How many more groups the activity takes at the cell's time.
    fn room_of(st: &WeekState, a: &Activity, s: &Slot) -> f64 {
        let k = format!("{}|{}|{}", text(Some(&a.id)), s.day, s.block);
        #[allow(clippy::cast_precision_loss)]
        let users = st.activity_users.get(&k).map_or(0, Vec::len) as f64;
        a.at_once.unwrap_or(f64::NAN)
            - users
            - or_zero(st.model.other_activity.get(&Value::from(k)).copied())
    }

    /// A shared location's capacity is a limit across activities.
    fn location_has_room(&self, st: &WeekState, a: &Activity, s: &Slot) -> bool {
        let loc = &a.location_id;
        let Some(fit) = (!loc.is_null()).then(|| st.model.fit.get(loc)).flatten() else {
            return true;
        };
        let k = format!("{}|{}|{}", text(Some(loc)), s.day, s.block);
        #[allow(clippy::cast_precision_loss)]
        let mut n = st.place_usage.get(&k).map_or(0, Vec::len) as f64
            + or_zero(st.model.other_place.get(&Value::from(k)).copied());
        for (act_id, gs) in self.holders.iter() {
            let here = st
                .act_by_id(&text(Some(act_id)))
                .and_then(|i| st.acts.get(i))
                .is_some_and(|x| x.location_id == *loc);
            if here {
                #[allow(clippy::cast_precision_loss)]
                {
                    n += gs.len() as f64;
                }
            }
        }
        n < *fit
    }

    /// Finds the group an activity, moving groups already matched along if need be (an
    /// augmenting path); each activity is tried once per search.
    fn assign(&mut self, st: &WeekState, g: &Value, seen: &mut Vec<Value>) -> bool {
        let candidates = self.candidates.get(g).cloned().unwrap_or_default();
        for ci in candidates {
            let Some((_, a)) = self.scarce.get(ci).copied() else {
                continue;
            };
            if self.critical.as_ref().is_some_and(|c| !c.contains(&a.id)) || seen.contains(&a.id) {
                continue;
            }
            seen.push(a.id.clone());
            let held = self.holders.get(&a.id).cloned().unwrap_or_default();
            let Some(s) = self.slot_of.get(g).cloned() else {
                continue;
            };
            #[allow(clippy::cast_precision_loss)]
            let has_room = (held.len() as f64) < Self::room_of(st, a, &s);
            if has_room && self.location_has_room(st, a, &s) {
                let mut now = held;
                now.push(g.clone());
                self.holders.set(a.id.clone(), now);
                return true;
            }
            for h in &held {
                if self.assign(st, h, seen) {
                    let mut now: Vec<Value> = self
                        .holders
                        .get(&a.id)
                        .map(|list| list.iter().filter(|x| *x != h).cloned().collect())
                        .unwrap_or_default();
                    now.push(g.clone());
                    self.holders.set(a.id.clone(), now);
                    return true;
                }
            }
        }
        false
    }
}

/// GEN-4.4, the desktop's T380 matching: in a tight week, activities capped to a few groups at
/// once compete for the same cells (a Latin-square problem no per-cell rule solves). Each period
/// in turn gets a bipartite matching of its free groups to the scarce activities they still owe.
fn place_scarce_sessions(st: &mut WeekState, acts: &[Activity], fill: &HashSet<String>) {
    let group_ids = st.model.group_ids.clone();
    let scarce: Vec<Act> = acts
        .iter()
        .enumerate()
        .filter(|(_, a)| is_scarce(st, a))
        .collect();
    if scarce.is_empty() {
        return;
    }
    let spare = spare_cells(st);
    // `Math.min(...spare) > 0`: NaN when any is.
    if spare.is_empty() || spare.iter().copied().fold(f64::INFINITY, js::min) > 0.0 {
        return;
    }
    place_spans_first(st, acts, fill, "low");
    let mut draw = stream_for(&format!("{}|match", st.model.seed));
    // One map for activity and group ids, as JavaScript keeps it: an id both share is drawn twice
    // and keeps the later draw.
    let mut ties: JsMap<f64> = JsMap::new();
    for id in scarce.iter().map(|(_, a)| &a.id).chain(&group_ids) {
        ties.set(id.clone(), draw.next_draw());
    }
    let tie_of_id = |id: &Value| ties.get(id).copied().unwrap_or(f64::NAN);
    let mut periods: Vec<Vec<Slot>> = Vec::new();
    for (d, day) in st.days().iter().enumerate() {
        for block in &day.blocks {
            if let Some(cells) = st
                .open_slots_by_period
                .get(&format!("{d}|{}", block_text(block)))
            {
                periods.push(
                    cells
                        .iter()
                        .filter_map(|i| st.open_slots.get(*i).cloned())
                        .collect(),
                );
            }
        }
    }
    for p in 0..periods.len() {
        #[allow(clippy::cast_precision_loss)]
        let periods_left = (periods.len() - p) as f64;
        let urgency: Vec<f64> = scarce
            .iter()
            .map(|(_, a)| {
                let mut total = 0.0;
                for g in &group_ids {
                    if st.eligible(a, g) {
                        total += js::max(0.0, owed(st, a, g));
                    }
                }
                total / (a.at_once.unwrap_or(f64::NAN) * periods_left)
            })
            .collect();
        let mut cells_left: JsMap<f64> = JsMap::new();
        for s in periods.iter().skip(p).flatten() {
            if !st.assigned.has(&WeekState::key_of(s)) {
                let n = cells_left.get(&s.group).copied().unwrap_or(0.0);
                cells_left.set(s.group.clone(), n + 1.0);
            }
        }
        let mut slack: JsMap<f64> = JsMap::new();
        for g in &group_ids {
            let mut need = 0.0;
            for (_, a) in &scarce {
                if st.eligible(a, g) {
                    need += js::max(0.0, owed(st, a, g));
                }
            }
            slack.set(g.clone(), or_zero(cells_left.get(g).copied()) - need);
        }
        let slack_of = |g: &Value| slack.get(g).copied().unwrap_or(f64::NAN);
        let mut free: Vec<Slot> = periods
            .get(p)
            .map(|cells| {
                cells
                    .iter()
                    .filter(|s| {
                        let k = WeekState::key_of(s);
                        !st.assigned.has(&k) && fill.contains(&k)
                    })
                    .cloned()
                    .collect()
            })
            .unwrap_or_default();
        free.sort_by(|x, y| {
            compare_by(&[
                slack_of(&x.group) - slack_of(&y.group),
                tie_of_id(&x.group) - tie_of_id(&y.group),
            ])
        });
        let urgency_of = |i: usize| urgency.get(i).copied().unwrap_or(f64::NAN);
        let mut candidates: JsMap<Vec<usize>> = JsMap::new();
        for s in &free {
            let mut list: Vec<usize> = Vec::new();
            for (i, (ai, a)) in scarce.iter().enumerate() {
                if s.eligible.contains(ai)
                    && owed(st, a, &s.group) > 0.0
                    && can_place(st, a, &s.group, s.day, &s.block)
                {
                    list.push(i);
                }
            }
            let early = |i: usize| {
                scarce.get(i).map_or(f64::NAN, |(_, a)| {
                    f64::from(early_score(st, a, &s.g, s.day))
                })
            };
            let tie_at = |i: usize| scarce.get(i).map_or(f64::NAN, |(_, a)| tie_of_id(&a.id));
            list.sort_by(|&x, &y| {
                compare_by(&[
                    early(x) - early(y),
                    urgency_of(y) - urgency_of(x),
                    tie_at(x) - tie_at(y),
                ])
            });
            candidates.set(s.group.clone(), list);
        }
        let mut slot_of: JsMap<Slot> = JsMap::new();
        for s in &free {
            slot_of.set(s.group.clone(), s.clone());
        }
        let mut m = Matching {
            scarce: &scarce,
            candidates,
            slot_of,
            holders: JsMap::new(),
            critical: None,
        };
        let critical: Vec<Value> = scarce
            .iter()
            .enumerate()
            .filter(|(i, _)| urgency_of(*i) >= 1.0 - 1e-9)
            .map(|(_, (_, a))| a.id.clone())
            .collect();
        let mut matched: Vec<Value> = Vec::new();
        if !critical.is_empty() {
            m.critical = Some(critical);
            for s in &free {
                if m.assign(st, &s.group, &mut Vec::new()) {
                    matched.push(s.group.clone());
                }
            }
        }
        m.critical = None;
        for s in &free {
            if !matched.contains(&s.group) {
                m.assign(st, &s.group, &mut Vec::new());
            }
        }
        let mut pick: JsMap<usize> = JsMap::new();
        for (act_id, gs) in m.holders.iter() {
            if let Some(i) = st.act_by_id(&text(Some(act_id))) {
                for g in gs {
                    pick.set(g.clone(), i);
                }
            }
        }
        for s in &free {
            let options = pick
                .get(&s.group)
                .copied()
                .into_iter()
                .chain(
                    m.candidates
                        .get(&s.group)
                        .into_iter()
                        .flatten()
                        .filter_map(|ci| scarce.get(*ci).map(|(ai, _)| *ai)),
                )
                .collect::<Vec<usize>>();
            let mut chosen = None;
            for ai in options {
                if let Some(a) = acts.get(ai)
                    && can_place(st, a, &s.group, s.day, &s.block)
                {
                    chosen = Some(a);
                    break;
                }
            }
            if let Some(a) = chosen {
                st.place(a, &s.g, s.day, &s.block);
            }
        }
    }
}

/// The activities of this priority that fit the cell cleanly, as indexes into the acts.
fn candidates_for(st: &mut WeekState, acts: &[Activity], s: &Slot, priority: &str) -> Vec<usize> {
    let mut out = Vec::new();
    for ai in &s.eligible {
        if let Some(a) = acts.get(*ai)
            && a.priority == priority
            && can_place(st, a, &s.group, s.day, &s.block)
        {
            out.push(*ai);
        }
    }
    out
}

/// One round (GEN-4.1): multi-block activities first (GEN-4.2), in the high round the scarce
/// matching (GEN-4.4), then greedy: the cells with the fewest choices first; in each, the activity
/// that best keeps the early goal, then the one the group has had least, then the fewest walks
/// between areas of camp, then the stable key (GEN-4.5, 4.6, 6.1, 6.2).
pub fn run_round(st: &mut WeekState, slots: &[Slot], priority: &str) {
    let acts = st.acts.clone();
    let fill: HashSet<String> = slots.iter().map(WeekState::key_of).collect();
    place_spans_first(st, &acts, &fill, priority);
    st.pause();
    if priority == "high" {
        place_scarce_sessions(st, &acts, &fill);
        st.pause();
    }
    let mut round: Vec<(usize, &Slot)> = Vec::new();
    for s in slots {
        let n = candidates_for(st, &acts, s, priority).len();
        if n > 0 {
            round.push((n, s));
        }
    }
    round.sort_by_key(|(n, _)| *n);
    for (_, slot) in round {
        if st.assigned.has(&WeekState::key_of(slot)) {
            continue;
        }
        st.tell(|_| Now::at_cell("options", 3, slot, Value::Null, Value::Null));
        st.pause();
        let mut candidates = candidates_for(st, &acts, slot, priority);
        let st_now: &WeekState = st;
        let terms = |ai: usize| -> [f64; 4] {
            acts.get(ai).map_or([f64::NAN; 4], |a| {
                [
                    f64::from(early_score(st_now, a, &slot.g, slot.day)),
                    count_of(st_now, &slot.group, a),
                    f64::from(walks_added(st_now, a, &slot.g, slot.day, &slot.block)),
                    tie(st_now, slot, a),
                ]
            })
        };
        candidates.sort_by(|&x, &y| {
            let (a, b) = (terms(x), terms(y));
            compare_by(&[a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]])
        });
        if let Some(a) = candidates.first().and_then(|ai| acts.get(*ai)) {
            st.place(a, &slot.g, slot.day, &slot.block);
            st.tell(|_| Now::at_cell("place", 4, slot, a.id.clone(), Value::Null));
            st.pause();
        }
    }
}

/// Steps 4 to 6 (GEN-4.1): the high round over every cell to fill, then the low round over the
/// cells it left empty.
pub fn place_by_priority(st: &mut WeekState) {
    let high = st.open_slots.clone();
    run_round(st, &high, "high");
    // The low round has the second half of the rounds' part of the bar.
    st.part(1, 2);
    let low: Vec<Slot> = st
        .open_slots
        .iter()
        .filter(|s| !st.assigned.has(&WeekState::key_of(s)))
        .cloned()
        .collect();
    run_round(st, &low, "low");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use crate::week_fixed::read_grid;
    use crate::week_options::{draw_tie_keys, read_early_goals};
    use serde_json::json;

    /// GEN-4.2, 4.3: a multi-block activity goes in first, up to its minimum, on different days
    /// (the day holding fewest of it so far); GEN-6.1: the rest fills with what still fits.
    #[test]
    fn gen_4_2_spans_first_spread_across_days() {
        let day = |date: &str| {
            json!({ "dateValue": date,
                "blocks": [
                    { "id": "b0", "startTime": "09:00", "endTime": "10:00" },
                    { "id": "b1", "startTime": "10:00", "endTime": "11:00" }
                ],
                "groups": [{ "id": "g1" }], "items": [], "rows": [","] })
        };
        let camp = json!({
            "programId": "p", "weekId": "w",
            "groups": [{ "id": "g1", "name": "Bunk 1", "division": "jr" }],
            "activities": [
                { "id": "hike", "name": "Hike", "length": 2, "timesPerWeekMin": 2, "timesPerWeekMax": 2 },
                { "id": "swim", "name": "Swim" }
            ],
            "days": [day("2026-07-06"), day("2026-07-07"), day("2026-07-08")]
        });
        let mut st = WeekState::new(&read_setup(&camp).unwrap());
        read_grid(&mut st);
        draw_tie_keys(&mut st);
        read_early_goals(&mut st);
        place_by_priority(&mut st);
        assert_eq!(st.count("g1", "hike"), 2);
        let hike_days: Vec<usize> = (0..3).filter(|d| st.on_day("g1", *d, "hike")).collect();
        assert_eq!(hike_days.len(), 2);
        // The third day: Swim once (once a day, GEN-3.3), its other cell left for later steps.
        assert_eq!(st.empty_cells, 1);
    }

    /// JavaScript's `||` comparator: 0 and NaN pass to the next term.
    #[test]
    fn compare_by_reads_like_javascript() {
        use std::cmp::Ordering;
        assert_eq!(compare_by(&[0.0, f64::NAN, -2.0]), Ordering::Less);
        assert_eq!(compare_by(&[f64::NAN]), Ordering::Equal);
        assert!(js::max(0.0, f64::NAN).is_nan());
    }
}
