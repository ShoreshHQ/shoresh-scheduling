//! One period's matching of groups to the scarce activities they want (GEN-4.4): a group is given
//! a seat even when that takes moving groups already seated along to others (an augmenting path).

use crate::week_state::{Act, Group, IdSet, Ledger, Period, Table, WeekState};

/// An activity fewer groups can do at once than it is set up for. Two sharing an id are seated as
/// one, `named`.
#[derive(Debug, Clone, Copy)]
pub(super) struct Scarce {
    pub act: Act,
    /// The activity its id names.
    pub named: Act,
    /// How many groups can do it at once.
    pub at_once: f64,
}

/// Who has which seat of a period, nothing placed yet.
pub(super) struct Matching<'a> {
    st: &'a WeekState,
    /// What each group wants, best first.
    wants: &'a Table<Group, Vec<Scarce>>,
    /// The groups seated at each activity.
    seated: Ledger<Act, Vec<Group>>,
}

impl<'a> Matching<'a> {
    pub fn new(st: &'a WeekState, wants: &'a Table<Group, Vec<Scarce>>) -> Self {
        Self {
            st,
            wants,
            seated: Ledger::default(),
        }
    }

    /// Seats the group at the first activity it wants that has room, or that a group seated there
    /// can leave for another. Each activity is tried once, and those in `tried` not at all.
    /// Whether it was seated.
    pub fn seat(&mut self, g: Group, p: Period, tried: &mut IdSet<Act>) -> bool {
        let wants = self.wants;
        for x in wants.get(g) {
            if tried.has(x.named) {
                continue;
            }
            tried.insert(x.named);
            if self.has_room(x, p) && self.place_has_room(x.act, p) {
                self.seated.push(x.named, g);
                return true;
            }
            // Nobody else joins or leaves this activity meanwhile: it has been tried.
            let mut seated = self.seated.list(x.named).to_vec();
            if let Some(moved) = seated.iter().copied().find(|&h| self.seat(h, p, tried)) {
                seated.retain(|&h| h != moved);
                seated.push(g);
                self.seated.set(x.named, seated);
                return true;
            }
        }
        false
    }

    /// The group's seat. Should it have two (a day can list a block twice), the one at the activity
    /// first given out last.
    pub fn seat_of(&self, g: Group) -> Option<Act> {
        let own = self.seated.iter().filter(|(_, groups)| groups.contains(&g));
        own.last().map(|(a, _)| a)
    }

    /// Whether one more group can do the activity then, other programs' counted (GEN-3.6).
    #[allow(clippy::cast_precision_loss)]
    fn has_room(&self, x: &Scarce, p: Period) -> bool {
        let then = self.st.board.act_time(x.act, p);
        let placed = self.st.activity_users.list(then).len() as f64;
        let room = x.at_once - placed - self.st.board.others_doing(then);
        (self.seated.list(x.named).len() as f64) < room
    }

