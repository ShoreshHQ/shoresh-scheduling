#!/usr/bin/env bash
# The long proofs of the Rust core, in pieces: the same script runs on GitHub's Linux runners
# (.github/workflows/engine-proof.yml) and by hand (skills/engine-proof). The random camps prove the
# rules every week must keep (core/engine/src/week_invariants/rules.rs), not that a week is the one
# it was: that is the rulebook's, which every deliberate mistake is tried on too.
#
#   engine-proof.sh plan                          work out the shards and the commit, print the job matrix
#   engine-proof.sh diff ID KIND PROFILE FROM N   one shard of camps
#                                                 (KIND random, tangled-loose, tangled-dense, tangled-tight, floors, recorded)
#   engine-proof.sh mutants PATCH_DIR [TEST_FILTER] deliberate mistakes: caught, survived, or not tried
#   engine-proof.sh report DIR                    check the shards' files, state the totals
#
# Every setting arrives as an environment variable, never pasted into a command. A run that
# checked no camp, or a test filter that matched no test, fails: silence is never a pass.
# A run proves the committed HEAD of PROOF_CODE (default: this repository): commit first.
# Shared Mac: hold the heavy-job lock around each run (skills/helper-brief/heavy-lock.sh);
# the default is 2 cargo jobs.
set -euo pipefail
set -m # background jobs get their own process group, so a time limit can stop cargo's children too

CODE="${PROOF_CODE:-$(cd "$(dirname "$0")/.." && pwd)}"
WORK="${PROOF_WORK:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/engine-proof}"
OUT="${PROOF_OUT:-$WORK/out}"
JOBS="${PROOF_JOBS:-2}"
THREADS="${PROOF_TEST_THREADS:-2}"
export CARGO_TERM_COLOR=never

# The four tests, by exact name.
RANDOM_TEST="week_invariants::random_weeks_keep_the_rules"
TANGLED_TEST="week_invariants::tangled::tangled_weeks_keep_the_rules"
FLOORS_TEST="week_invariants::floors::floor_weeks_keep_the_rules"
RECORDED_TEST="week_invariants::every_recorded_week_keeps_the_rules"
MAX_SEED=4000000000
# The three kinds of tangled camp by seed (week_invariants/tangled.rs: Kind, DENSE, TIGHT).
LOOSE_LO=1
LOOSE_HI=999999
DENSE_LO=1000000
DENSE_HI=1999999
TIGHT_LO=2000000
# The random and floor tests check that every kind of odd camp was reached only from this many
# seeds up.
REACH_FROM=1000
# The tangled test's own default sweep: 1,000 loose, 1,000 dense, 10,000 tight.
TANGLED_DEFAULT_SWEEP=12000
# A shard or kind is split only while each piece keeps this many camps.
MIN_SHARD=1000

fail() {
  echo "engine-proof: $*" >&2
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::error::engine-proof: $*"; fi
  exit 1
}

# Not through /dev/stdout: on Linux it can't be opened when the caller reads us through a socket, as Node does.
say() {
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then printf '%s\n' "$*" >>"$GITHUB_STEP_SUMMARY"; else printf '%s\n' "$*"; fi
}

# uint NAME VALUE MIN MAX: a plain whole number in range, written without leading zeros.
uint() {
  [[ $2 =~ ^(0|[1-9][0-9]{0,9})$ ]] || fail "$1 must be a whole number written without leading zeros, got '$2'"
  [ "$2" -ge "$3" ] && [ "$2" -le "$4" ] || fail "$1 must be from $3 to $4, got '$2'"
}

# The commit being proved, and a check that the working tree holds exactly it.
head_sha() { git -C "$CODE" rev-parse HEAD; }

need_committed() { # PATCH_DIR (optional): fail when what the run reads is not committed
  local dirty
  dirty=$(git -C "$CODE" status --porcelain -- core rulebook ${1:+"$1"} | head -n 3)
  [ -z "$dirty" ] || fail "uncommitted changes in $CODE (a run proves the committed HEAD; commit first): $(printf '%s' "$dirty" | tr '\n' ';')"
}

check_sha() { # the commit the plan chose is the one checked out here
  local here
  here=$(head_sha)
  if [ -n "${PROOF_SHA:-}" ] && [ "$here" != "$PROOF_SHA" ]; then
    fail "the checkout is $here, not the planned $PROOF_SHA"
  fi
  SHA=$here
}

# The cargo test flags that pick the build (release or the default test build).
profile_flags() {
  case "$1" in
    release) PF=(--release) ;;
    debug) PF=() ;;
    *) fail "profile must be release or debug, got '$1'" ;;
  esac
}

# sum_results LOG: "passed failed" added over every test binary's "test result:" line.
sum_results() {
  { grep -E '^test result:' "$1" || true; } |
    sed -E 's/.* ([0-9]+) passed; ([0-9]+) failed.*/\1 \2/' |
    awk '{p += $1; f += $2} END {print p + 0, f + 0}'
}

# checked_in LOG: the camps a sweep says it checked ("N checked, M broken").
checked_in() {
  { grep -E '^[0-9]+ checked, [0-9]+ broken$' "$1" || true; } | tail -n 1 | sed -E 's/^([0-9]+) checked.*/\1/'
}

# ── plan ───────────────────────────────────────────────────────────────────

ITEMS=""
SHARDS=0

