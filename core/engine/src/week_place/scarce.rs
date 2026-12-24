//! Scarce activities in a tight week (GEN-4.4), the desktop's T380: activities only a few groups
//! can do at once compete for the same cells, a Latin square no rule for one cell at a time solves.
//! Each period in turn gets a [`Matching`] of its free groups to the scarce activities they are
//! still owed.

use std::rc::Rc;

use super::matching::{Matching, Scarce};
use super::{Round, empty_slots, spans, weekly_min};
use crate::js::JsMap;
use crate::random::stream_for;
use crate::week_options::{can_place, early_score};
use crate::week_state::{Act, Group, IdSet, Slot, Table, WeekState};

/// GEN-4.4: matches the scarce activities period by period, when a group has no cell to spare.
/// The low round's multi-block activities go in before them, while they still have room.
pub(super) fn place(st: &mut WeekState) {
    let board = Rc::clone(&st.board);
    let scarce: Vec<(Act, f64)> = board
        .acts()
        .filter_map(|a| Some((a, scarce_at_once(st, a)?)))
        .collect();
    if scarce.is_empty() || !board.grid_groups().any(|g| is_tight(st, g)) {
        return;
    }
    spans::place(st, Round::Low);
    let (scarce, ties) = draw_ties(st, &scarce);
    let periods: Vec<Vec<Slot>> = board
        .week_days()
        .flat_map(|d| board.periods_of(d))
        .map(|&p| st.open_slots_by_period.get(p).iter())
        .map(|at| at.filter_map(|&i| st.open_slots.get(i).copied()).collect())
        .filter(|here: &Vec<Slot>| !here.is_empty())
        .collect();
    let mut left = periods.as_slice();
    while let [here, later @ ..] = left {
        place_period(st, &scarce, &ties, here, left);
        left = later;
    }
}

/// How many groups can do the activity at once, when it is scarce: one block long, with a weekly
/// minimum, and set up for more groups than that. Every group in setup counts, in this week or not.
fn scarce_at_once(st: &WeekState, a: Act) -> Option<f64> {
    let (board, act) = (&st.board, st.board.act(a));
    let at_once = act.at_once?;
    let set_up = st.model.eligibility.get(&act.id).map_or(0, Vec::len);
    #[allow(clippy::cast_precision_loss)]
    let scarce = board.length(a) == 1 && weekly_min(board, a) > 0.0 && at_once < set_up as f64;
    scarce.then_some(at_once)
}

/// Whether the group's weekly minimums need every empty cell it has to fill, or more. A group with
/// no cells to fill has nothing to run short of.
fn is_tight(st: &WeekState, g: Group) -> bool {
    let board = &st.board;
    let own = board.eligible(g).iter();
    let need: f64 = own
        .map(|&a| (weekly_min(board, a) - st.sessions(g, a)).max(0.0) * board.act(a).span)
        .sum();
    #[allow(clippy::cast_precision_loss)]
    let empty = empty_slots(st, g).count() as f64;
    !st.open_slots_by_group.get(g).is_empty() && empty <= need
}

/// The tie-break draws of the matching, the scarce activities' and then the groups'. They are kept
/// by id, so an activity and a group sharing one share the group's draw.
fn draw_ties(st: &WeekState, scarce: &[(Act, f64)]) -> (Vec<Scarce>, Table<Group, f64>) {
    let board = &st.board;
    let mut stream = stream_for(&format!("{}|match", st.model.seed));
    let mut draws: JsMap<f64> = JsMap::new();
    let acts = scarce.iter().map(|&(a, _)| &board.act(a).id);
    for id in acts.chain(board.grid_groups().map(|g| board.group_id(g))) {
        draws.set(id.clone(), stream.next_draw());
    }
    let tie = |id| draws.get(id).copied().unwrap_or_default();
    let scarce = scarce.iter().map(|&(act, at_once)| Scarce {
        act,
        named: board.named_act(act),
        at_once,
        tie: tie(&board.act(act).id),
    });
    let groups = board.grid_groups().map(|g| tie(board.group_id(g)));
    (scarce.collect(), Table::new(groups.collect(), 0.0))
}

/// What a group is still owed of an activity: up to its minimum, no further than its maximum.
fn owed(st: &WeekState, a: Act, g: Group) -> f64 {
    let had = st.sessions(g, a);
    let to_min = weekly_min(&st.board, a) - had;
    let to_max = st.board.act(a).max.map_or(f64::INFINITY, |max| max - had);
    to_min.min(to_max).max(0.0)
}

