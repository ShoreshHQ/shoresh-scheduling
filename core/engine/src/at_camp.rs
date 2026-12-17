//! Whether a group is at camp in a time block (GEN-2.6: a cell where the group isn't at camp is
//! never filled). One rule for the week engine, Camp Setup and the server (`setupRules.js`
//! `atCamp`; `rulebook/cases/atCamp.json`).

/// Whether a group with this availability is at camp in a block of this part of day. Either may
/// be missing: a group with no availability is there all day, and a block with no part of day
/// takes only groups there all day.
pub fn at_camp(availability: Option<&str>, part_of_day: Option<&str>) -> bool {
    match availability {
        Some("MorningOnly") => part_of_day == Some("Morning"),
        Some("AfternoonOnly") => part_of_day == Some("Afternoon"),
        _ => true,
    }
}

#[cfg(test)]
mod tests {
    use super::at_camp;

    /// GEN-2.6: a morning-only group isn't at camp in the afternoon, nor in a block with no part
    /// of day.
    #[test]
    fn gen_2_6_part_day_groups_only_in_their_part() {
        assert!(at_camp(Some("MorningOnly"), Some("Morning")));
        assert!(!at_camp(Some("MorningOnly"), Some("Afternoon")));
        assert!(!at_camp(Some("AfternoonOnly"), None));
        assert!(at_camp(None, None));
        assert!(at_camp(Some("AllDay"), Some("Afternoon")));
    }
}