    /// Whether its place takes one more group then, whatever each does there (GEN-3.4).
    #[allow(clippy::cast_precision_loss)]
    fn place_has_room(&self, a: Act, p: Period) -> bool {
        let board = &self.st.board;
        let Some((l, fit)) = board.shared_place(a) else {
            return true;
        };
        let then = board.place_time(l, p);
        let placed = self.st.place_usage.list(then).len() as f64 + board.others_there(then);
        let seated = self.seated.iter();
        let there = seated.filter(|&(x, _)| board.place_of(x) == Some(l));
        there.fold(placed, |n, (_, groups)| n + groups.len() as f64) < fit
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::super::tests::{camp, ready};
    use super::*;

    /// Three groups and one block; Art and Swim, each for one group at once but as `more` says; and
    /// what other programs do then.
    fn week(more: &Value, others: &Value) -> WeekState {
        let mut acts = json!([{ "id": "art", "name": "Art" }, { "id": "swim", "name": "Swim" }]);
        for act in acts.as_array_mut().unwrap() {
            act.as_object_mut()
                .unwrap()
                .extend(more.as_object().unwrap().clone());
        }
        let mut c = camp(&["g1", "g2", "g3"], 1, 1, &acts);
        c["locations"] = json!([{ "id": "hut", "groupsThatFit": 2 }]);
        c["otherPrograms"] = others.clone();
        ready(&c)
    }

    /// What each group wants, by the activities' ids; and each one's seat, asked in turn.
    fn seated(st: &WeekState, wants: [&[&str]; 3]) -> Vec<(bool, Option<Act>)> {
        let scarce = |id: &&str| Scarce {
            act: st.act_id(id),
            named: st.act_id(id),
            at_once: st.board.act(st.act_id(id)).at_once.unwrap(),
        };
        let rows = wants.iter().map(|own| own.iter().map(scarce).collect());
        let wants = Table::new(rows.collect(), Vec::new());
        let mut matching = Matching::new(st, &wants);
        let p = st.period_id(0, "b0");
        let asked: Vec<bool> = st
            .board
            .grid_groups()
            .map(|g| matching.seat(g, p, &mut IdSet::default()))
            .collect();
        let seats = st.board.grid_groups().map(|g| matching.seat_of(g));
        asked.into_iter().zip(seats).collect()
    }

    /// GEN-4.4: a group that wants only a taken seat gets it when who has it can move on; when
    /// nobody can, it gets none and nobody moves.
    #[test]
    fn a_group_seated_moves_along() {
        let st = week(&json!({}), &json!([]));
        let [art, swim] = ["art", "swim"].map(|a| Some(st.act_id(a)));
        let got = seated(&st, [&["art", "swim"], &["art"], &["art", "swim"]]);
        assert_eq!(got, [(true, swim), (true, art), (false, None)]);
    }

    /// A day that lists a block twice asks for a group twice, so it can have two seats at an
    /// activity. Moving along, it leaves both.
    #[test]
    fn a_group_seated_twice_leaves_both_seats() {
        let st = week(&json!({ "groupsAtOnce": 2 }), &json!([]));
        let [art, swim] = [("art", 2.0), ("swim", 1.0)].map(|(id, at_once)| Scarce {
            act: st.act_id(id),
            named: st.act_id(id),
            at_once,
        });
        let wants = Table::new(vec![vec![art, swim], vec![art], vec![art]], Vec::new());
        let mut matching = Matching::new(&st, &wants);
        let [g1, g2, g3] = ["g1", "g2", "g3"].map(|g| st.group_id(g));
        for g in [g1, g1, g2, g3] {
            assert!(matching.seat(g, st.period_id(0, "b0"), &mut IdSet::default()));
        }
        assert_eq!(matching.seated.list(art.named), [g2, g3]);
        assert_eq!(matching.seat_of(g1), Some(swim.named));
    }

    /// Asked for twice, with one seat at each activity: its second seat moves its first along, and
    /// it keeps the seat at the activity given out last, though the other changed hands since.
    #[test]
    fn a_group_with_two_seats_has_the_one_given_out_last() {
        let st = week(&json!({}), &json!([]));
        let [art, swim] = ["art", "swim"].map(|id| Scarce {
            act: st.act_id(id),
            named: st.act_id(id),
            at_once: 1.0,
        });
        let wants = Table::new(vec![vec![art, swim]], Vec::new());
        let mut matching = Matching::new(&st, &wants);
        let (g1, b0) = (st.group_id("g1"), st.period_id(0, "b0"));
        for _ in 0..2 {
            assert!(matching.seat(g1, b0, &mut IdSet::default()));
        }
        assert_eq!(matching.seated.list(art.named), [g1]);
        assert_eq!(matching.seat_of(g1), Some(swim.named));
    }

    /// GEN-3.6, 3.4: seats are what is left beside the groups already there, for the activity and
    /// for the place it shares.
    #[test]
    fn seats_are_what_is_left() {
        let two = json!({ "groupsAtOnce": 2 });
        let nobody = json!([]);
        let mut st = week(&two, &nobody);
        let (art, g1, b0) = (st.act_id("art"), st.group_id("g1"), st.period_id(0, "b0"));
        let all: [&[&str]; 3] = [&["art"]; 3];
        let took = |st: &WeekState, wants| seated(st, wants).iter().filter(|x| x.0).count();
        assert_eq!(took(&st, all), 2);
        st.place(art, g1, b0);
        assert_eq!(took(&st, all), 1);
        let either: [&[&str]; 3] = [&["art", "swim"]; 3];
        let mut shared = two;
        shared["location"] = json!("hut");
        let mut st = week(&shared, &nobody);
        assert_eq!(took(&st, either), 2);
        st.place(art, g1, b0);
        assert_eq!(took(&st, either), 1);
    }

    /// GEN-3.6, 3.4: other programs' groups have seats too, at the activity and at its place.
    #[test]
    fn other_programs_have_seats_too() {
        let at = |what: &str, id: &str| {
            json!([{ "date": "2026-07-06", "startTime": "09:00", "endTime": "10:00", "groups": 1,
                     what: id, "names": ["Other"] }])
        };
        let hut = json!({ "groupsAtOnce": 2, "location": "hut" });
        let all: [&[&str]; 3] = [&["art"]; 3];
        for (others, left) in [
            (json!([]), 2),
            (at("activityId", "art"), 1),
            (at("activityId", "swim"), 2),
            (at("locationId", "hut"), 1),
        ] {
            let st = week(&hut, &others);
            let took = seated(&st, all).iter().filter(|x| x.0).count();
            assert_eq!(took, left, "{others}");
        }
    }
}
