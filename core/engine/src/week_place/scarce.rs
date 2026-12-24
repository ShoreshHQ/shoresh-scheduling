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

/// A scarce activity as a period weighs it.
#[derive(Debug, Clone, Copy)]
struct Weighed {
    scarce: Scarce,
    /// How much of what it can still give the groups are owed: from 1 on, every seat is needed.
    urgency: f64,
    /// Its tie-break draw.
    tie: f64,
}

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
    let periods = periods_to_fill(st);
    let mut left = periods.as_slice();
    while let [_, later @ ..] = left {
        place_period(st, &scarce, &ties, left);
        left = later;
    }
}

/// Each period's cells to fill, in the week's order; a period with none isn't one.
fn periods_to_fill(st: &WeekState) -> Vec<Vec<Slot>> {
    let board = &st.board;
    let periods = board.week_days().flat_map(|d| board.periods_of(d));
    periods
        .map(|&p| st.open_slots_by_period.get(p).iter())
        .map(|at| at.filter_map(|&i| st.open_slots.get(i).copied()).collect())
        .filter(|here: &Vec<Slot>| !here.is_empty())
        .collect()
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
fn draw_ties(st: &WeekState, scarce: &[(Act, f64)]) -> (Vec<(Scarce, f64)>, Table<Group, f64>) {
    let board = &st.board;
    let mut stream = stream_for(&format!("{}|match", st.model.seed));
    let mut draws: JsMap<f64> = JsMap::new();
    let acts = scarce.iter().map(|&(a, _)| &board.act(a).id);
    for id in acts.chain(board.grid_groups().map(|g| board.group_id(g))) {
        draws.set(id.clone(), stream.next_draw());
    }
    let tie = |id| draws.get(id).copied().unwrap_or_default();
    let scarce = scarce.iter().map(|&(act, at_once)| {
        let named = board.named_act(act);
        let seats = Scarce {
            act,
            named,
            at_once,
        };
        (seats, tie(&board.act(act).id))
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
/// what it wants that still fits. `left`: this period's cells to fill, then each later one's.
fn place_period(
    st: &mut WeekState,
    scarce: &[(Scarce, f64)],
    ties: &Table<Group, f64>,
    left: &[Vec<Slot>],
) {
    let weighed = weigh(st, scarce, left.len());
    let free = free_groups(st, &weighed, ties, left);
    let wants = wants(st, &weighed, &free);
    let seats = seats(st, &weighed, &free, &wants);
    for (s, seat) in free.iter().zip(seats) {
        let wanted = wants.get(s.group).iter().map(|x| x.act);
        let mut options = seat.into_iter().chain(wanted);
        if let Some(a) = options.find(|&a| can_place(st, a, s.group, s.period)) {
            st.place(a, s.group, s.period);
        }
    }
}

/// Each activity with its urgency, this many periods left, this one included.
fn weigh(st: &WeekState, scarce: &[(Scarce, f64)], periods_left: usize) -> Vec<Weighed> {
    let board = &st.board;
    let urgency = |x: &Scarce| {
        let groups = board.grid_groups().filter(|&g| board.is_for(x.act, g));
        let total: f64 = groups.map(|g| owed(st, x.act, g)).sum();
        #[allow(clippy::cast_precision_loss)]
        let seats = x.at_once * periods_left as f64;
        total / seats
    };
    let weighed = scarce.iter().map(|&(scarce, tie)| Weighed {
        scarce,
        urgency: urgency(&scarce),
        tie,
    });
    weighed.collect()
}

/// This period's empty cells, the group with the fewest cells to spare first: its empty cells from
/// now on, this period's too, less what it is owed.
fn free_groups(
    st: &WeekState,
    weighed: &[Weighed],
    ties: &Table<Group, f64>,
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
        let acts = weighed.iter().map(|x| x.scarce.act);
        let own = acts.filter(|&a| st.board.is_for(a, g));
        f64::from(*cells.get(g)) - own.map(|a| owed(st, a, g)).sum::<f64>()
    };
    let free = left.first().into_iter().flatten().filter(is_empty);
    let mut free: Vec<(f64, &Slot)> = free.map(|s| (to_spare(s.group), s)).collect();
    free.sort_by(|(x_spare, x), (y_spare, y)| {
        let tie = |s: &Slot| *ties.get(s.group);
        x_spare.total_cmp(y_spare).then(tie(x).total_cmp(&tie(y)))
    });
    free.into_iter().map(|(_, s)| *s).collect()
}

/// What each free group is still owed and could do now: what best keeps the early goal first, then
/// the most urgent, then by the tie key.
fn wants(st: &mut WeekState, weighed: &[Weighed], free: &[Slot]) -> Table<Group, Vec<Scarce>> {
    let board = Rc::clone(&st.board);
    let mut wants = Table::filled(board.group_count(), Vec::new());
    for s in free {
        let mut own = weighed.to_vec();
        own.retain(|x| {
            let a = x.scarce.act;
            board.is_for(a, s.group)
                && owed(st, a, s.group) > 0.0
                && can_place(st, a, s.group, s.period)
        });
        let early = |x: &Weighed| early_score(st, x.scarce.act, s.group, s.day);
        own.sort_by(|x, y| {
            let urgency = y.urgency.total_cmp(&x.urgency);
            let ties = x.tie.total_cmp(&y.tie);
            early(x).cmp(&early(y)).then(urgency).then(ties)
        });
        if let Some(row) = wants.get_mut(s.group) {
            *row = own.into_iter().map(|x| x.scarce).collect();
        }
    }
    wants
}

/// The free groups' seats, in their order: first at the activities that need every seat, then the
/// groups left at whatever they want.
fn seats(
    st: &WeekState,
    weighed: &[Weighed],
    free: &[Slot],
    wants: &Table<Group, Vec<Scarce>>,
) -> Vec<Option<Act>> {
    let named = |x: &Weighed| x.scarce.named;
    let mut can_wait: IdSet<Act> = weighed.iter().map(named).collect();
    let critical = weighed.iter().filter(|x| x.urgency >= 1.0 - 1e-9);
    let critical = critical.map(named);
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
        let acts: Vec<f64> = scarce.iter().map(|(_, tie)| *tie).collect();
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
    /// GEN-4.4: the cells a group has left are this period's too. One with two of them (a day can
    /// list a block twice) has more to spare than one with one, whatever the draws say.
    #[test]
    fn gen_4_4_this_periods_cells_count_as_left() {
        let st = ready(&camp(&["g1", "g2"], 1, 1, &seats_of_one(&["art"])));
        let here = periods_to_fill(&st).remove(0);
        let (one, two) = (here[0], here[1]);
        let ties = Table::new(vec![0.1, 0.2], 0.0);
        let first = |here: Vec<Slot>| free_groups(&st, &[], &ties, &[here])[0].group;
        assert_eq!(first(vec![one, two]), one.group);
        assert_eq!(first(vec![one, one, two]), two.group);
    }

    /// GEN-4.4: a period no group has a cell to fill in isn't one of those left.
    #[test]
    fn gen_4_4_a_period_with_nothing_to_fill_is_not_left() {
        let mut c = camp(&["g1", "g2"], 1, 3, &seats_of_one(&["art"]));
        c["days"][0]["items"] = json!([{ "kind": "S", "id": "s", "name": "Show" }]);
        c["days"][0]["rows"] = json!([",1,", ",1,1"]);
        let cells = periods_to_fill(&ready(&c))
            .iter()
            .map(Vec::len)
            .collect::<Vec<_>>();
        assert_eq!(cells, [2, 1]);
    }

    /// GEN-4.4: an activity owed exactly as much as it can still give is critical: it gets its
    /// group first, though the group would rather have another. Owed less, it can wait.
    #[test]
    fn gen_4_4_critical_when_every_seat_is_needed() {
        let st = ready(&camp(&["g1"], 1, 1, &seats_of_one(&["art", "swim"])));
        let [art, swim] = ["art", "swim"].map(|id| Scarce {
            act: st.act_id(id),
            named: st.act_id(id),
            at_once: 1.0,
        });
        let wants = Table::new(vec![vec![swim, art]], Vec::new());
        let free = periods_to_fill(&st).remove(0);
        for (urgency, got) in [(1.0, art), (0.99, swim)] {
            let weighed = [(art, urgency), (swim, 0.5)].map(|(scarce, urgency)| Weighed {
                scarce,
                urgency,
                tie: 0.0,
            });
            assert_eq!(seats(&st, &weighed, &free, &wants), [Some(got.act)]);
        }
    }
}
