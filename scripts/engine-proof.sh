#!/usr/bin/env bash
# The long proofs of the Rust core, old build against new, in pieces: the same script runs on
# GitHub's Linux runners (.github/workflows/engine-proof.yml) and by hand (skills/engine-proof).
#
#   engine-proof.sh plan                          work out the shards, print the job matrix
#   engine-proof.sh diff ID KIND PROFILE FROM N   one comparison shard (KIND random, tangled or recorded)
#   engine-proof.sh mutants PATCH_DIR TEST_FILTER deliberate mistakes: caught, survived, or not tried
#   engine-proof.sh report DIR                    check the shards' count files, state the totals
#
# Every setting arrives as an environment variable, never pasted into a command. A run that
# compared no camp, or a test filter that matched no test, fails: silence is never a pass.
# Shared Mac: take the heavy-job lock around each run (CLAUDE.md names it) (the default is 2 cargo jobs).
set -euo pipefail
set -m # background jobs get their own process group, so a time limit can stop cargo's children too

CODE="${PROOF_CODE:-$(cd "$(dirname "$0")/.." && pwd)}"
WORK="${PROOF_WORK:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/engine-proof}"
OUT="${PROOF_OUT:-$WORK/out}"
JOBS="${PROOF_JOBS:-2}"
THREADS="${PROOF_TEST_THREADS:-2}"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$WORK/target}"
export CARGO_TERM_COLOR=never

# The three tests, by exact name.
RANDOM_TEST="week_differential::random_weeks_are_the_same_on_both"
TANGLED_TEST="week_differential::tangled::tangled_weeks_are_the_same_on_both"
RECORDED_TEST="week_differential::every_recorded_week_is_the_same_on_both"
MAX_SEED=4000000000

fail() {
  echo "engine-proof: $*" >&2
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::error::engine-proof: $*"; fi
  exit 1
}

say() { printf '%s\n' "$*" >>"${GITHUB_STEP_SUMMARY:-/dev/stdout}"; }