/// One period: its groups seated by a [`Matching`], and each then given its seat, or the first of
/// what it wants that still fits. `left`: this period's cells to fill (`here`) and each later one's.
fn place_period(
    st: &mut WeekState,
    scarce: &[Scarce],
    ties: &Table<Group, f64>,
    here: &[Slot],
    left: &[Vec<Slot>],
) {
    let urgent = by_urgency(st, scarce, left.len());
    let free = free_groups(st, scarce, ties, here, left);
    let wants = wants(st, &urgent, &free);
    let seats = seats(st, &urgent, &free, &wants);
    for (s, seat) in free.iter().zip(seats) {
        let wanted = wants.get(s.group).iter().map(|x| x.act);
        let mut options = seat.into_iter().chain(wanted);
        if let Some(a) = options.find(|&a| can_place(st, a, s.group, s.period)) {
            st.place(a, s.group, s.period);
        }
    }
}

/// Each activity with how much of what it can still give the groups are owed: from 1 on, every
/// seat is needed.
fn by_urgency<'a>(
    st: &WeekState,
    scarce: &'a [Scarce],
    periods_left: usize,
) -> Vec<(&'a Scarce, f64)> {
    let board = &st.board;
    let urgency = |x: &Scarce| {
        let groups = board.grid_groups().filter(|&g| board.is_for(x.act, g));
        let total: f64 = groups.map(|g| owed(st, x.act, g)).sum();
        #[allow(clippy::cast_precision_loss)]
        let seats = x.at_once * periods_left as f64;
        total / seats
    };
    scarce.iter().map(|x| (x, urgency(x))).collect()
}

/// The period's empty cells, the group with the fewest cells to spare first: its empty cells from
/// now on, less what it is owed.
fn free_groups(
    st: &WeekState,
    scarce: &[Scarce],
    ties: &Table<Group, f64>,
    here: &[Slot],
    left: &[Vec<Slot>],
) -> Vec<Slot> {
    let is_empty = |s: &&Slot| !st.assigned.has(s.cell);
    let mut cells: Table<Group, u32> = Table::filled(ties.rows().len(), 0);
    for s in left.iter().flatten().filter(is_empty) {
        if let Some(n) = cells.get_mut(s.group) {
            *n += 1;
        }
    }
    let to_spare = |g: Group| {
        let own = scarce.iter().filter(|x| st.board.is_for(x.act, g));
        f64::from(*cells.get(g)) - own.map(|x| owed(st, x.act, g)).sum::<f64>()
    };
    let free = here.iter().filter(is_empty);
    let mut free: Vec<(f64, &Slot)> = free.map(|s| (to_spare(s.group), s)).collect();
    free.sort_by(|(x_spare, x), (y_spare, y)| {
        let tie = |s: &Slot| *ties.get(s.group);
        x_spare.total_cmp(y_spare).then(tie(x).total_cmp(&tie(y)))
    });
    free.into_iter().map(|(_, s)| *s).collect()
}

/// What each free group is still owed and could do now: what best keeps the early goal first, then
/// the most urgent, then by the tie key.
fn wants(
    st: &mut WeekState,
    urgent: &[(&Scarce, f64)],
    free: &[Slot],
) -> Table<Group, Vec<Scarce>> {
    let board = Rc::clone(&st.board);
    let mut wants = Table::filled(board.group_count(), Vec::new());
    for s in free {
        let mut own = urgent.to_vec();
        own.retain(|(x, _)| {
            board.is_for(x.act, s.group)
                && owed(st, x.act, s.group) > 0.0
                && can_place(st, x.act, s.group, s.period)
        });
        let early = |x: &Scarce| early_score(st, x.act, s.group, s.day);
        own.sort_by(|(x, x_urgency), (y, y_urgency)| {
            let urgency = y_urgency.total_cmp(x_urgency);
            let ties = x.tie.total_cmp(&y.tie);
            early(x).cmp(&early(y)).then(urgency).then(ties)
        });
        if let Some(row) = wants.get_mut(s.group) {
            *row = own.into_iter().map(|(x, _)| *x).collect();
        }
    }
    wants
}