add_item() { # id name kind profile from count
  local one
  one=$(printf '{"id":"%s","name":"%s","kind":"%s","profile":"%s","from":%s,"count":%s}' "$1" "$2" "$3" "$4" "$5" "$6")
  ITEMS="${ITEMS:+$ITEMS,}$one"
  SHARDS=$((SHARDS + 1))
}

# pieces COUNT WANTED: WANTED pieces, fewer so that each keeps MIN_SHARD camps (at least 1 piece).
pieces() {
  local most=$(($1 / MIN_SHARD))
  if [ "$most" -lt 1 ]; then most=1; fi
  if [ "$2" -lt "$most" ]; then echo "$2"; else echo "$most"; fi
}

# split_range KIND LABEL FROM COUNT SHARDS: SHARDS pieces of FROM..FROM+COUNT-1, as even as
# whole camps allow, each starting where the one before ended.
split_range() {
  local kind=$1 label=$2 from=$3 count=$4 shards=$5
  local base=$((count / shards)) rem=$((count % shards)) start=$from i n
  for ((i = 0; i < shards; i++)); do
    n=$base
    if [ "$i" -lt "$rem" ]; then n=$((n + 1)); fi
    if [ "$n" -eq 0 ]; then continue; fi
    add_item "$kind-$((i + 1))" "$label seeds $start-$((start + n - 1)), release" "$kind" release "$start" "$n"
    start=$((start + n))
  done
  [ "$start" -eq $((from + count)) ] || fail "the $kind shards stop at $((start - 1)), not $((from + count - 1))"
}

# tangled_kind NAME: sets KLO and KHI, the seeds that make camps of this kind.
tangled_kind() {
  case "$1" in
    loose) KLO=$LOOSE_LO KHI=$LOOSE_HI ;;
    dense) KLO=$DENSE_LO KHI=$DENSE_HI ;;
    tight) KLO=$TIGHT_LO KHI=$MAX_SEED ;;
    *) fail "tangled kind must be loose, dense or tight, got '$1'" ;;
  esac
}

cmd_plan() {
  local dseeds=${DIFF_SEEDS:-0} dfrom=${DIFF_FROM:-1} full=${DIFF_FULL:-1} dshards=${DIFF_SHARDS:-4}
  local tshards=${TANGLED_SHARDS:-4} dbg=${DEBUG_SEEDS:-30} patch_dir=${PATCH_DIR:-} n k
  local boards=${SEAT_BOARDS:-0}
  local seeds_loose=${TANGLED_LOOSE_SEEDS:-0} from_loose=${TANGLED_LOOSE_FROM:-$LOOSE_LO}
  local seeds_dense=${TANGLED_DENSE_SEEDS:-0} from_dense=${TANGLED_DENSE_FROM:-$DENSE_LO}
  local seeds_tight=${TANGLED_TIGHT_SEEDS:-0} from_tight=${TANGLED_TIGHT_FROM:-$TIGHT_LO}
  local fseeds=${FLOOR_SEEDS:-0} ffrom=${FLOOR_FROM:-1}
  uint FLOOR_SEEDS "$fseeds" 0 "$MAX_SEED"
  uint FLOOR_FROM "$ffrom" 1 "$MAX_SEED"
  [ $((ffrom + fseeds)) -le "$MAX_SEED" ] || fail "FLOOR_FROM + FLOOR_SEEDS is past seed $MAX_SEED"
  uint DIFF_SEEDS "$dseeds" 0 "$MAX_SEED"
  uint DIFF_FROM "$dfrom" 1 "$MAX_SEED"
  uint DIFF_SHARDS "$dshards" 1 32
  uint TANGLED_SHARDS "$tshards" 1 32
  uint DEBUG_SEEDS "$dbg" 0 100000
  [ "$full" = 0 ] || [ "$full" = 1 ] || fail "DIFF_FULL must be 0 or 1, got '$full'"
  [ $((dfrom + dseeds)) -le "$MAX_SEED" ] || fail "DIFF_FROM + DIFF_SEEDS is past seed $MAX_SEED"
  local total=$((dseeds + fseeds))
  for k in loose dense tight; do
    eval "n=\$seeds_$k; f=\$from_$k"
    uint "TANGLED_${k}_SEEDS" "$n" 0 "$MAX_SEED"
    uint "TANGLED_${k}_FROM" "$f" 1 "$MAX_SEED"
    if [ "$n" -gt 0 ]; then
      tangled_kind "$k"
      [ "$f" -ge "$KLO" ] && [ $((f + n - 1)) -le "$KHI" ] ||
        fail "the $k tangled seeds $f to $((f + n - 1)) must lie inside $KLO to $KHI (loose from 1, dense from 1,000,000, tight from 2,000,000)"
    fi
    total=$((total + n))
  done
  # The seats visits are the workflow's own jobs (boards), so nothing here but whether there are any.
  uint SEAT_BOARDS "$boards" 0 999999
  [ "$boards" -eq 0 ] || [ "$boards" -ge 300 ] || fail "SEAT_BOARDS must be 0, or 300 or more, got '$boards'"
  if [ -z "$patch_dir" ] && [ "$total" -eq 0 ] && [ "$boards" -eq 0 ]; then
    fail "nothing asked for: no camps, no elective seats visits, and no folder of deliberate mistakes"
  fi

  if [ "$dseeds" -gt 0 ]; then
    split_range random ordinary "$dfrom" "$dseeds" "$(pieces "$dseeds" "$dshards")"
    add_item recorded "every recorded week, DIFF_FULL=$full, release" recorded release 0 0
    n=$dbg
    if [ "$n" -gt "$dseeds" ]; then n=$dseeds; fi
    if [ "$n" -gt 0 ]; then add_item random-debug "ordinary seeds $dfrom-$((dfrom + n - 1)) again, debug" random debug "$dfrom" "$n"; fi
  fi
  if [ "$fseeds" -gt 0 ]; then
    split_range floors "imported weeks" "$ffrom" "$fseeds" "$(pieces "$fseeds" "$dshards")"
    n=$dbg
    if [ "$n" -gt "$fseeds" ]; then n=$fseeds; fi
    if [ "$n" -gt 0 ]; then add_item floors-debug "imported weeks seeds $ffrom-$((ffrom + n - 1)) again, debug" floors debug "$ffrom" "$n"; fi
  fi
  for k in loose dense tight; do
    eval "n=\$seeds_$k; f=\$from_$k"
    [ "$n" -gt 0 ] || continue
    split_range "tangled-$k" "tangled $k" "$f" "$n" "$(pieces "$n" "$tshards")"
    if [ "$dbg" -gt 0 ]; then
      local d=$dbg
      if [ "$d" -gt "$n" ]; then d=$n; fi
      add_item "tangled-$k-debug" "tangled $k seeds $f-$((f + d - 1)) again, debug" "tangled-$k" debug "$f" "$d"
    fi
  done

  if [ "$dseeds" -ge $((2 * MIN_SHARD)) ] && [ "$(pieces "$dseeds" "$dshards")" -gt 1 ]; then
    say "**Note:** the ordinary camps are split over $(pieces "$dseeds" "$dshards") shards. The test's own check that every kind of odd camp was reached runs inside each shard of 1,000 seeds or more, and some kinds are rare: seeds 1 to 1,000 reach them all, but later windows of 1,000 seeds may not, and then that shard fails with \"never reached\". One shard (the default) keeps the check whole."
  fi
  local sha matrix asked
  sha=$(head_sha)
  [[ $sha =~ ^[0-9a-f]{40}$ ]] || fail "could not read the commit to prove"
  matrix="{\"include\":[$ITEMS]}"
  asked="random:$dfrom:$dseeds loose:$from_loose:$seeds_loose dense:$from_dense:$seeds_dense tight:$from_tight:$seeds_tight floors:$ffrom:$fseeds"
  echo "$matrix"
  echo "commit $sha"
  say "Commit proved: \`$sha\`"
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    {
      echo "matrix=$matrix"
      echo "shards=$SHARDS"
      echo "sha=$sha"
      echo "asked=$asked"
    } >>"$GITHUB_OUTPUT"
  fi
}