# uint NAME VALUE MIN MAX: a plain whole number in range.
uint() {
  [[ $2 =~ ^[0-9]{1,10}$ ]] || fail "$1 must be a whole number, got '$2'"
  [ "$2" -ge "$3" ] && [ "$2" -le "$4" ] || fail "$1 must be from $3 to $4, got '$2'"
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

# ── plan ───────────────────────────────────────────────────────────────────

ITEMS=""
SHARDS=0

add_item() { # id name kind profile from count
  local one
  one=$(printf '{"id":"%s","name":"%s","kind":"%s","profile":"%s","from":%s,"count":%s}' "$1" "$2" "$3" "$4" "$5" "$6")
  ITEMS="${ITEMS:+$ITEMS,}$one"
  SHARDS=$((SHARDS + 1))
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

cmd_plan() {
  local dseeds=${DIFF_SEEDS:-0} dfrom=${DIFF_FROM:-1} full=${DIFF_FULL:-1} dshards=${DIFF_SHARDS:-4}
  local tseeds=${TANGLED_SEEDS:-0} tfrom=${TANGLED_FROM:-1} tshards=${TANGLED_SHARDS:-4}
  local dbg=${DEBUG_SEEDS:-30} n
  uint DIFF_SEEDS "$dseeds" 0 "$MAX_SEED"
  uint DIFF_FROM "$dfrom" 1 "$MAX_SEED"
  uint DIFF_SHARDS "$dshards" 1 32
  uint TANGLED_SEEDS "$tseeds" 0 "$MAX_SEED"
  uint TANGLED_FROM "$tfrom" 1 "$MAX_SEED"
  uint TANGLED_SHARDS "$tshards" 1 32
  uint DEBUG_SEEDS "$dbg" 0 100000
  [ "$full" = 0 ] || [ "$full" = 1 ] || fail "DIFF_FULL must be 0 or 1, got '$full'"
  [ $((dfrom + dseeds)) -le "$MAX_SEED" ] || fail "DIFF_FROM + DIFF_SEEDS is past seed $MAX_SEED"
  [ $((tfrom + tseeds)) -le "$MAX_SEED" ] || fail "TANGLED_FROM + TANGLED_SEEDS is past seed $MAX_SEED"
  [ $((dseeds + tseeds)) -gt 0 ] || fail "no camps asked for: DIFF_SEEDS and TANGLED_SEEDS are both 0"

  if [ "$dseeds" -gt 0 ]; then
    split_range random ordinary "$dfrom" "$dseeds" "$dshards"
    add_item recorded "every recorded week, DIFF_FULL=$full, release" recorded release 0 0
    n=$dbg
    if [ "$n" -gt "$dseeds" ]; then n=$dseeds; fi
    if [ "$n" -gt 0 ]; then add_item random-debug "ordinary seeds $dfrom-$((dfrom + n - 1)) again, debug" random debug "$dfrom" "$n"; fi
  fi
  if [ "$tseeds" -gt 0 ]; then
    split_range tangled tangled "$tfrom" "$tseeds" "$tshards"
    n=$dbg
    if [ "$n" -gt "$tseeds" ]; then n=$tseeds; fi
    if [ "$n" -gt 0 ]; then add_item tangled-debug "tangled seeds $tfrom-$((tfrom + n - 1)) again, debug" tangled debug "$tfrom" "$n"; fi
  fi

  local matrix="{\"include\":[$ITEMS]}"
  echo "$matrix"
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    {
      echo "matrix=$matrix"
      echo "shards=$SHARDS"
      echo "diff_seeds=$dseeds"
      echo "diff_from=$dfrom"
      echo "tangled_seeds=$tseeds"
      echo "tangled_from=$tfrom"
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
  local test expected="n/a" found
  local envs=(-u DIFF_SEEDS -u DIFF_FROM -u DIFF_FULL -u TANGLED_SEEDS -u TANGLED_FROM)
  case "$kind" in
    random)
      [ "$count" -ge 1 ] || fail "a random shard needs at least one camp"
      test=$RANDOM_TEST
      # The seeds in FOUND are always compared on top of the range (week_differential.rs).
      found=$(sed -n 's/.*const FOUND: \[u32; \([0-9][0-9]*\)\].*/\1/p' "$CODE/core/engine/src/week_differential.rs" | head -n 1)
      [[ $found =~ ^[0-9]+$ ]] || fail "could not read the size of FOUND in week_differential.rs"
      expected=$((count + found))
      envs+=("DIFF_SEEDS=$count" "DIFF_FROM=$from")
      ;;
    tangled)
      [ "$count" -ge 1 ] || fail "a tangled shard needs at least one camp (0 would run the default 12,000)"
      test=$TANGLED_TEST
      expected=$count
      envs+=("TANGLED_SEEDS=$count" "TANGLED_FROM=$from")
      ;;
    recorded)
      test=$RECORDED_TEST
      envs+=("DIFF_FULL=${DIFF_FULL:-1}")
      ;;
    *) fail "KIND must be random, tangled or recorded, got '$kind'" ;;
  esac

  mkdir -p "$OUT/logs"
  local log="$OUT/logs/$id.log" t0 build_s run_s status="OK" rc ran=0 note=""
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
      random) ran=$({ grep -E '^[[:space:]]*"ids [A-Za-z]+": [0-9]+,?$' "$log" || true; } | sed -E 's/.*: ([0-9]+),?$/\1/' | awk '{s += $1} END {print s + 0}') ;;
      tangled) ran=$({ grep -E '^[0-9]+ compared, [0-9]+ differ$' "$log" || true; } | tail -n 1 | sed -E 's/^([0-9]+) compared.*/\1/') ;;
      recorded)
        ran=$({ grep -E '^[0-9]+ compared, [0-9]+ left for DIFF_FULL$' "$log" || true; } | tail -n 1 | sed -E 's/^([0-9]+) compared.*/\1/')
        if [ "${DIFF_FULL:-1}" = 1 ] && ! grep -qE '^[0-9]+ compared, 0 left for DIFF_FULL$' "$log"; then
          note="DIFF_FULL=1 but some recorded weeks were left out"
        fi
        ;;
    esac
    ran=${ran:-0}
    if [ "$rc" -ne 0 ] || [ "$failed" -ne 0 ]; then
      status="FAILED: the comparison found a difference or the test failed"
    elif [ "$passed" -ne 1 ]; then
      status="FAILED: the test filter matched $passed tests, not exactly 1"
    elif [ "$ran" -eq 0 ]; then
      status="FAILED: zero camps ran"
    elif [ "$expected" != "n/a" ] && [ "$ran" -ne "$expected" ]; then
      status="FAILED: $ran camps ran, $expected expected"
    elif [ -n "$note" ]; then
      status="FAILED: $note"
    fi
  fi

  mkdir -p "$OUT"
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$id" "$kind" "$profile" "$from" "$count" "$expected" "$ran" "$build_s" "$run_s" "$status" >"$OUT/count-$id.tsv"
  say "### $id ($kind, $profile)"
  say ""
  say "Seeds from $from, $count asked. Camps that really ran: **$ran** (expected $expected). Build ${build_s}s, run ${run_s}s. Result: **$status**."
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

