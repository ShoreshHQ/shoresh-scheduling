#!/bin/sh
# Builds the core's WebAssembly with no path of whoever built it inside: a panic message in the file
# names its source (the crate's, its dependencies', and the Rust library's), and those begin with
# this person's own folders. They are written as /core, /cargo and /rustc instead, so the same
# source gives a file that names no one's computer.
#
#   ./build-wasm.sh                     the Worker's core
#   ./build-wasm.sh --features live --target-dir target/live     the page's, which says how a Generate is going
#
# Every cargo build is -j 2 on the shared Mac; source ~/.profile first. CI sets DENY_WARNINGS=1, which
# adds -D warnings: the flags set here replace the RUSTFLAGS the job would otherwise have.
set -eu
cd "$(dirname "$0")"
# A heavy build takes a turn on the Mac, like a test run (never refused on GitHub).
bash ../skills/helper-brief/heavy-lock.sh mine
cargo_home="${CARGO_HOME:-$HOME/.cargo}"
sysroot="$(rustc --print sysroot)"
here="$(pwd -P)"
sep="$(printf '\037')"
# The most general first: where more than one matches, rustc takes the last.
CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=$HOME=/home${sep}--remap-path-prefix=$sysroot=/rustc${sep}--remap-path-prefix=$cargo_home=/cargo${sep}--remap-path-prefix=$here=/core"
if [ "${DENY_WARNINGS:-}" = 1 ]; then
  CARGO_ENCODED_RUSTFLAGS="$CARGO_ENCODED_RUSTFLAGS${sep}-Dwarnings"
fi
export CARGO_ENCODED_RUSTFLAGS
exec cargo build -j 2 --locked --release --lib -p engine --target wasm32-unknown-unknown "$@"
