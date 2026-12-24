//! The rules a week build weighs, by name, and the order they give way in (`weekRules.js`;
//! `docs/engine/protocol.md`, steps 3, 7 and 8).

/// The rules a placement can bend, by name (as the engine's flags name them).
pub mod rule {
    /// GEN-3.2: no more sessions than the weekly maximum.
    pub const WEEKLY_MAX: &str = "weeklyMax";
    /// GEN-3.3: an activity at most once a day.
    pub const ONCE_A_DAY: &str = "onceADay";
    /// GEN-3.1: only activities set up for the group.
    pub const ELIGIBILITY: &str = "eligibility";
    /// GEN-3.6: no more groups at an activity than its limit.
    pub const GROUPS_AT_ONCE: &str = "groupsAtOnce";
    /// GEN-3.7: same division only.
    pub const SAME_DIVISION: &str = "sameDivision";
    /// GEN-3.4: a place holds at most its groups that fit.
    pub const PLACE_CAPACITY: &str = "placeCapacity";
}

/// The order rules give way when nothing fits (Greg and the coordinator, 2026-10-17). Locks,
/// fixed and recurring activities and not-at-camp cells never give way.
pub const RELAX_ORDER: [&str; 6] = [
    rule::WEEKLY_MAX,
    rule::ONCE_A_DAY,
    rule::ELIGIBILITY,
    rule::GROUPS_AT_ONCE,
    rule::SAME_DIVISION,
    rule::PLACE_CAPACITY,
];

/// What never-blank may bend (GEN-7.1, GEN-7.3): the weekly max only. The build asks for that one
/// by name (`week_options::allowed`); the old build, in tests, asks this list.
#[cfg(test)]
pub const PREFERENCES: [&str; 1] = [rule::WEEKLY_MAX];

/// Why a cell stays Open (GEN-9.6), as its code (`why`).
pub mod why {
    /// The group holds something at an overlapping time (GEN-7.5).
    pub const BUSY: &str = "busy";
    /// No activity's length fits the gap (GEN-7.5).
    pub const NO_FIT: &str = "noFit";
    /// No room for the activity's full length (GEN-3.8).
    pub const LENGTH: &str = "length";
    /// The group is already somewhere at an overlapping time (GEN-3.9).
    pub const OVERLAP: &str = "overlap";
    /// The activity can't run then (GEN-3.14, GEN-3.15).
    pub const OFF_TIME: &str = "offTime";
    /// Every activity set up for the group is taken then.
    pub const FULL: &str = "full";
    /// No activity running this week is set up for the group.
    pub const NONE_FOR: &str = "noneFor";
    /// Every arrangement of the day was tried (GEN-8.15).
    pub const SEARCHED: &str = "searched";
    /// Filling it would leave a group short of a minimum (GEN-8.16).
    pub const MIN_COST: &str = "minCost";
    /// The search ran out of work (GEN-8.17): never a proof.
    pub const BUDGET: &str = "budget";
    /// Left Open so another group gets a weekly minimum (GEN-8.29 to 8.32).
    pub const TRADE: &str = "trade";
}

/// Priority's rank: high before low (GEN-4.1).
pub fn priority_rank(priority: &str) -> u8 {
    if priority == "high" { 0 } else { 1 }
}

/// Whether rank a comes before rank b, entry by entry (`weekRules.js` lexLess).
pub fn lex_less(a: &[f64], b: &[f64]) -> bool {
    for (x, y) in a.iter().zip(b) {
        if x != y {
            return x < y;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lex_less_reads_entry_by_entry() {
        assert!(lex_less(&[0.0, 2.0], &[0.0, 3.0]));
        assert!(!lex_less(&[1.0, 0.0], &[0.0, 9.0]));
        assert!(!lex_less(&[1.0, 2.0], &[1.0, 2.0]));
    }

    #[test]
    fn weekly_max_gives_way_first_and_alone_to_never_blank() {
        assert_eq!(RELAX_ORDER.first(), Some(&rule::WEEKLY_MAX));
        assert_eq!(PREFERENCES, [rule::WEEKLY_MAX]);
        assert!(priority_rank("high") < priority_rank("low"));
    }
}