# ── diff ───────────────────────────────────────────────────────────────────

cmd_diff() {
  [ $# -eq 5 ] || fail "usage: diff ID KIND PROFILE FROM COUNT"
  local id=$1 kind=$2 profile=$3 from=$4 count=$5
  [[ $id =~ ^[a-z0-9-]+$ ]] || fail "ID must be letters, digits and dashes, got '$id'"
  uint FROM "$from" 0 "$MAX_SEED"
  uint COUNT "$count" 0 "$MAX_SEED"
  profile_flags "$profile"
  need_committed
  check_sha
  export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$WORK/target}"
  local test expected="n/a"
  local envs=(-u DIFF_SEEDS -u DIFF_FROM -u DIFF_FULL -u TANGLED_SEEDS -u TANGLED_FROM -u FLOOR_SEEDS -u FLOOR_FROM)
  case "$kind" in
    random)
      [ "$count" -ge 1 ] || fail "a random shard needs at least one camp"
      test=$RANDOM_TEST
      expected=$count
      envs+=("DIFF_SEEDS=$count" "DIFF_FROM=$from")
      ;;
    tangled-loose | tangled-dense | tangled-tight)
      [ "$count" -ge 1 ] || fail "a tangled shard needs at least one camp (0 would run the default 12,000)"
      tangled_kind "${kind#tangled-}"
      [ "$from" -ge "$KLO" ] && [ $((from + count - 1)) -le "$KHI" ] ||
        fail "seeds $from to $((from + count - 1)) are not all $kind camps ($KLO to $KHI)"
      test=$TANGLED_TEST
      expected=$count
      envs+=("TANGLED_SEEDS=$count" "TANGLED_FROM=$from")
      ;;
    floors)
      [ "$count" -ge 1 ] || fail "a floors shard needs at least one camp"
      test=$FLOORS_TEST
      expected=$count
      envs+=("FLOOR_SEEDS=$count" "FLOOR_FROM=$from")
      ;;
    recorded)
      test=$RECORDED_TEST
      envs+=("DIFF_FULL=${DIFF_FULL:-1}")
      ;;
    *) fail "KIND must be random, tangled-loose, tangled-dense, tangled-tight, floors or recorded, got '$kind'" ;;
  esac

  mkdir -p "$OUT/logs"
  local log="$OUT/logs/$id.log" t0 build_s run_s status="OK" rc ran=0 extra="-" left=0
  cd "$CODE/core"
  t0=$SECONDS
  echo "::group::build ($profile)"
  if cargo test --locked -j "$JOBS" ${PF[@]+"${PF[@]}"} -p engine --lib --no-run; then rc=0; else rc=$?; fi
  echo "::endgroup::"
  build_s=$((SECONDS - t0))
  if [ "$rc" -ne 0 ]; then
    status="FAILED: did not build"
    run_s=0
  else
    t0=$SECONDS
    echo "::group::$test"
    set +e
    env "${envs[@]}" cargo test --locked -j "$JOBS" ${PF[@]+"${PF[@]}"} -p engine --lib -- \
      --exact "$test" --nocapture --test-threads="$THREADS" 2>&1 | tee "$log"
    rc=${PIPESTATUS[0]}
    set -e
    echo "::endgroup::"
    run_s=$((SECONDS - t0))

    local passed failed
    read -r passed failed <<<"$(sum_results "$log")"
    case "$kind" in
      random | floors)
        ran=$(checked_in "$log")
        if [ "$count" -ge "$REACH_FROM" ]; then
          extra="the every-kind-of-odd-camp check ran"
        else
          extra="the every-kind-of-odd-camp check did NOT run (it needs $REACH_FROM seeds or more in one shard, this one has $count)"
        fi
        ;;
      tangled-*) ran=$(checked_in "$log") ;;
      recorded)
        ran=$({ grep -E '^[0-9]+ checked, [0-9]+ left for DIFF_FULL$' "$log" || true; } | tail -n 1 | sed -E 's/^([0-9]+) checked.*/\1/')
        left=$({ grep -E '^[0-9]+ checked, [0-9]+ left for DIFF_FULL$' "$log" || true; } | tail -n 1 | sed -E 's/^[0-9]+ checked, ([0-9]+) left.*/\1/')
        ran=${ran:-0}
        left=${left:-0}
        expected=$((ran + left))
        extra="DIFF_FULL=${DIFF_FULL:-1}: $ran of $expected recorded weeks checked"
        ;;
    esac
    ran=${ran:-0}
    if [[ $kind =~ ^(random|floors)$ ]] && grep -q '^never reached:' "$log"; then
      status="FAILED: these seeds never reached every kind of odd camp ($(grep -m1 '^never reached:' "$log" | cut -c15-80)); the test's own check, which does not hold for every window of seeds; the camps themselves kept every rule"
    elif [ "$rc" -ne 0 ] || [ "$failed" -ne 0 ]; then
      status="FAILED: a camp broke a rule or the test failed"
    elif [ "$passed" -ne 1 ]; then
      status="FAILED: the test filter matched $passed tests, not exactly 1"
    elif [ "$ran" -eq 0 ]; then
      status="FAILED: zero camps ran"
    elif [ "$kind" != recorded ] && [ "$ran" -ne "$expected" ]; then
      status="FAILED: $ran camps ran, $expected expected"
    elif [ "$kind" = recorded ] && [ "${DIFF_FULL:-1}" = 1 ] && [ "$left" -ne 0 ]; then
      status="FAILED: DIFF_FULL=1 but $left recorded weeks were left out"
    fi
  fi

  mkdir -p "$OUT"
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$id" "$kind" "$profile" "$from" "$count" "$expected" "$ran" "$build_s" "$run_s" "$status" "$extra" >"$OUT/count-$id.tsv"
  say "### $id ($kind, $profile)"
  say ""
  say "Commit \`$SHA\`. Seeds from $from, $count asked. Camps that really ran: **$ran** (expected $expected). Build ${build_s}s, run ${run_s}s. Result: **$status**."
  if [ "$extra" != "-" ]; then say ""; say "$extra."; fi
  say ""
  [ "$status" = OK ] || fail "$id: $status"
}

