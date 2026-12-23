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

use std::collections::HashMap;
use std::rc::Rc;

use serde_json::Value;

use crate::js::{self, JsMap, compare_by};
use crate::progress::Now;
use crate::random::stream_for;
use crate::week_options::{can_place, early_score, tie_of, walks_added};
use crate::week_rules::lex_less;
use crate::week_state::{Act, Cell, Day, Group, IdSet, Slot, Table, WeekState};

/// `getMin`: the weekly minimum of the activity its id names.
fn min_of(st: &WeekState, a: Act) -> f64 {
    st.board.act(st.board.named_act(a)).min
}

/// `getCount`: the group's sessions of the activity this week.
fn count_of(st: &WeekState, g: Group, a: Act) -> f64 {
    f64::from(st.count(g, a))
}

/// The cell's tie-break draw for the activity; NaN when it has none, as `undefined` subtracts.
///
/// A key is always there: step 3 (`draw_tie_keys`) draws one for every free cell and every
/// activity, and every cell placed here is a free cell with an activity set up for it. A key
/// missing would make the sorts below compare NaN, which passes to the next term instead of
/// ordering (`compare_by`), so a later change that drops one is caught here in every debug build
/// and test run.
fn tie(st: &WeekState, s: &Slot, a: Act) -> f64 {
    let key = tie_of(st, s, a);
    debug_assert!(key.is_some(), "no tie key for {s:?}");
    key.unwrap_or(f64::NAN)
}

/// The cells to fill for a group, in order.
fn slots_of(st: &WeekState, g: Group) -> Vec<Slot> {
    slots_at(st, st.open_slots_by_group.get(g))
}

/// The cells to fill at these places in the list.
fn slots_at(st: &WeekState, at: &[usize]) -> Vec<Slot> {
    at.iter()
        .filter_map(|i| st.open_slots.get(*i).copied())
        .collect()
}

/// GEN-4.2, 4.3, 4.6: multi-block activities first in their round, longest first. Round-robin
/// over groups, one session per group per sweep, up to the weekly minimum; the cell is the free
/// fit that best keeps the early goal, then whose day holds fewest of this activity so far, then
/// the fewest walks between areas of camp, then the stable key.
fn place_spans_first(st: &mut WeekState, fill: &IdSet<Cell>, priority: &str) {
    let board = Rc::clone(&st.board);
    let mut span_acts: Vec<Act> = board
        .acts()
        .filter(|&a| board.act(a).priority == priority && board.length(a) > 1)
        .collect();
    span_acts.sort_by(|&a, &b| compare_by(&[board.act(b).span - board.act(a).span]));
    let mut day_load: HashMap<(Act, Day), u32> = HashMap::new();
    for a in span_acts {
        let min = min_of(st, a);
        let named = board.named_act(a);
        let mut session = 0.0;
        while session < min {
            for g in board.grid_groups() {
                if count_of(st, g, a) >= min {
                    continue;
                }
                let mut best: Option<(Slot, [f64; 4])> = None;
                for s in slots_of(st, g) {
                    if fill.has(s.cell)
                        && !st.assigned.has(s.cell)
                        && board.is_for(a, g)
                        && can_place(st, a, g, s.period)
                    {
                        let rank = [
                            f64::from(early_score(st, a, g, s.day)),
                            f64::from(day_load.get(&(named, s.day)).copied().unwrap_or(0)),
                            f64::from(walks_added(st, a, g, s.period)),
                            tie(st, &s, a),
                        ];
                        if best.as_ref().is_none_or(|(_, r)| lex_less(&rank, r)) {
                            best = Some((s, rank));
                        }
                    }
                }
                if let Some((s, _)) = best {
                    st.place(a, g, s.period);
                    *day_load.entry((named, s.day)).or_insert(0) += 1;
                }
            }
            session += 1.0;
        }
    }
}

/// GEN-4.4: an activity capped to a few groups at once, with a minimum, that more groups are set
/// up for than it holds at once.
fn is_scarce(st: &WeekState, a: Act) -> bool {
    let act = st.board.act(a);
    #[allow(clippy::cast_precision_loss)]
    let set_up = st.model.eligibility.get(&act.id).map_or(0, Vec::len) as f64;
    act.span == 1.0
        && act
            .at_once
            .is_some_and(|n| min_of(st, a) > 0.0 && n < set_up)
}