# fresh_copy: the chosen commit's files and nothing else, in a place of their own.
fresh_copy() {
  rm -rf "$WORK/clean"
  mkdir -p "$WORK/clean"
  git -C "$CODE" archive --format=tar HEAD | tar -x -C "$WORK/clean"
  git -C "$WORK/clean" init -q # so git apply reads paths from this copy's root, whatever lies above
}

clean_text() { tr -d '|`\r' | tr '\n\t' '  ' | cut -c1-140; }

cmd_mutants() {
  [ $# -eq 2 ] || fail "usage: mutants PATCH_DIR TEST_FILTER"
  local patch_dir=$1 filter=$2
  [[ $patch_dir =~ ^[A-Za-z0-9_./-]+$ ]] || fail "PATCH_DIR has odd characters: '$patch_dir'"
  case "/$patch_dir/" in */../* | //*) fail "PATCH_DIR must stay inside the repository: '$patch_dir'" ;; esac
  [ -d "$CODE/$patch_dir" ] || fail "no folder $patch_dir in the chosen branch"
  [[ $filter =~ ^[A-Za-z0-9_:]+$ ]] || fail "TEST_FILTER must be a test name or part of one (letters, digits, _ and ::), got '$filter'"
  local seeds=${MUTANT_SEEDS:-200} minutes=${MUTANT_MINUTES:-20}
  uint MUTANT_SEEDS "$seeds" 1 100000
  uint MUTANT_MINUTES "$minutes" 1 300

  local patches
  patches=$(cd "$CODE" && find "$patch_dir" -maxdepth 1 -type f \( -name '*.patch' -o -name '*.diff' \) | sort)
  [ -n "$patches" ] || fail "no .patch or .diff file in $patch_dir: zero mistakes tried"

  mkdir -p "$OUT/logs"
  local envs=(-u DIFF_FULL "DIFF_SEEDS=$seeds" DIFF_FROM=1 "TANGLED_SEEDS=$seeds" TANGLED_FROM=1)
  local limit=$((minutes * 60))
  local rows="$OUT/mutants.tsv" p name log t0 build_s run_s result detail passed failed
  : >"$rows"

  # The clean copy first: a filter that matches nothing, or tests that fail without any mistake,
  # would make every verdict below meaningless.
  echo "::group::the clean copy, no mistake"
  fresh_copy
  cd "$WORK/clean/core"
  cargo test --locked -j "$JOBS" -p engine --lib --no-run || fail "the clean copy does not build"
  set +e
  env "${envs[@]}" cargo test --locked -j "$JOBS" -p engine --lib -- "$filter" --test-threads="$THREADS" 2>&1 | tee "$OUT/logs/mutants-clean.log"
  local rc=${PIPESTATUS[0]}
  set -e
  echo "::endgroup::"
  read -r passed failed <<<"$(sum_results "$OUT/logs/mutants-clean.log")"
  [ "$rc" -eq 0 ] && [ "$failed" -eq 0 ] || fail "the tests fail on the clean copy, so no verdict means anything"
  [ "$passed" -ge 1 ] || fail "the test filter '$filter' matched no test"
  local clean_tests=$passed

  for p in $patches; do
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
      cd "$WORK/clean/core"
      t0=$SECONDS
      if cargo test --locked -j "$JOBS" -p engine --lib --no-run >"$log" 2>&1; then
        build_s=$((SECONDS - t0))
        t0=$SECONDS
        run_limited "$limit" "$log" env "${envs[@]}" cargo test --locked -j "$JOBS" -p engine --lib -- "$filter" --test-threads="$THREADS"
        run_s=$((SECONDS - t0))
        read -r passed failed <<<"$(sum_results "$log")"
        if [ "$LIMIT_HIT" -eq 1 ]; then
          result="NO VERDICT (not caught)"
          detail="timed out after $minutes minutes"
        elif [ "$failed" -gt 0 ]; then
          result="CAUGHT"
          detail="$failed test failed: $({ grep -m1 -E '^test .* FAILED$' "$log" || true; } | sed -E 's/^test (.*) \.\.\. FAILED$/\1/' | clean_text)"
        elif [ "$LIMIT_RC" -ne 0 ]; then
          result="NO VERDICT (not caught)"
          detail="the run stopped (exit $LIMIT_RC) without a failing test"
        elif [ "$passed" -lt 1 ]; then
          result="NO VERDICT (not caught)"
          detail="the filter matched no test with this mistake in"
        else
          result="SURVIVED"
          detail="all $passed tests passed"
        fi
      else
        build_s=$((SECONDS - t0))
        result="DID NOT COMPILE"
        detail=$({ grep -m1 -E '^error' "$log" || true; } | clean_text)
      fi
    fi
    echo "$name: $result"
    echo "::endgroup::"
    printf '%s\t%s\t%s\t%s\t%s\n' "$name" "$result" "${build_s}s build, ${run_s}s run" "$detail" "$p" >>"$rows"
  done
  rm -rf "$WORK/clean"

  local caught survived untried
  caught=$({ grep -c -P '\tCAUGHT\t' "$rows" 2>/dev/null || grep -c -E "$(printf '\t')CAUGHT$(printf '\t')" "$rows" || true; } | head -n 1)
  survived=$({ grep -c -E "$(printf '\t')SURVIVED$(printf '\t')" "$rows" || true; } | head -n 1)
  untried=$(($(wc -l <"$rows") - caught - survived))
  say "### Deliberate mistakes"
  say ""
  say "Tests: \`$filter\` ($clean_tests pass on the clean copy), $seeds camps of each differential, debug build."
  say "**$caught caught, $survived survived, $untried not tried or no verdict** of $(wc -l <"$rows" | tr -d ' ') patches. Only CAUGHT counts as caught."
  say ""
  say "| Patch | Result | Time | Detail |"
  say "|---|---|---|---|"
  while IFS=$'\t' read -r name result time detail _; do
    say "| $name | **$result** | $time | $detail |"
  done <"$rows"
  say ""
  if [ "$untried" -gt 0 ] && [ -n "${GITHUB_ACTIONS:-}" ]; then
    echo "::warning::engine-proof: $untried patch(es) could not be tried; see the table in the job summary"
  fi
  return 0
}

# ── report ─────────────────────────────────────────────────────────────────

cmd_report() {
  [ $# -eq 1 ] || fail "usage: report DIR"
  local dir=$1 shards=${PROOF_SHARDS:-} bad=0 files f
  local dseeds=${DIFF_SEEDS:-0} dfrom=${DIFF_FROM:-1} tseeds=${TANGLED_SEEDS:-0} tfrom=${TANGLED_FROM:-1}
  uint PROOF_SHARDS "$shards" 1 1000
  files=$(find "$dir" -name 'count-*.tsv' -type f | sort)
  say "## Engine proof"
  say ""
  say "| Shard | Build | Seeds from | Asked | Camps that ran | Time (build + run) | Result |"
  say "|---|---|---|---|---|---|---|"
  local id kind profile from count expected ran bs rs status
  for f in $files; do
    IFS=$'\t' read -r id kind profile from count expected ran bs rs status <"$f"
    say "| $id | $profile | $from | $count | $ran (expected $expected) | ${bs}s + ${rs}s | $status |"
    [ "$status" = OK ] || bad=1
  done
  say ""

  local nfiles
  nfiles=$(printf '%s\n' "$files" | grep -c . || true)
  if [ "$nfiles" -ne "$shards" ]; then
    say "**Missing: $nfiles of $shards shards reported.**"
    bad=1
  fi

  # The release shards of each kind must tile the asked range: each starts where the one before
  # ended, the first at the asked start, the last at the asked end, the sizes adding up.
  local kinds="random:$dfrom:$dseeds tangled:$tfrom:$tseeds" k kk kf kn
  for k in $kinds; do
    IFS=: read -r kk kf kn <<<"$k"
    # shellcheck disable=SC2086
    if { [ -z "$files" ] && [ "$kn" -eq 0 ]; } || ! cat $files /dev/null | awk -F'\t' -v kind="$kk" -v f="$kf" -v n="$kn" '
        $2 == kind && $3 == "release" { print $4, $5 }' | sort -n | awk -v f="$kf" -v n="$kn" '
        BEGIN { next_ = f }
        { if ($1 != next_) bad = 1; next_ = $1 + $2; sum += $2 }
        END { exit (bad || sum != n || next_ != f + n) ? 1 : 0 }'; then
      if [ "$kn" -gt 0 ]; then
        say "**The $kk release shards do not cover seeds $kf to $((kf + kn - 1)) exactly once.**"
        bad=1
      fi
    fi
  done

  local r_ran t_ran rec_ran dbg_ran found_ran
  # shellcheck disable=SC2086
  r_ran=$(cat $files /dev/null | awk -F'\t' '$2 == "random" && $3 == "release" {s += $7; c += $5} END {print s + 0, c + 0}')
  # shellcheck disable=SC2086
  t_ran=$(cat $files /dev/null | awk -F'\t' '$2 == "tangled" && $3 == "release" {s += $7} END {print s + 0}')
  # shellcheck disable=SC2086
  rec_ran=$(cat $files /dev/null | awk -F'\t' '$2 == "recorded" {s += $7} END {print s + 0}')
  # shellcheck disable=SC2086
  dbg_ran=$(cat $files /dev/null | awk -F'\t' '$3 == "debug" {s += $7} END {print s + 0}')
  found_ran=$((${r_ran% *} - ${r_ran#* }))
  say "**Camps that really ran:** ${r_ran% *} ordinary random (the asked ${r_ran#* } seeds, plus $found_ran fixed earlier-found camps compared again in every shard), $t_ran tangled, $rec_ran recorded weeks, and $dbg_ran more in the debug repeats (the same seeds again, not new ones)."
  say ""

  if [ "${RESULT_DIFF:-success}" != success ]; then
    say "**A comparison shard did not succeed (${RESULT_DIFF}).**"
    bad=1
  fi
  case "${RESULT_MUTANTS:-skipped}" in success | skipped) ;; *)
    say "**The deliberate-mistakes job did not succeed (${RESULT_MUTANTS}).**"
    bad=1
    ;;
  esac
  [ "$bad" -eq 0 ] || fail "the proof is not complete: see the summary"
  say "Every shard reported, ran at least one camp, and the seed ranges are covered exactly once."
}

case "${1:-}" in
  plan) cmd_plan ;;
  diff) shift && cmd_diff "$@" ;;
  mutants) shift && cmd_mutants "$@" ;;
  report) shift && cmd_report "$@" ;;
  *) fail "usage: engine-proof.sh plan | diff | mutants | report" ;;
esac
