//! The week engine, kept once for every place a camp keeps its records (the core).
//!
//! Ported from today's JavaScript engine (`force-app/main/default/lwc/engine`) one protocol step
//! at a time, each held to the shared rulebook (`rulebook/`) byte for byte. Ported so far: what a
//! cell of the week's grid holds ([`cell`]) and whether a group is at camp in a time block
//! ([`at_camp`]). The week itself is not ported yet.
//!
//! Everything a platform calls goes through one door, [`answer`]: a request in JSON, an answer or
//! a [`Failure`] back, never a panic (`docs/conversion/core-shape.md`).

pub mod at_camp;
pub mod canonical;
pub mod cell;
mod door;
mod failure;
#[cfg(target_arch = "wasm32")]
mod wasm;

pub use door::answer;
pub use failure::{Failure, Problem};
