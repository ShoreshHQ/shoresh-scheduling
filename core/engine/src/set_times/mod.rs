//! Set times: what setup puts in a week before anyone builds it. Fixed activities, recurring
//! activities and elective sets with a time go into an empty week or a new special day, and two
//! set times that can't both happen are found before they are saved. Ported from Apex
//! (`BlankWeek`, `BlankDay`, `SetTimePlan` with its reader, `ElectiveSetTimes`,
//! `ElectiveSetPlacing`, `SpecialDaySeed`, `SpecialDayStart`, `SetTimeClashes`; CORE-3.7, WEEK-1.1,
//! CLOSE-4.1 to 4.4, ELECT-7.1 to 7.5, SPECIAL-2.1).
//!
//! | File | What it does |
//! |---|---|
//! | `read.rs` | The edge: a season's setup read once into typed records, in setup's order |
//! | `season.rs` | A season's set times: which groups each takes, in which blocks, on which days |
//! | `calendar.rs` | Dates, weekdays and clock times |
//! | `grid.rs` | One day's cells, and the one way anything is put in them |
//! | `week.rs` | The door's `startWeek` |
//! | `special_day.rs` | The door's `startSpecialDay` |
//! | `clashes.rs` | The door's `setTimeClash` |
//! | `other_programs.rs` | The door's `otherProgramsUse`: a published week's cells too |
//!
//! Tests only: `tests.rs`, from the protocol's own words; `reference.rs`, today's Apex line for
//! line, and `differential.rs`, both on random seasons.
//!
//! Every call takes the same `setup` (`docs/conversion/core-shape.md`, section 4) and answers in
//! ids: what could not be placed is said by a screen, in the camp's words.

mod calendar;
mod clashes;
#[cfg(test)]
mod differential;
mod grid;
mod other_programs;
mod read;
#[cfg(test)]
mod reference;
mod season;
mod special_day;
#[cfg(test)]
mod tests;
mod week;

pub use clashes::set_time_clash;
pub use other_programs::other_programs_use;
pub use special_day::start_special_day;
pub use week::start_week;