/// Each group with cells to fill: its free cells less the cells its weekly minimums still need.
fn spare_cells(st: &WeekState) -> Vec<f64> {
    let board = &st.board;
    let mut spare = Vec::new();
    for g in board.grid_groups() {
        let slots = slots_of(st, g);
        if slots.is_empty() {
            continue;
        }
        #[allow(clippy::cast_precision_loss)]
        let free = slots.iter().filter(|s| !st.assigned.has(s.cell)).count() as f64;
        let mut need = 0.0;
        for &a in board.eligible(g) {
            need += js::max(0.0, min_of(st, a) - count_of(st, g, a)) * board.act(a).span;
        }
        spare.push(free - need);
    }
    spare
}

/// What a group still owes of a scarce activity: to its minimum, no further than its maximum.
fn owed(st: &WeekState, a: Act, g: Group) -> f64 {
    let had = count_of(st, g, a);
    let n = min_of(st, a) - had;
    st.board.act(a).max.map_or(n, |max| js::min(n, max - had))
}

/// One period's matching of its free groups to the scarce activities they still owe
/// (`placeScarceSessions`' holders and assign). Activities sharing an id are one here: `holders`
/// and `critical` name the last of them ([`crate::week_state::Board::same_id`]).
struct Matching {
    /// Each free group's candidates, best first.
    candidates: Table<Group, Vec<Act>>,
    /// Each free group's cell.
    slot_of: Table<Group, Option<Slot>>,
    /// The groups holding each activity this period, in the order they were set.
    holders: Vec<(Act, Vec<Group>)>,
    /// While set, only these activities (the critical ones) may be matched.
    critical: Option<Vec<Act>>,
}

impl Matching {
    fn held(&self, a: Act) -> &[Group] {
        let there = self.holders.iter().find(|(x, _)| *x == a);
        there.map_or(&[], |(_, groups)| groups.as_slice())
    }

    fn hold(&mut self, a: Act, groups: Vec<Group>) {
        match self.holders.iter_mut().find(|(x, _)| *x == a) {
            Some((_, held)) => *held = groups,
            None => self.holders.push((a, groups)),
        }
    }

    /// How many more groups the activity takes at the cell's time.
    fn room_of(st: &WeekState, a: Act, s: &Slot) -> f64 {
        let then = st.board.act_time(a, s.period);
        #[allow(clippy::cast_precision_loss)]
        let users = st.activity_users.list(then).len() as f64;
        st.board.act(a).at_once.unwrap_or(f64::NAN) - users - st.board.others_doing(then)
    }

    /// A shared location's capacity is a limit across activities.
    fn location_has_room(&self, st: &WeekState, a: Act, s: &Slot) -> bool {
        let Some((l, fit)) = st.board.shared_place(a) else {
            return true;
        };
        let there = st.board.place_time(l, s.period);
        #[allow(clippy::cast_precision_loss)]
        let many = |n: usize| n as f64;
        let mut n = many(st.place_usage.list(there).len()) + st.board.others_there(there);
        for (x, groups) in &self.holders {
            if st.board.place_of(st.board.named_act(*x)) == Some(l) {
                n += many(groups.len());
            }
        }
        n < fit
    }

