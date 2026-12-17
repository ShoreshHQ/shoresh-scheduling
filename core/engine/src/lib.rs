//! The week engine, kept once for every place a camp keeps its records (the core).
//!
//! Ported from today's JavaScript engine (`force-app/main/default/lwc/engine`) one protocol step
//! at a time, each held to the shared rulebook (`rulebook/`) byte for byte. Ported so far: what a
//! cell of the week's grid holds ([`cell`], [`grid`]), whether a group is at camp in a time block
//! ([`at_camp`]), and protocol step 1, reading and checking setup ([`setup`], [`check_inputs`],
//! [`read`]), with what the later steps stand on: the seeded draws ([`random`]), the rules by
//! name ([`week_rules`]), what a build keeps ([`kept`]), settings order ([`sameness`]) and the
//! build's ledgers ([`week_state`]). Steps 2 to 8 are not ported yet.
//!
//! Everything a platform calls goes through one door, [`answer`]: a request in JSON, an answer or
//! a [`Failure`] back, never a panic (`docs/conversion/core-shape.md`).

pub mod at_camp;
pub mod canonical;
pub mod cell;
pub mod check_inputs;
mod door;
mod failure;
pub mod grid;
pub mod js;
pub mod kept;
pub mod random;
pub mod read;
pub mod sameness;
pub mod setup;
#[cfg(target_arch = "wasm32")]
mod wasm;
pub mod week_rules;
pub mod week_state;

pub use door::answer;
pub use failure::{Failure, Problem};
