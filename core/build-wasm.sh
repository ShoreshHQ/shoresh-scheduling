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
# The two engines the tests read are shelved on this Mac by what they were built from, and one already
# there is taken instead of built (skills/helper-brief/engine.sh). Not on GitHub.
case "$*" in
  "") kind=plain ;;
  "--features live --target-dir target/live") kind=live ;;
  *) kind="" ;;
esac
[ -z "${CI:-}${CARGO_TARGET_DIR:-}${CARGO_BUILD_TARGET_DIR:-}" ] || kind=""
key=""
if [ -n "$kind" ]; then
  # As the sources are before the build: an edit made during it must not be claimed.
  key="$(bash ../skills/helper-brief/engine.sh key .. || true)"
  if [ -z "${DENY_WARNINGS:-}" ] && bash ../skills/helper-brief/engine.sh take .. "$kind"; then
    echo "The $kind engine for these sources was on the shelf: not built again." >&2
    exit 0
  fi
fi
cargo build -j 2 --locked --release --lib -p engine --target wasm32-unknown-unknown "$@"
[ -n "$key" ] || exit 0
# A source edited while cargo read it would be shelved as the sources from before the edit.
if [ "$(bash ../skills/helper-brief/engine.sh key .. || true)" != "$key" ]; then
  built=target/wasm32-unknown-unknown/release/engine.wasm
  [ "$kind" = plain ] || built=target/live/wasm32-unknown-unknown/release/engine.wasm
  rm -f "$built"
  echo "The core's sources changed during the build, so this engine is thrown away: run it again." >&2
  exit 1
fi
bash ../skills/helper-brief/engine.sh keep .. "$kind" "$key" || true