# ── mutants ────────────────────────────────────────────────────────────────

# run_limited SECONDS LOG CMD...: the command in its own process group, stopped after SECONDS.
# Sets LIMIT_RC (its exit code) and LIMIT_HIT=1 when the time ran out.
run_limited() {
  local secs=$1 log=$2 pid watcher flag="$WORK/timed-out"
  shift 2
  rm -f "$flag"
  "$@" >"$log" 2>&1 &
  pid=$!
  (
    sleep "$secs"
    : >"$flag"
    kill -TERM -- "-$pid" 2>/dev/null || true
    sleep 5
    kill -KILL -- "-$pid" 2>/dev/null || true
  ) &
  watcher=$!
  if wait "$pid"; then LIMIT_RC=0; else LIMIT_RC=$?; fi
  kill -- "-$watcher" 2>/dev/null || kill "$watcher" 2>/dev/null || true
  wait "$watcher" 2>/dev/null || true
  LIMIT_HIT=0
  if [ -e "$flag" ]; then LIMIT_HIT=1; fi
}

# in_clean CMD...: the command inside the clean copy's core folder.
in_clean() { (cd "$WORK/clean/core" && "$@"); }

# fresh_copy: the chosen commit's files and nothing else, in a place of their own, every file
# stamped with the time of extraction (tar -m) so cargo can never take an older build of it for
# current, and the crate's earlier build cleaned away.
fresh_copy() {
  cd "$WORK" # never stand in the folder about to be removed
  rm -rf "$WORK/clean"
  mkdir -p "$WORK/clean"
  git -C "$CODE" archive --format=tar HEAD | tar -x -m -C "$WORK/clean"
  git -C "$WORK/clean" init -q # so git apply reads paths from this copy's root, whatever lies above
  # What an earlier copy built of this crate is thrown away; the downloaded crates may stay.
  in_clean cargo clean -p engine -q
}

