//! The week engine, kept once for every place a camp keeps its records (the core).
//!
//! Ported from today's JavaScript engine (`force-app/main/default/lwc/engine`) one protocol step
//! at a time, each held to the shared rulebook (`rulebook/`) byte for byte. Ported so far: what a
//! cell of the week's grid holds ([`cell`], [`grid`]), whether a group is at camp in a time block
//! ([`at_camp`]), and protocol step 1, reading and checking setup ([`setup`], [`check_inputs`],
//! [`read`]), with what the later steps stand on: the seeded draws ([`random`]), the rules by
//! name ([`week_rules`]), what a build keeps ([`kept`]), settings order ([`sameness`]) and the
//! build's ledgers ([`week_state`]); protocol step 2, lay down what's fixed ([`week_fixed`]), and
//! step 3, each cell's options ([`week_options`]), steps 4 to 6, place by priority
//! ([`week_place`]), and step 8's first part, the desktop's three repairs ([`week_repair`]), with
//! step 7, never blank ([`week_never_blank`]), and step 8's second part, the search
//! ([`week_search`]) with the moves between days ([`week_across`]), with their step-case answers
//! ([`steps`]); and protocol step 9, writing the why on a finished week ([`checks`], [`words`],
//! [`terms`], [`measure`], [`notes`], [`why`]); and step 8's floor (8.19-8.23, [`week_floor`]) with
//! the later builds it and the minimum repair make, weighed on the week's checks, each build written
//! out as a week ([`week_written`]); and a whole Generate end to end ([`week`]). Beside the engine, the rules areas: ported from Apex, the
//! camp's words ([`camp_words`]), the lock gate ([`lock_gate`]), learned answers' rules
//! ([`learned`], with [`sha256`]) and the pure elective seat rules ([`seat_rules`], [`seat_saves`]); and the
//! elective seat solver ([`seats`], with its matching [`min_cost`]) and the patterns in a camp's
//! remembered answers ([`patterns`], with [`letters`]) and what they suggest on an import's
//! questions (also [`patterns`]) and "What Shoresh has learned" in camp words ([`learned_screen`],
//! with [`headings`]), ported from JavaScript; and the set times a new week or special
//! day starts with, ported from Apex ([`set_times`]).
//!
//! Everything a platform calls goes through one door, [`answer`]: a request in JSON, an answer or
//! a [`Failure`] back, never a panic (`docs/conversion/core-shape.md`).

// What clippy.toml lists would swell the file every camp loads.
#![cfg_attr(target_arch = "wasm32", deny(clippy::disallowed_methods))]

pub mod at_camp;
pub mod camp_words;
pub mod canonical;
pub mod cell;
pub mod check_inputs;
pub mod checks;
mod door;
mod failure;
pub mod grid;
pub mod headings;
mod ids_apart;
pub mod js;
pub mod kept;
pub mod learned;
pub mod learned_screen;
pub mod letters;
pub mod lock_gate;
pub mod measure;
pub mod min_cost;
pub mod notes;
mod order;
pub mod patterns;
pub mod progress;
pub mod random;
pub mod read;
pub mod sameness;
pub mod seat_rules;
pub mod seat_saves;
pub mod seats;
pub mod set_times;
pub mod setup;
pub mod sha256;
pub mod steps;
pub mod terms;
#[cfg(target_arch = "wasm32")]
mod wasm;
pub mod week;
pub mod week_across;
pub mod week_fixed;
pub mod week_floor;
#[cfg(test)]
mod week_invariants;
pub mod week_never_blank;
pub mod week_options;
pub mod week_place;
pub mod week_repair;
pub mod week_rules;
pub mod week_run;
pub mod week_search;
pub mod week_state;
mod week_ties;
pub mod week_written;
pub mod why;
pub mod words;

pub use door::{answer, answer_heard};
pub use failure::{Failure, Problem};
