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
    let board = &st.board;
    groups.iter().flat_map(move |&g| {
        let own = board.eligible(g).iter();
        own.filter_map(move |&a| {
            let min = board.act(a).min;
            // Most activities have no minimum: nothing to look up.
            if min <= 0.0 {
                return None;
            }
            let missing = min - st.sessions(g, a);
            (missing > 0.0).then(|| (board.group_act(g, a), missing))
        })
    })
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