clean_text() { # LIMIT: one short line, without the characters a table cell can't hold
  tr -d '|`\r' | tr '\n\t' '  ' | cut -c1-"${1:-140}"
}

# Beside the patches: the mistakes known to change nothing, each with its reason.
CHANGES_NOTHING="changes-nothing.txt"
why_nothing() { # FILE NAME: the reason given for a patch, or nothing
  [ -f "$1" ] && awk -v n="$2:" 'index($0, n) == 1 {print substr($0, length(n) + 1); exit}' "$1" || true
}

# A patch file's name: plain letters, digits, dot, dash and underscore, starting with a letter or digit.
SAFE_NAME='^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.(patch|diff)$'
SAFE_DIR='^[A-Za-z0-9_][A-Za-z0-9_.-]*(/[A-Za-z0-9_][A-Za-z0-9_.-]*)*$'

cmd_mutants() {
  [ $# -eq 1 ] || [ $# -eq 2 ] || fail "usage: mutants PATCH_DIR [TEST_FILTER]"
  local patch_dir=$1 filter=${2:-}
  [[ $patch_dir =~ $SAFE_DIR ]] || fail "PATCH_DIR must be a plain relative folder (letters, digits, . _ - and /, no part starting with a dot or dash), got '$patch_dir'"
  [ -d "$CODE/$patch_dir" ] && [ ! -L "$CODE/$patch_dir" ] || fail "no folder $patch_dir in the chosen commit"
  [ -z "$filter" ] || [[ $filter =~ ^[A-Za-z0-9_]([A-Za-z0-9_]|::)*$ ]] || fail "TEST_FILTER must be a test name or part of one (letters, digits, _ and ::), got '$filter'"
  local seeds=${MUTANT_SEEDS:-1000} minutes=${MUTANT_MINUTES:-20} allow=${ALLOW_UNTRIED:-0}
  uint MUTANT_SEEDS "$seeds" "$REACH_FROM" 100000
  uint MUTANT_MINUTES "$minutes" 1 300
  [ "$allow" = 0 ] || [ "$allow" = 1 ] || fail "ALLOW_UNTRIED must be 0 or 1, got '$allow'"
  need_committed "$patch_dir"
  check_sha
  export CARGO_TARGET_DIR="$WORK/mistakes-target"
  rm -rf "$CARGO_TARGET_DIR" # a build from an earlier run is never reused

  # The patch files: all there is in the folder but changes-nothing.txt, each with a plain name and
  # a real file. A file named another way would be a mistake nobody tried.
  local patches=() f name
  while IFS= read -r -d '' f; do
    name=$(basename "$f")
    [[ $name =~ $SAFE_NAME ]] || fail "patch file name '$name' is not plain: use letters, digits, . _ - only, start with a letter or digit, end in .patch or .diff"
    [ -f "$f" ] && [ ! -L "$f" ] || fail "patch '$name' is not a regular file"
    patches+=("$patch_dir/$name")
  done < <(find "$CODE/$patch_dir" -mindepth 1 -maxdepth 1 ! -name "$CHANGES_NOTHING" -print0 | LC_ALL=C sort -z)
  [ "${#patches[@]}" -gt 0 ] || fail "no .patch or .diff file in $patch_dir: zero mistakes tried"

  # The mistakes that change no answer, so no test can catch them: "NAME: why", a line each.
  local known="$CODE/$patch_dir/$CHANGES_NOTHING" line
  [ ! -L "$known" ] || fail "$CHANGES_NOTHING is not a regular file"
  if [ -f "$known" ]; then
    while IFS= read -r line || [ -n "$line" ]; do
      [ -n "$line" ] || continue
      name=${line%%:*}
      [[ $name =~ $SAFE_NAME ]] && [ -f "$CODE/$patch_dir/$name" ] || fail "$CHANGES_NOTHING names '$name', which is no patch in $patch_dir"
      [[ $line =~ ^[^:]+:[[:space:]]*[^[:space:]] ]] || fail "$CHANGES_NOTHING gives no reason for $name"
    done <"$known"
  fi

  mkdir -p "$OUT/logs" "$WORK"
  # Every test runs its own default sweep. Asked for more than the ordinary camps' own default, all
  # that read DIFF_SEEDS do that many: other modules' sweeps need more than 1,000 to reach every rule.
  local envs=(-u DIFF_SEEDS -u DIFF_FROM -u DIFF_FULL -u TANGLED_SEEDS -u TANGLED_FROM -u FLOOR_SEEDS -u FLOOR_FROM)
  [ "$seeds" -eq "$REACH_FROM" ] || envs+=("DIFF_SEEDS=$seeds")
  local limit=$((minutes * 60))
  local rows="$OUT/mutants.tsv" info="$OUT/mutants-info.txt" p log t0 build_s run_s result detail passed failed rc
  : >"$rows"
  : >"$info"

  say "### Deliberate mistakes"
  say ""
  say "Commit \`$SHA\`. Tests: ${filter:-every unit test}, then the rulebook. Ordinary camps from seed 1 for $seeds seeds, tangled camps and imported weeks by their tests' own default sweeps. Each mistake on a clean copy, built from scratch."
  say ""

  # The clean copy first: a filter that matches nothing, or tests that fail without any mistake,
  # would make every verdict below meaningless.
  echo "::group::the clean copy, no mistake"
  fresh_copy
  in_clean cargo test --locked -j "$JOBS" -p engine --lib --no-run || fail "the clean copy does not build"
  set +e
  in_clean env "${envs[@]}" cargo test --locked -j "$JOBS" -p engine --lib -- "$filter" --nocapture --test-threads="$THREADS" 2>&1 | tee "$OUT/logs/mutants-clean.log"
  rc=${PIPESTATUS[0]}
  set -e
  echo "::endgroup::"
  read -r passed failed <<<"$(sum_results "$OUT/logs/mutants-clean.log")"
  [ "$rc" -eq 0 ] && [ "$failed" -eq 0 ] || fail "the tests fail on the clean copy, so no verdict means anything"
  [ "$passed" -ge 1 ] || fail "the test filter '$filter' matched no test"
  in_clean cargo test --locked -j "$JOBS" -p engine --test rulebook || fail "the rulebook fails on the clean copy"
  local clean_tests=$passed reach tangled tangled_ran
  if grep -qE "^test ${RANDOM_TEST} \.\.\. ok$" "$OUT/logs/mutants-clean.log"; then
    reach="the every-kind-of-odd-camp check RAN ($seeds ordinary seeds)"
  else
    reach="the every-kind-of-odd-camp check did NOT run: the filter '$filter' leaves out the ordinary random test"
  fi
  if grep -qE "^test ${TANGLED_TEST} \.\.\. ok$" "$OUT/logs/mutants-clean.log"; then
    # Two tests at once share the log: the tangled sweep is the biggest one there.
    tangled_ran=$({ grep -oE '[0-9]+ checked, [0-9]+ broken' "$OUT/logs/mutants-clean.log" || true; } | cut -d' ' -f1 | sort -n | tail -n 1)
    tangled_ran=${tangled_ran:-0}
    [ "$tangled_ran" -ge "$TANGLED_DEFAULT_SWEEP" ] || fail "the tangled test checked only $tangled_ran camps, fewer than its default sweep of $TANGLED_DEFAULT_SWEEP (loose, dense and tight)"
    tangled="tangled camps checked per run: $tangled_ran, the test's own default sweep (loose from seed 1, dense from 1,000,000, tight from 2,000,000)"
  else
    tangled="the tangled test did NOT run: the filter '$filter' leaves it out"
  fi
  { echo "clean_tests=$clean_tests"; echo "reach=$reach"; echo "tangled=$tangled"; } >"$info"
  say "Clean copy: $clean_tests tests pass; $reach; $tangled."
  say ""
  say "| Patch | Result | Time | Detail |"
  say "|---|---|---|---|"

  for p in "${patches[@]}"; do
    name=$(basename "$p")
    log="$OUT/logs/mutant-$name.log"
    echo "::group::$name"
    fresh_copy
    build_s=0
    run_s=0
    if ! git -C "$WORK/clean" apply --whitespace=nowarn "$CODE/$p" >"$log" 2>&1; then
      result="DID NOT APPLY"
      detail=$(head -n 1 "$log" | clean_text)
    else
      t0=$SECONDS
      if in_clean cargo test --locked -j "$JOBS" -p engine --lib --no-run >"$log" 2>&1; then
        build_s=$((SECONDS - t0))
        t0=$SECONDS
        run_limited "$limit" "$log" in_clean env "${envs[@]}" cargo test --locked -j "$JOBS" -p engine --lib -- "$filter" --test-threads="$THREADS"
        run_s=$((SECONDS - t0))
        read -r passed failed <<<"$(sum_results "$log")"
        if [ "$LIMIT_HIT" -eq 1 ]; then
          result="NO VERDICT (not caught)"
          detail="timed out after $minutes minutes"
        elif [ "$failed" -gt 0 ]; then
          result="CAUGHT"
          detail="$failed failed: $({ grep -E '^test .* \.\.\. FAILED$' "$log" || true; } | sed -E 's/^test (.*) \.\.\. FAILED$/\1/' | sort -u | paste -sd, - | clean_text 700)"
        elif [ "$LIMIT_RC" -ne 0 ]; then
          result="NO VERDICT (not caught)"
          detail="the run stopped (exit $LIMIT_RC) without a failing test"
        elif [ "$passed" -lt 1 ]; then
          result="NO VERDICT (not caught)"
          detail="the filter matched no test with this mistake in"
        else
          # The tests of the parts are happy: is any recorded week, step, pause or run another?
          t0=$SECONDS
          run_limited "$limit" "$log" in_clean cargo test --locked -j "$JOBS" -p engine --test rulebook
          run_s=$((run_s + SECONDS - t0))
          read -r _ failed <<<"$(sum_results "$log")"
          if [ "$LIMIT_HIT" -eq 1 ]; then
            result="NO VERDICT (not caught)"
            detail="the rulebook timed out after $minutes minutes"
          elif [ "$failed" -gt 0 ]; then
            result="CAUGHT"
            detail="the rulebook: $({ grep -oE '^FAIL [^ ]+ case [^ :]+' "$log" || true; } | sed 's/^FAIL //' | sort -u | paste -sd, - | clean_text 300)"
          elif [ "$LIMIT_RC" -ne 0 ]; then
            result="NO VERDICT (not caught)"
            detail="the rulebook run stopped (exit $LIMIT_RC) without a failing test"
          else
            result="SURVIVED"
            detail="all $passed tests and the rulebook passed"
            line=$(why_nothing "$known" "$name")
            if [ -n "$line" ]; then
              result="CHANGES NOTHING"
              detail="$detail, as said: $(clean_text 300 <<<"$line")"
            fi
          fi
        fi
      else
        build_s=$((SECONDS - t0))
        result="DID NOT COMPILE"
        detail=$({ grep -m1 -E '^error' "$log" || true; } | clean_text)
      fi
    fi
    detail=${detail:--}
    echo "$name: $result"
    echo "::endgroup::"
    # Written the moment the verdict is in, so a later timeout loses nothing.
    printf '%s\t%s\t%s\t%s\t%s\n' "$name" "$result" "${build_s}s build, ${run_s}s run" "$detail" "$p" >>"$rows"
    say "| $name | **$result** | ${build_s}s build, ${run_s}s run | $detail |"
  done
  cd "$WORK"
  rm -rf "$WORK/clean"

  local caught survived nothing other total wrong=""
  total=$(wc -l <"$rows" | tr -d ' ')
  caught=$(awk -F'\t' '$2 == "CAUGHT"' "$rows" | wc -l | tr -d ' ')
  survived=$(awk -F'\t' '$2 == "SURVIVED"' "$rows" | wc -l | tr -d ' ')
  nothing=$(awk -F'\t' '$2 == "CHANGES NOTHING"' "$rows" | wc -l | tr -d ' ')
  other=$((total - caught - survived - nothing))
  say ""
  say "**$caught caught, $survived survived, $nothing known to change nothing, $other other (did not apply, did not compile or no verdict) of $total patches.** Only CAUGHT counts as caught."
  say ""
  if [ "$other" -gt 0 ]; then
    if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::warning::engine-proof: $other patch(es) could not be tried; see the table in the job summary"; fi
    [ "$other" -lt "$total" ] || fail "none of the $total patches could be tried, so nothing was proved"
    if [ "$allow" = 0 ]; then
      fail "$other patch(es) did not apply, did not compile or got no verdict (set ALLOW_UNTRIED=1 to allow this)"
    fi
  fi
  while IFS=$'\t' read -r name result _; do
    if [ "$result" = CAUGHT ] && [ -n "$(why_nothing "$known" "$name")" ]; then wrong="$wrong $name"; fi
  done <"$rows"
  [ -z "$wrong" ] || fail "caught, so $CHANGES_NOTHING is wrong about:$wrong"
  if [ "$survived" -gt 0 ]; then
    fail "no test noticed: $(awk -F'\t' '$2 == "SURVIVED" {print $1}' "$rows" | paste -sd ' ' -). Add a test that does, or say in $patch_dir/$CHANGES_NOTHING why it changes nothing"
  fi
}

# ── report ─────────────────────────────────────────────────────────────────

# kind_ran FILES KIND PROFILE: camps that ran, summed. FILES is a space-separated list of safe names.
# shellcheck disable=SC2086
kind_ran() { cat $1 /dev/null | awk -F'\t' -v k="$2" -v p="$3" '$2 == k && $3 == p {s += $7} END {print s + 0}'; }

cmd_report() {
  [ $# -eq 1 ] || fail "usage: report DIR"
  local dir=$1 shards=${PROOF_SHARDS:-} bad=0 files f
  uint PROOF_SHARDS "$shards" 0 1000
  # A run of seats visits alone leaves no files.
  mkdir -p "$dir"
  files=$(find "$dir" -name 'count-*.tsv' -type f 2>/dev/null | LC_ALL=C sort | tr '\n' ' ')
  say "## Engine proof"
  say ""
  say "Commit proved: \`${PROOF_SHA:-unknown}\`"
  say ""
  say "| Shard | Build | Seeds from | Asked | Camps that ran | Time (build + run) | Result |"
  say "|---|---|---|---|---|---|---|"
  local id kind profile from count expected ran bs rs status extra
  for f in $files; do
    IFS=$'\t' read -r id kind profile from count expected ran bs rs status extra <"$f"
    say "| $id | $profile | $from | $count | $ran (expected $expected) | ${bs}s + ${rs}s | $status |"
    [ "$status" = OK ] || bad=1
  done
  say ""

  local nfiles
  nfiles=$(printf '%s' "$files" | wc -w | tr -d ' ')
  if [ "$nfiles" -ne "$shards" ]; then
    say "**Missing: $nfiles of $shards shards reported.**"
    bad=1
  fi

  # The release shards of each kind must tile the asked range: each starts where the one before
  # ended, the first at the asked start, the last at the asked end, the sizes adding up.
  local item kk kf kn kind_name
  for item in ${PROOF_ASKED:-}; do
    IFS=: read -r kk kf kn <<<"$item"
    [[ $kf =~ ^[0-9]+$ ]] && [[ $kn =~ ^[0-9]+$ ]] || fail "PROOF_ASKED is odd: '$item'"
    case "$kk" in random | floors) kind_name=$kk ;; *) kind_name="tangled-$kk" ;; esac
    # shellcheck disable=SC2086
    if ! cat $files /dev/null | awk -F'\t' -v kind="$kind_name" '$2 == kind && $3 == "release" { print $4, $5 }' | sort -n | awk -v f="$kf" -v n="$kn" '
        BEGIN { next_ = f }
        { if ($1 != next_) bad = 1; next_ = $1 + $2; sum += $2 }
        END { exit (bad || sum != n || next_ != f + n) ? 1 : 0 }'; then
      say "**The $kind_name release shards do not cover seeds $kf to $((kf + kn - 1)) exactly once.**"
      bad=1
    fi
  done

  local r_ran f_ran t_loose t_dense t_tight dbg_ran reach_yes reach_all
  # shellcheck disable=SC2086
  r_ran=$(kind_ran "$files" random release)
  f_ran=$(kind_ran "$files" floors release)
  t_loose=$(kind_ran "$files" tangled-loose release)
  t_dense=$(kind_ran "$files" tangled-dense release)
  t_tight=$(kind_ran "$files" tangled-tight release)
  # shellcheck disable=SC2086
  dbg_ran=$(cat $files /dev/null | awk -F'\t' '$3 == "debug" {s += $7} END {print s + 0}')
  # shellcheck disable=SC2086
  reach_all=$(cat $files /dev/null | awk -F'\t' '($2 == "random" || $2 == "floors") && $3 == "release"' | wc -l | tr -d ' ')
  # shellcheck disable=SC2086
  reach_yes=$(cat $files /dev/null | awk -F'\t' '($2 == "random" || $2 == "floors") && $3 == "release" && $11 ~ /check ran/' | wc -l | tr -d ' ')
  say "**Camps that really ran:**"
  say ""
  say "- Ordinary random: $r_ran."
  say "- Tangled: $t_loose loose, $t_dense dense, $t_tight tight."
  say "- With a week imported over them (the floor): $f_ran."
  local rec_line
  # shellcheck disable=SC2086
  rec_line=$(cat $files /dev/null | awk -F'\t' '$2 == "recorded" {print $11}' | head -n 1)
  say "- Recorded weeks: ${rec_line:-not asked}."
  say "- Debug repeats: $dbg_ran more camps (the same seeds again in a debug build, not new ones)."
  if [ "$reach_all" -gt 0 ]; then
    if [ "$reach_yes" -eq "$reach_all" ]; then
      say "- The check that every kind of odd camp was reached ran in all $reach_all ordinary and imported-week shards."
    else
      say "- **The check that every kind of odd camp was reached did NOT run in $((reach_all - reach_yes)) of $reach_all ordinary and imported-week shards** (it needs 1,000 seeds or more in one shard)."
    fi
  fi
  say ""

  # The deliberate mistakes.
  local mfile="$dir/mutants.tsv"
  if [ -f "$mfile" ]; then
    local mt mc ms mn mo
    mt=$(wc -l <"$mfile" | tr -d ' ')
    mc=$(awk -F'\t' '$2 == "CAUGHT"' "$mfile" | wc -l | tr -d ' ')
    ms=$(awk -F'\t' '$2 == "SURVIVED"' "$mfile" | wc -l | tr -d ' ')
    mn=$(awk -F'\t' '$2 == "CHANGES NOTHING"' "$mfile" | wc -l | tr -d ' ')
    mo=$((mt - mc - ms - mn))
    say "**Deliberate mistakes: $mc caught, $ms survived, $mn known to change nothing, $mo other (did not apply, did not compile or no verdict), of $mt patches.**"
    if [ -f "$dir/mutants-info.txt" ]; then
      say ""
      sed -n 's/^reach=/- /p; s/^tangled=/- /p' "$dir/mutants-info.txt" | while IFS= read -r line; do say "$line"; done
    fi
    say ""
  fi

  if [ "${RESULT_DIFF:-success}" != success ] && [ "${RESULT_DIFF:-success}" != skipped ]; then
    say "**A shard of camps did not succeed (${RESULT_DIFF}).**"
    bad=1
  fi
  case "${RESULT_MUTANTS:-skipped}" in success | skipped) ;; *)
    say "**The deliberate-mistakes job did not succeed (${RESULT_MUTANTS}).**"
    bad=1
    ;;
  esac
  # The seats visits, whose own four jobs say what they ran. What came of them is the jobs' word, never
  # the number asked: that can be empty when they ran.
  local boards=${SEAT_BOARDS:-0} came=${RESULT_BOARDS:-skipped}
  if [ "$came" != success ] && { [ "$came" != skipped ] || [ "$boards" != 0 ]; }; then
    say "**The elective seats visits did not succeed ($came).**"
    say ""
    bad=1
  elif [ "$boards" != 0 ]; then
    say "**Elective seats: $((4 * boards)) made-up runs and as many visits, the screen before and now the same.**"
    say ""
  elif [ "$shards" -eq 0 ] && [ ! -f "$mfile" ]; then
    say "**Nothing ran.**"
    bad=1
  fi
  [ "$bad" -eq 0 ] || fail "the proof is not complete: see the summary"
  if [ "$shards" -gt 0 ]; then
    say "Every shard reported, ran at least one camp, and the seed ranges are covered exactly once."
  fi
}

case "${1:-}" in
  plan) cmd_plan ;;
  diff) shift && cmd_diff "$@" ;;
  mutants) shift && cmd_mutants "$@" ;;
  report) shift && cmd_report "$@" ;;
  *) fail "usage: engine-proof.sh plan | diff | mutants | report" ;;
esac
