//! The elective seat rules that live in Apex today (electives slices E7, E8; repo ADR 0018), as
//! pure rules: the part reads the run's records; these answer from what it read.
//!
//! One file per door call, each read once at the edge into typed values, then answered:
//!
//! | File | Door call | Rule |
//! |---|---|---|
//! | `limit.rs` | `seatLimit` | an offering's seat limit and free seats (ELECT-4.1, 4.4) |
//! | `times.rs` | `electiveTimes` | where a set sits, its elective times, what each offers (ELECT-4.10, 5.14) |
//! | `counts.rs` | `seatCounts` | campers in an offering at each time (ELECT-4.11) |
//! | `change.rs` | `seatChange` | Assign's preview counts (API-1.106, CORE-6.22) |
//! | `others.rs` | `othersAt` | other programs' groups at a place (ELECT-5.13) |
//! | `clashes.rs` | `placeClashes` | double-booked places (ELECT-5.15) |
//! | `earlier.rs` | `clearEarlier` | seats left on an earlier published schedule (ELECT-2.12) |
//! | `linked.rs` | `linkedChoiceEdit` | what one gesture on a linked choice may change (ELECT-4.12) |
//! | `fields.rs` | | the edge: reading a request's fields, shared with `seat_saves` |
//!
//! Apex's own rules are kept: `==` on text ignores capitals (an item's kind and id, who a linked
//! choice applies to), a set or map's key doesn't, an id is matched by its text, a map keeps the
//! last row of a key, and a missing value is written "null" in a key.

mod change;
mod clashes;
mod counts;
mod earlier;
mod fields;
mod limit;
mod linked;
mod others;
mod times;

#[cfg(test)]
mod differential;
#[cfg(test)]
mod error_order;
#[cfg(test)]
mod reference;

pub use change::seat_change;
pub use clashes::place_clashes;
pub use counts::seat_counts;
pub use earlier::clear_earlier;
pub(crate) use fields::{day_of, list, missing, opt_text, or_null, text, ticked};
pub use limit::{free_seats, limit_of, seat_limit};
pub use linked::linked_choice_edit;
pub use others::others_at;
pub use times::elective_times;