    /// Finds the group an activity, moving groups already matched along if need be (an
    /// augmenting path); each activity is tried once per search.
    fn assign(&mut self, st: &WeekState, g: Group, seen: &mut IdSet<Act>) -> bool {
        for a in self.candidates.get(g).clone() {
            let id = st.board.same_id(a);
            if self.critical.as_ref().is_some_and(|c| !c.contains(&id)) || seen.has(id) {
                continue;
            }
            seen.insert(id);
            let mut held = self.held(id).to_vec();
            let Some(s) = *self.slot_of.get(g) else {
                continue;
            };
            #[allow(clippy::cast_precision_loss)]
            let has_room = (held.len() as f64) < Self::room_of(st, a, &s);
            if has_room && self.location_has_room(st, a, &s) {
                held.push(g);
                self.hold(id, held);
                return true;
            }
            for h in held {
                if self.assign(st, h, seen) {
                    let mut now = self.held(id).to_vec();
                    now.retain(|x| *x != h);
                    now.push(g);
                    self.hold(id, now);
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
fn place_scarce_sessions(st: &mut WeekState, fill: &IdSet<Cell>) {
    let board = Rc::clone(&st.board);
    let scarce: Vec<Act> = board.acts().filter(|&a| is_scarce(st, a)).collect();
    if scarce.is_empty() {
        return;
    }
    let spare = spare_cells(st);
    // `Math.min(...spare) > 0`: NaN when any is.
    if spare.is_empty() || spare.iter().copied().fold(f64::INFINITY, js::min) > 0.0 {
        return;
    }
    place_spans_first(st, fill, "low");
    let mut draw = stream_for(&format!("{}|match", st.model.seed));
    // One map for activity and group ids, as JavaScript keeps it: an id both share is drawn twice
    // and keeps the later draw.
    let act_ids = scarce.iter().map(|&a| &board.act(a).id);
    let mut draws: JsMap<f64> = JsMap::new();
    for id in act_ids.chain(board.grid_groups().map(|g| board.group_id(g))) {
        draws.set(id.clone(), draw.next_draw());
    }
    let tie_of_id = |id: &Value| draws.get(id).copied().unwrap_or(f64::NAN);
    let group_ties: Vec<f64> = board
        .grid_groups()
        .map(|g| tie_of_id(board.group_id(g)))
        .collect();
    let group_ties = Table::new(group_ties, f64::NAN);
    let act_ties: Vec<f64> = board.acts().map(|a| tie_of_id(&board.act(a).id)).collect();
    let act_ties = Table::new(act_ties, f64::NAN);
    let periods: Vec<Vec<Slot>> = board
        .week_days()
        .flat_map(|d| board.periods_of(d))
        .map(|&p| slots_at(st, st.open_slots_by_period.get(p)))
        .filter(|slots| !slots.is_empty())
        .collect();
    for (i, here) in periods.iter().enumerate() {
        let left = periods.get(i..).unwrap_or_default();
        #[allow(clippy::cast_precision_loss)]
        let periods_left = left.len() as f64;
        let mut urgency = Table::filled(act_ties.rows().len(), f64::NAN);
        for &a in &scarce {
            let mut total = 0.0;
            for g in board.grid_groups().filter(|&g| board.is_for(a, g)) {
                total += js::max(0.0, owed(st, a, g));
            }
            if let Some(row) = urgency.get_mut(a) {
                *row = total / (board.act(a).at_once.unwrap_or(f64::NAN) * periods_left);
            }
        }
        // Each group's free cells from now on, less what it still owes.
        let mut slack = Table::filled(group_ties.rows().len(), 0.0);
        for s in left.iter().flatten() {
            if !st.assigned.has(s.cell)
                && let Some(n) = slack.get_mut(s.group)
            {
                *n += 1.0;
            }
        }
        for g in board.grid_groups() {
            let mut need = 0.0;
            for &a in scarce.iter().filter(|&&a| board.is_for(a, g)) {
                need += js::max(0.0, owed(st, a, g));
            }
            if let Some(n) = slack.get_mut(g) {
                *n -= need;
            }
        }
        let mut free: Vec<Slot> = here
            .iter()
            .filter(|s| !st.assigned.has(s.cell) && fill.has(s.cell))
            .copied()
            .collect();
        free.sort_by(|x, y| {
            compare_by(&[
                slack.get(x.group) - slack.get(y.group),
                group_ties.get(x.group) - group_ties.get(y.group),
            ])
        });
        let mut m = Matching {
            candidates: Table::filled(group_ties.rows().len(), Vec::new()),
            slot_of: Table::filled(group_ties.rows().len(), None),
            holders: Vec::new(),
            critical: None,
        };
        for s in &free {
            let mut list: Vec<Act> = Vec::new();
            for &a in &scarce {
                if board.is_for(a, s.group)
                    && owed(st, a, s.group) > 0.0
                    && can_place(st, a, s.group, s.period)
                {
                    list.push(a);
                }
            }
            let early = |a: Act| f64::from(early_score(st, a, s.group, s.day));
            list.sort_by(|&x, &y| {
                compare_by(&[
                    early(x) - early(y),
                    urgency.get(y) - urgency.get(x),
                    act_ties.get(x) - act_ties.get(y),
                ])
            });
            if let Some(row) = m.candidates.get_mut(s.group) {
                *row = list;
            }
            if let Some(row) = m.slot_of.get_mut(s.group) {
                *row = Some(*s);
            }
        }
        let critical: Vec<Act> = scarce
            .iter()
            .filter(|&&a| *urgency.get(a) >= 1.0 - 1e-9)
            .map(|&a| board.same_id(a))
            .collect();
        let mut matched: IdSet<Group> = IdSet::default();
        if !critical.is_empty() {
            m.critical = Some(critical);
            for s in &free {
                if m.assign(st, s.group, &mut IdSet::default()) {
                    matched.insert(s.group);
                }
            }
        }
        m.critical = None;
        for s in &free {
            if !matched.has(s.group) {
                m.assign(st, s.group, &mut IdSet::default());
            }
        }
        for s in &free {
            // Its match (the last activity holding it), then its other candidates.
            let mut holding = m.holders.iter().rev();
            let pick = holding
                .find(|(_, groups)| groups.contains(&s.group))
                .map(|(a, _)| board.named_act(*a));
            let options = pick.into_iter().chain(m.candidates.get(s.group).clone());
            for a in options {
                if can_place(st, a, s.group, s.period) {
                    st.place(a, s.group, s.period);
                    break;
                }
            }
        }
    }
}

/// The activities of this priority that fit the cell cleanly.
fn candidates_for(st: &mut WeekState, s: &Slot, priority: &str) -> Vec<Act> {
    let board = Rc::clone(&st.board);
    let mut out = Vec::new();
    for &a in board.eligible(s.group) {
        if board.act(a).priority == priority && can_place(st, a, s.group, s.period) {
            out.push(a);
        }
    }
    out
}

/// One round (GEN-4.1): multi-block activities first (GEN-4.2), in the high round the scarce
/// matching (GEN-4.4), then greedy: the cells with the fewest choices first; in each, the activity
/// that best keeps the early goal, then the one the group has had least, then the fewest walks
/// between areas of camp, then the stable key (GEN-4.5, 4.6, 6.1, 6.2).
pub fn run_round(st: &mut WeekState, slots: &[Slot], priority: &str) {
    let fill: IdSet<Cell> = slots.iter().map(|s| s.cell).collect();
    place_spans_first(st, &fill, priority);
    st.pause();
    if priority == "high" {
        place_scarce_sessions(st, &fill);
        st.pause();
    }
    let mut round: Vec<(usize, &Slot)> = Vec::new();
    for s in slots {
        let n = candidates_for(st, s, priority).len();
        if n > 0 {
            round.push((n, s));
        }
    }
    round.sort_by_key(|(n, _)| *n);
    for (_, slot) in round {
        if st.assigned.has(slot.cell) {
            continue;
        }
        st.tell(|b| Now::at_cell(b, "options", 3, slot, Value::Null, Value::Null));
        st.pause();
        let mut candidates = candidates_for(st, slot, priority);
        let terms = |a: Act| -> [f64; 4] {
            [
                f64::from(early_score(st, a, slot.group, slot.day)),
                count_of(st, slot.group, a),
                f64::from(walks_added(st, a, slot.group, slot.period)),
                tie(st, slot, a),
            ]
        };
        candidates.sort_by(|&x, &y| {
            let (a, b) = (terms(x), terms(y));
            compare_by(&[a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]])
        });
        if let Some(&a) = candidates.first() {
            st.place(a, slot.group, slot.period);
            st.tell(|b| Now::at_cell(b, "place", 4, slot, b.act(a).id.clone(), Value::Null));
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
    let low: Vec<Slot> = high
        .into_iter()
        .filter(|s| !st.assigned.has(s.cell))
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
        let (g1, hike) = (st.group_id("g1"), st.act_id("hike"));
        assert_eq!(st.count(g1, hike), 2);
        let hike_days = st.board.week_days().filter(|d| st.on_day(g1, *d, hike));
        assert_eq!(hike_days.count(), 2);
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
