//! Tests only (convention point 5): the week build as it stood before its state moved onto typed
//! ids, word for word but for its paths and its own unit tests (which stay with the shipped code).
//! [`crate::week_differential`] runs it beside the shipped build. It stays until the search, the
//! repairs and the moves between days have moved too.
#![allow(dead_code, clippy::all, clippy::pedantic)]

pub mod progress;
pub mod sameness;
pub mod steps;
pub mod week;
pub mod week_across;
pub mod week_fixed;
pub mod week_floor;
pub mod week_never_blank;
pub mod week_options;
pub mod week_place;
pub mod week_repair;
pub mod week_search;
pub mod week_state;
