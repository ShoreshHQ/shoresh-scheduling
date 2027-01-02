#!/usr/bin/env bash
# The built engine (core/target, which git doesn't keep), from a shelf on this Mac: each one under the
# hash of what it was built from, so a worktree gets exactly its own sources' engine or none.
#   engine.sh ready [TREE...]      (heavy-lock.sh run, outside any turn) takes each engine that is
#       missing or not these sources' from the shelf. No TREE: this script's worktree and the one it
#       is run in.
#   engine.sh take TREE KIND       (core/build-wasm.sh, KIND plain or live) the same for one: exit 0
#       when it was on the shelf, and nothing needs building.
#   engine.sh keep TREE KIND KEY   (core/build-wasm.sh) stamps the engine just built and shelves it.
#   engine.sh key TREE             the hash of what an engine is built from, uncommitted edits included.
#   engine.sh check ENGINE         (engine-here.js) exit 1, saying how to build it, when ENGINE is
#       missing or built from other sources. An engine with no stamp of its own is taken as it is.
# GitHub (CI set) is left alone by ready and check; build-wasm.sh neither takes nor shelves there.
set -euo pipefail
here=$(cd "$(dirname "$0")/../.." && pwd -P)
shelf=${ENGINE_SHELF:-}
[ -n "$shelf" ] || [ ! -d "${HOME:-/nonexistent}/Library/Caches" ] || shelf=$HOME/Library/Caches/built-engines
KEEP=10
say() { echo "$@" >&2; }
engine_of() {
  local live=""
  [ "$2" = plain ] || live=live/
  echo "$1/core/target/${live}wasm32-unknown-unknown/release/engine.wasm"
}
how() {
  local live=""
  [ "$2" = plain ] || live=" --features live --target-dir target/live"
  echo "$1/skills/helper-brief/heavy-lock.sh run ${1##*/} \"build the engine\" -- sh $1/core/build-wasm.sh$live"
}
# The sources, the lock file, build-wasm.sh and the toolchain's exact version (rust-toolchain.toml)
# are all under core/; tests and notes there change no engine.
key() {
  local list
  list=$(git -C "$1" -c core.quotepath=off ls-files -co --exclude-standard -- core .cargo ':!core/engine/tests' ':!core/*.md' |
    while IFS= read -r f; do [ ! -f "$1/$f" ] || echo "$f"; done) && [ -n "$list" ] || return 1
  { echo "${RUSTUP_TOOLCHAIN:-}"; env | grep '^CARGO_PROFILE_' | sort || true; echo "$list"; (cd "$1" && git hash-object --stdin-paths <<<"$list"); } |
    git hash-object --stdin
}
# The stamp beside an engine is "key engine": the key is printed only while the file is still the one
# stamped (not, say, one cargo has built since without build-wasm.sh).
built_from() {
  local from is
  [ -f "$1" ] && read -r from is 2>/dev/null <"$1.sources" &&
    [ "$(git hash-object --no-filters "$1")" = "$is" ] && echo "$from"
}
# Made whole or not at all: copied aside (copy-on-write on a Mac), then renamed in.
whole() {
  mkdir -p "${2%/*}"
  if { cp -c "$1" "$2.new.$$" 2>/dev/null || cp "$1" "$2.new.$$"; } && mv "$2.new.$$" "$2"; then return 0; fi
  rm -f "$2.new.$$"
  return 1
}
stamp() { echo "$2 $(git hash-object --no-filters "$1")" >"$1.sources.$$" && mv "$1.sources.$$" "$1.sources"; }
take() { # TREE KIND KEY
  local kept file
  kept=$shelf/$3/$2/engine.wasm file=$(engine_of "$1" "$2")
  [ -n "$shelf" ] && [ -f "$kept" ] && whole "$kept" "$file" && stamp "$file" "$3" && touch -c "$shelf/$3"
}

case "${1:-}" in
  key) key "$2" ;;
  take) take "$2" "$3" "$(key "$2")" ;;
  keep)
    file=$(engine_of "$2" "$3")
    [ -f "$file" ] && stamp "$file" "$4"
    if [ -n "$shelf" ] && whole "$file" "$shelf/$4/$3/engine.wasm"; then
      touch "$shelf/$4"
      ls -t "$shelf" | sed -n "$((KEEP + 1)),\$p" | while IFS= read -r old; do
        [[ ! $old =~ ^[0-9a-f]{40}$ ]] || rm -rf "${shelf:?}/$old"
      done
    fi
    ;;
  ready)
    [ -z "${CI:-}" ] && [ -n "$shelf" ] || exit 0
    shift
    if [ $# -eq 0 ]; then
      there=$(git rev-parse --show-toplevel 2>/dev/null) || there=$here
      set -- "$here"
      [ "$there" = "$here" ] || set -- "$here" "$there"
    fi
    for tree in "$@"; do
      [ -f "$tree/core/build-wasm.sh" ] && want=$(key "$tree") || continue
      taken="" none=""
      for kind in plain live; do
        file=$(engine_of "$tree" "$kind")
        have=$(built_from "$file") || have=""
        [ "$have" != "$want" ] || continue
        if take "$tree" "$kind" "$want"; then
          taken="$taken $kind"
        elif [ ! -f "$file" ] || [ -n "$have" ]; then
          none=${none:-$kind}
        fi
      done
      [ -z "$taken" ] || say "Engine taken from the shelf (built from these same sources):$taken, in $tree."
      [ -z "$none" ] || say "No engine for these core sources on the shelf, so a test that needs one is refused. Build it: $(how "$tree" "$none")"
    done
    ;;
  check)
    [ -z "${CI:-}" ] || exit 0
    file=$2 tree=${2%/core/target/*} kind=plain
    [[ $file != */target/live/* ]] || kind=live
    if [ ! -f "$file" ]; then
      why="No built engine at $file."
    elif have=$(built_from "$file") && want=$(key "$tree" 2>/dev/null) && [ "$have" != "$want" ]; then
      why="The engine at $file was built from other core sources than the ones here now."
    else
      exit 0
    fi
    say "$why Build it: $(how "$tree" "$kind")"
    exit 1
    ;;
  *) sed -n '2,/^set /s/^# \{0,1\}//p' "$0" >&2; exit 2 ;;
esac
