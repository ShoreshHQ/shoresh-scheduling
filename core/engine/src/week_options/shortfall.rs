//! How far groups are from their weekly minimums.

use crate::week_state::{Group, GroupAct, Ledger, WeekState};

/// Pairs of a group and an activity short of its weekly minimum, and the sessions short: what a
/// move is weighed by, in that order.
pub type ShortCounts = [f64; 2];

/// How far some groups are from their weekly minimums, pair by pair.
#[derive(Debug, Clone)]
pub struct Shortfall {
    counts: ShortCounts,
    /// The sessions each pair short is short (always more than 0). Of two activities sharing an id,
    /// one pair, the last's stand; the counts have both.
    missing: Ledger<GroupAct, f64>,
}

impl Shortfall {
    /// What [`short_counts`] gives.
    pub fn counts(&self) -> ShortCounts {
        self.counts
    }

    /// The sessions a pair is short, 0 when it isn't.
    pub fn of(&self, k: GroupAct) -> f64 {
        self.missing.get(k).copied().unwrap_or(0.0)
    }

    /// Each pair short and its sessions short, in the build's order.
    pub fn iter(&self) -> impl Iterator<Item = (GroupAct, f64)> {
        self.missing.iter().map(|(k, &missing)| (k, missing))
    }
}

/// Each of these groups' activities short of its minimum, in the build's order, and the sessions it
/// is short.
fn short_pairs(st: &WeekState, groups: &[Group]) -> impl Iterator<Item = (GroupAct, f64)> {
    groups
        .iter()
        .flat_map(|&g| st.board.minimums(g))
        .map(|&(k, min)| (k, min - f64::from(st.usage_count.count(k))))
        .filter(|&(_, missing)| missing > 0.0)
}

fn count(short: impl Iterator<Item = (GroupAct, f64)>) -> ShortCounts {
    short.fold([0.0, 0.0], |[pairs, sessions], (_, missing)| {
        [pairs + 1.0, sessions + missing]
    })
}

/// How many pairs of these groups and an activity are short of a weekly minimum, and by how many
/// sessions in all.
pub fn short_counts(st: &WeekState, groups: &[Group]) -> ShortCounts {
    count(short_pairs(st, groups))
}

/// How far these groups are from their weekly minimums, pair by pair. Where the counts are enough,
/// [`short_counts`] costs less.
pub fn shortfall(st: &WeekState, groups: &[Group]) -> Shortfall {
    let mut missing = Ledger::default();
    let counts = count(short_pairs(st, groups).inspect(|&(k, n)| missing.set(k, n)));
    Shortfall { counts, missing }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::super::tests::{built, camp, three};
    use super::*;

    /// Two activities sharing an id count apart but are one pair, the last's; one with no minimum,
    /// or not set up for the group, is never short.
    #[test]
    fn short_of_each_minimum_the_group_can_have() {
        let mut c = camp(&three(), ",,");
        // Built in this order: the first three differ only in their names (GEN-9.10).
        c["activities"] = json!([
            { "id": "swim", "name": "First", "timesPerWeekMin": 3 },
            { "id": "art", "name": "Fun", "timesPerWeekMin": 2 },
            { "id": "swim", "name": "Last", "timesPerWeekMin": 2 },
            { "id": "chess", "name": "Chess" },
            { "id": "drama", "name": "Drama", "timesPerWeekMin": 1 }
        ]);
        c["eligibilities"] = json!([{ "id": "e", "activity": "drama", "group": "another" }]);
        let mut st = built(&c);
        let g = st.group_id("g1");
        let read = |st: &WeekState| {
            let short = shortfall(st, &[g]);
            assert_eq!(short.counts(), short_counts(st, &[g]));
            let pairs = short.iter().map(|(k, n)| (st.board.group_act_text(k), n));
            (short.counts(), pairs.collect::<Vec<_>>())
        };
        let pair = |id: &str, n: f64| (format!("g1|{id}"), n);
        let all = vec![pair("swim", 2.0), pair("art", 2.0)];
        assert_eq!(read(&st), ([3.0, 7.0], all));
        let [swim, art] = ["swim", "art"].map(|a| st.act_id(a));
        let [b0, b1, b2] = ["b0", "b1", "b2"].map(|b| st.period_id(0, b));
        st.place(art, g, b0);
        let less = vec![pair("swim", 2.0), pair("art", 1.0)];
        assert_eq!(read(&st), ([3.0, 6.0], less));
        st.place(swim, g, b1);
        st.place(swim, g, b2);
        let left = vec![pair("swim", 1.0), pair("art", 1.0)];
        assert_eq!(read(&st), ([2.0, 2.0], left));
        st.place(art, g, b0);
        assert_eq!(read(&st), ([1.0, 1.0], vec![pair("swim", 1.0)]));
        assert_eq!(shortfall(&st, &[g]).of(st.board.group_act(g, art)), 0.0);
    }
}