/// The free groups' seats, in their order: first at the activities that need every seat, then the
/// groups left at whatever they want.
fn seats(
    st: &WeekState,
    urgent: &[(&Scarce, f64)],
    free: &[Slot],
    wants: &Table<Group, Vec<Scarce>>,
) -> Vec<Option<Act>> {
    let is_critical = |&&(_, urgency): &&(&Scarce, f64)| urgency >= 1.0 - 1e-9;
    let named = |(x, _): &(&Scarce, f64)| x.named;
    let mut can_wait: IdSet<Act> = urgent.iter().map(named).collect();
    let critical = urgent.iter().filter(is_critical).map(named);
    critical.for_each(|a| can_wait.remove(a));

    let mut matching = Matching::new(st, wants);
    let mut seated: IdSet<Group> = IdSet::default();
    for s in free {
        if matching.seat(s.group, s.period, &mut can_wait.clone()) {
            seated.insert(s.group);
        }
    }
    for s in free.iter().filter(|s| !seated.has(s.group)) {
        matching.seat(s.group, s.period, &mut IdSet::default());
    }
    free.iter().map(|s| matching.seat_of(s.group)).collect()
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::super::tests::{camp, placed, ready};
    use super::*;

    /// These activities, each for one group at a time and once a week at least.
    fn seats_of_one(ids: &[&str]) -> Value {
        let act = |id: &&str| json!({ "id": id, "name": id, "timesPerWeekMin": 1 });
        ids.iter().map(act).collect()
    }

    /// GEN-4.4: in an exactly fitting week every group gets every minimum: a Latin square.
    #[test]
    fn gen_4_4_an_exactly_fitting_week_fits() {
        let mut acts = seats_of_one(&["art", "boat", "drama", "swim"]);
        for a in acts.as_array_mut().unwrap() {
            a["priority"] = json!("High");
        }
        for st in placed(&camp(&["g1", "g2", "g3", "g4"], 2, 2, &acts)) {
            assert_eq!(st.empty_cells, 0);
            for g in st.board.grid_groups() {
                assert!(st.board.acts().all(|a| st.count(g, a) == 1));
            }
        }
    }

    /// GEN-4.4: only where a group has no cell to spare.
    #[test]
    fn gen_4_4_only_in_a_tight_week() {
        let acts = seats_of_one(&["art", "swim"]);
        for (blocks, tight) in [(2, true), (3, false)] {
            let mut st = ready(&camp(&["g1", "g2"], 1, blocks, &acts));
            assert_eq!(is_tight(&st, st.group_id("g1")), tight);
            place(&mut st);
            assert_eq!(st.assigned.is_empty(), !tight);
        }
    }

    /// GEN-4.4: a group with no cells to fill makes no week tight.
    #[test]
    fn gen_4_4_a_group_with_nothing_to_fill_is_not_short() {
        let mut c = camp(&["g1", "g2"], 1, 1, &seats_of_one(&["art"]));
        c["days"][0]["items"] = json!([{ "kind": "S", "id": "s", "name": "Show" }]);
        c["days"][0]["rows"] = json!(["1", ""]);
        let st = ready(&c);
        assert!(!is_tight(&st, st.group_id("g1")));
        assert!(is_tight(&st, st.group_id("g2")));
    }

    /// GEN-4.4: what is scarce: one block long, with a minimum, set up for more groups than can do
    /// it at once. A group in setup that isn't in this week counts.
    #[test]
    fn gen_4_4_what_is_scarce() {
        let acts = json!([
            { "id": "swim", "name": "Swim", "timesPerWeekMin": 1 },
            { "id": "two", "name": "Two", "timesPerWeekMin": 1, "groupsAtOnce": 2 },
            { "id": "any", "name": "Any", "timesPerWeekMin": 1, "noGroupLimit": true },
            { "id": "none", "name": "None" },
            { "id": "long", "name": "Long", "timesPerWeekMin": 1, "length": 2 }
        ]);
        let mut c = camp(&["g1", "g2"], 1, 2, &acts);
        c["days"][0]["groups"] = json!([{ "id": "g1" }]);
        c["days"][0]["rows"] = json!([","]);
        let st = ready(&c);
        assert_eq!(st.board.grid_groups().count(), 1);
        let scarce = |id: &str| scarce_at_once(&st, st.act_id(id));
        assert_eq!(scarce("swim"), Some(1.0));
        for id in ["two", "any", "none", "long"] {
            assert_eq!(scarce(id), None, "{id}");
        }
    }

    /// The draws are the seed's, the activities' first; an activity and a group sharing an id have
    /// the group's, the later one.
    #[test]
    fn draws_are_kept_by_id() {
        let st = ready(&camp(
            &["g1", "swim"],
            1,
            1,
            &seats_of_one(&["art", "swim"]),
        ));
        let mut stream = stream_for(&format!("{}|match", st.model.seed));
        let [art, _, g1, shared] = [(); 4].map(|()| stream.next_draw());
        let both = ["art", "swim"].map(|a| (st.act_id(a), 1.0));
        let (scarce, groups) = draw_ties(&st, &both);
        let acts: Vec<f64> = scarce.iter().map(|x| x.tie).collect();
        assert_eq!(acts, [art, shared]);
        assert_eq!(groups.rows(), [g1, shared]);
    }

    /// What is owed stops at the weekly maximum.
    #[test]
    fn owed_to_the_minimum_and_no_further_than_the_maximum() {
        let acts = json!([
            { "id": "art", "name": "Art", "timesPerWeekMin": 3, "timesPerWeekMax": 1 },
            { "id": "swim", "name": "Swim", "timesPerWeekMin": 1 }
        ]);
        let mut st = ready(&camp(&["g1"], 2, 1, &acts));
        let (art, swim, g1) = (st.act_id("art"), st.act_id("swim"), st.group_id("g1"));
        assert_eq!((owed(&st, art, g1), owed(&st, swim, g1)), (1.0, 1.0));
        st.place(swim, g1, st.period_id(0, "b0"));
        st.place(swim, g1, st.period_id(1, "b0"));
        assert_eq!(owed(&st, swim, g1), 0.0);
    }
}
