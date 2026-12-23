//! The patterns and suggestions as they were before they moved onto types (convention point 5):
//! the old `patterns.rs` and `suggestions.rs`, kept word for word (only `suggestions.rs`'s import
//! of the patterns now names its neighbour), for tests only. The differential
//! ([`super::differential`]) runs them beside the typed code and asserts the answers are equal.
//! Delete them once the typed code has stood on its own.
#![allow(dead_code, clippy::pedantic)]

pub mod patterns;
pub mod suggestions;
