//! What a cell of the week's grid holds, as every step of the engine reads it (`grid.js`;
//! `rulebook/cases/cells.json`).
//!
//! A cell is `""` (Open), `kind:id` for an item starting there, or `^` and the identity of the
//! item carrying on into it. Kinds: `A` activity, `F` fixed, `R` recurring, `S` special event,
//! `D` special day, `E` elective set, `T` a trip a file noted.

/// What marks a cell an item carries on into.
pub const CARRIES_ON: &str = "^";

/// The item a cell belongs to, whether it starts there or carries on into it.
pub fn owner(slot: &str) -> &str {
    slot.strip_prefix(CARRIES_ON).unwrap_or(slot)
}

/// Whether the item carries on into the cell from the one before.
pub fn carries_on(slot: &str) -> bool {
    slot.starts_with(CARRIES_ON)
}

/// A fixed or recurring activity, starting in the cell or carrying on into it.
pub fn set_time(slot: &str) -> bool {
    let item = owner(slot);
    item.starts_with("F:") || item.starts_with("R:")
}

/// Whether an activity starts in the cell (not one carrying on into it).
pub fn starts_activity(slot: &str) -> bool {
    slot.starts_with("A:")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_holds_nothing() {
        assert_eq!(owner(""), "");
        assert!(!carries_on("") && !set_time("") && !starts_activity(""));
    }

    #[test]
    fn a_recurring_activity_carrying_on_is_set_time_but_starts_nothing() {
        assert_eq!(owner("^R:item3"), "R:item3");
        assert!(carries_on("^R:item3") && set_time("^R:item3"));
        assert!(!starts_activity("^A:item1"));
    }

    #[test]
    fn only_the_first_mark_is_carrying_on() {
        // A name a file noted may itself start with the mark.
        assert_eq!(owner("^T:^Zoo"), "T:^Zoo");
    }
}
