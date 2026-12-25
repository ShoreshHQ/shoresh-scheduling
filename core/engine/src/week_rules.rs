//! The rules a week build weighs, by name, and the order they give way in (`weekRules.js`;
//! `docs/engine/protocol.md`, steps 3, 7 and 8).

/// A rule a placement can bend, or what else marks it. In the order they give way when nothing fits
/// (Greg and the coordinator, 2026-10-17), then what never gives way: locks, fixed and recurring
/// activities and not-at-camp cells aren't here, as nothing bends them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Rule {
    /// GEN-3.2: no more sessions than the weekly maximum.
    WeeklyMax,
    /// GEN-3.3: an activity at most once a day.
    OnceADay,
    /// GEN-3.1: only activities set up for the group.
    Eligibility,
    /// GEN-3.6: no more groups at an activity than its limit.
    GroupsAtOnce,
    /// GEN-3.7: same division only.
    SameDivision,
    /// GEN-3.4: a place holds at most its groups that fit.
    PlaceCapacity,
    /// The group is already busy at an overlapping time (GEN-3.9).
    Busy,
    /// The activity can't run then (GEN-3.14, GEN-3.15).
    OffTime,
}

impl Rule {
    /// Its code, as an answer names it.
    pub fn code(self) -> &'static str {
        match self {
            Self::WeeklyMax => "weeklyMax",
            Self::OnceADay => "onceADay",
            Self::Eligibility => "eligibility",
            Self::GroupsAtOnce => "groupsAtOnce",
            Self::SameDivision => "sameDivision",
            Self::PlaceCapacity => "placeCapacity",
            Self::Busy => "busy",
            Self::OffTime => "offTime",
        }
    }
}

/// Why a cell stays Open (GEN-9.6).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenWhy {
    /// The group is already somewhere at an overlapping time (GEN-3.9, GEN-7.5).
    Overlap,
    /// No activity's full length fits the gap (GEN-3.8, GEN-7.5).
    Length,
    /// No activity set up for the group can run then (GEN-3.14, GEN-3.15).
    OffTime,
    /// Every activity set up for the group is taken then.
    Full,
    /// No activity running this week is set up for the group.
    NoneFor,
    /// Every arrangement of the day was tried (GEN-8.15).
    Searched,
    /// Filling it would leave a group short of a minimum (GEN-8.16).
    MinCost,
    /// The search ran out of work (GEN-8.17): never a proof.
    Budget,
    /// Left Open so another group gets a weekly minimum (GEN-8.29 to 8.32).
    Trade,
}

impl OpenWhy {
    /// Every reason.
    pub const ALL: [Self; 9] = [
        Self::Overlap,
        Self::Length,
        Self::OffTime,
        Self::Full,
        Self::NoneFor,
        Self::Searched,
        Self::MinCost,
        Self::Budget,
        Self::Trade,
    ];

    /// Its code, as a saved week's notes keep it.
    pub fn code(self) -> &'static str {
        match self {
            Self::Overlap => "overlap",
            Self::Length => "length",
            Self::OffTime => "offTime",
            Self::Full => "full",
            Self::NoneFor => "noneFor",
            Self::Searched => "searched",
            Self::MinCost => "minCost",
            Self::Budget => "budget",
            Self::Trade => "trade",
        }
    }

    /// The reason a saved code names; none for one this engine doesn't know.
    pub fn read(code: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|why| why.code() == code)
    }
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

    /// GEN-9.6: the codes a saved week's notes hold (notes.js OPEN_WHY); any other is unknown.
    #[test]
    fn gen_9_6_saved_reasons_read_back() {
        let saved = "overlap length offTime full noneFor searched minCost budget trade";
        let read: Vec<_> = saved.split(' ').filter_map(OpenWhy::read).collect();
        assert_eq!(read, OpenWhy::ALL);
        assert_eq!(OpenWhy::read("busy"), None);
    }

    #[test]
    fn lex_less_reads_entry_by_entry() {
        assert!(lex_less(&[0.0, 2.0], &[0.0, 3.0]));
        assert!(!lex_less(&[1.0, 0.0], &[0.0, 9.0]));
        assert!(!lex_less(&[1.0, 2.0], &[1.0, 2.0]));
    }

    /// The order rules give way in, then busy, then When it runs, by the codes an answer has.
    #[test]
    fn rules_give_way_in_order() {
        use Rule::*;
        let mut rules = [
            OffTime,
            PlaceCapacity,
            Busy,
            SameDivision,
            WeeklyMax,
            GroupsAtOnce,
            OnceADay,
            Eligibility,
        ];
        rules.sort();
        assert_eq!(
            rules.map(Rule::code).join(" "),
            "weeklyMax onceADay eligibility groupsAtOnce sameDivision placeCapacity busy offTime"
        );
    }

    #[test]
    fn high_priority_goes_first() {
        assert!(priority_rank("high") < priority_rank("low"));
    }
}
