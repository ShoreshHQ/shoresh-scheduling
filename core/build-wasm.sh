#!/bin/sh
# Builds the core's WebAssembly with no path of whoever built it inside: a panic message in the file
# names its source (the crate's, its dependencies', and the Rust library's), and those begin with
# this person's own folders. They are written as /core, /cargo and /rustc instead, so the same
# source gives a file that names no one's computer.
#
#   ./build-wasm.sh                     the Worker's core
#   ./build-wasm.sh --features live --target-dir target/live     the page's, which says how a Generate is going
#
# Every cargo build is -j 2 on the shared Mac; source ~/.profile first.
set -eu
cd "$(dirname "$0")"
cargo_home="${CARGO_HOME:-$HOME/.cargo}"
sysroot="$(rustc --print sysroot)"
here="$(pwd -P)"
sep="$(printf '\037')"
# The most general first: where more than one matches, rustc takes the last.
CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=$HOME=/home${sep}--remap-path-prefix=$sysroot=/rustc${sep}--remap-path-prefix=$cargo_home=/cargo${sep}--remap-path-prefix=$here=/core"
export CARGO_ENCODED_RUSTFLAGS
exec cargo build -j 2 --locked --release --lib -p engine --target wasm32-unknown-unknown "$@"
