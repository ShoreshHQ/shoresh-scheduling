//! `cargo test` runs the rulebook too: the runner must pass on the repository's cases.

use std::process::Command;

#[test]
fn the_rulebook_passes() {
    let out = Command::new(env!("CARGO_BIN_EXE_rulebook"))
        .output()
        .expect("run the rulebook");
    let text = String::from_utf8_lossy(&out.stdout);
    let errors = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "{text}\n{errors}");
    assert!(text.contains("0 fail"), "{text}");
}
