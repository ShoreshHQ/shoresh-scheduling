#!/usr/bin/env bash
# Waits for GitHub's checks, so nobody has to keep asking. Run it in the background: its end wakes you.
#   wait-for-run.sh RUN_ID               until that one run has finished
#   wait-for-run.sh PR_NUMBER FULL_SHA   until every check on that exact commit has finished
#   wait-for-run.sh --pr PR_NUMBER       until every check on the PR's newest commit has finished,
#                                        following a newer push instead of stopping (never exit 3)
# Prints only what failed, else one line. Exit 0: all passed; 1: something failed or was cancelled
# (a skipped check is fine only when the others passed and at least one did);
# 2: wrong arguments; 3: the commit is no longer the PR's newest; 4: nothing moved for 3 hours
# (time awake: a Mac asleep between two looks adds one look). For a commit, "all passed" also needs
# the checks named in WAIT_REQUIRED_CHECKS (names joined by |; default the CI summary and the org
# check) to be there and finished: one finished check with the rest not created yet keeps waiting.
# One question to GitHub per look, a look every 60 seconds at most: 60 questions an hour.
# A refused or broken answer (rate limit 403, 5xx, no network) is never a result: it waits for the
# limit to reset (`gh api rate_limit` costs nothing) or a minute, and asks again.
set -uo pipefail
FOLLOW=""
# The repository this script sits in, from its git remote (WAIT_REPO says otherwise).
REPO="${WAIT_REPO:-$(git -C "$(dirname "$0")" remote get-url origin 2>/dev/null | sed -E 's#\.git$##; s#^.*[:/]([^/:]+/[^/:]+)$#\1#')}"
[ -n "$REPO" ] || { echo "No repository found from the git remote: set WAIT_REPO=owner/name" >&2; exit 2; }
POLL="${WAIT_POLL_SECS:-60}"      # tests shorten these two
STALL="${WAIT_STALL_SECS:-10800}"
GAP="${WAIT_GAP_SECS:-125}"       # no look counts for more than this: the Mac may have slept
REQUIRED="${WAIT_REQUIRED_CHECKS-LWC Jest and Code Analyzer|Scratch org deploy and Apex tests}"
SEP=$'\037'

usage() { sed -n '3,6s/^# *//p' "$0" >&2; exit 2; }
case $# in
  1) [[ $1 =~ ^[0-9]+$ ]] || usage; MODE=run; RUN=$1 ;;
  2) if [ "$1" = --pr ]; then
       [[ $2 =~ ^[0-9]+$ ]] || usage; MODE=commit; PR=$2; SHA=""; FOLLOW=1
     else
       [[ $1 =~ ^[0-9]+$ ]] && [[ $2 =~ ^[0-9a-f]{40}$ ]] || usage; MODE=commit; PR=$1; SHA=$2
     fi ;;
  *) usage ;;
esac
ERRF=$(mktemp) || exit 1
trap 'rm -f "${ERRF:?}"' EXIT

# Sets DATA, one line per run, job or check with its fields joined by $SEP, from ONE question.
# Fails, setting nothing, when GitHub didn't give an answer that can be read.
fetch() {
  if [ "$MODE" = run ]; then
    DATA=$(gh run view "$RUN" --repo "$REPO" --json status,conclusion,name,jobs --jq '
      ([ "run", .status, (.conclusion // "-"), .name ] | join("\u001f")),
      (.jobs[] | [ "job", .name, .status, (.conclusion // "-"), (.url // "-"),
                   ((.steps | length) | tostring),
                   ([.steps[] | select(.conclusion == "failure")][0].name // "-") ] | join("\u001f"))' 2>"$ERRF") || return 1
    case $DATA in "run$SEP"*) ;; *) echo "unreadable answer: ${DATA:0:80}" >"$ERRF"; return 1 ;; esac
  else
    # The PR's newest commit and the checks on it, in one question (the checks are for the PR's
    # newest commit, which is the one asked about unless the first line says otherwise).
    DATA=$(gh pr view "$PR" --repo "$REPO" --json headRefOid,statusCheckRollup --jq '
      ([ "head", .headRefOid ] | join("\u001f")),
      (.statusCheckRollup[] |
        if .__typename == "StatusContext"
        then [ .context, (if .state == "PENDING" or .state == "EXPECTED" then "in_progress" else "completed" end),
               (.state | ascii_downcase), (.targetUrl // "-") ]
        else [ .name, (.status | ascii_downcase), ((.conclusion // "-") | ascii_downcase), (.detailsUrl // "-") ]
        end | join("\u001f"))' 2>"$ERRF") || return 1
    case $DATA in "head$SEP"*) ;; *) echo "unreadable answer: ${DATA:0:80}" >"$ERRF"; return 1 ;; esac
  fi
}

# After a refused or broken answer: how long to wait before asking again. A spent rate limit
# waits for its reset (asking about the limit costs nothing); anything else, the usual minute.
pause_after_failure() {
  local reset now
  if grep -qiE 'rate limit|HTTP 403|HTTP 429' "$ERRF" 2>/dev/null; then
    reset=$(gh api rate_limit --jq '[.resources[] | select(.remaining == 0) | .reset] | max // empty' 2>/dev/null || true)
    now=$(date +%s)
    if [[ $reset =~ ^[0-9]+$ ]] && [ "$reset" -gt "$now" ]; then
      PAUSE=$((reset - now + 1))
      [ "$PAUSE" -gt 3700 ] && PAUSE=3700
      return
    fi
  fi
  PAUSE=$POLL
}

# Decides from DATA once everything has finished (and exits), else returns.
judge() {
  local kind a b c d e f total=0 pending=0 ok=0 skipped=0 bad=0 report="" extra="" short seen=$'\n'
  local req missing=""
  short=${SHA:-$RUN}
  short=${short:0:9}
  if [ "$MODE" = run ]; then
    local rstatus="" rconc="" rname=""
    while IFS=$SEP read -r kind a b c d e f; do
      case $kind in
        run) rstatus=$a rconc=$b rname=$c ;;
        job)
          case $c in
            success | skipped | neutral | -) ;;
            *)
              bad=$((bad + 1))
              report="$report$a: $c"
              [ "$f" != - ] && report="$report, step \"$f\""
              [ "$e" = 0 ] && report="$report (no steps ran)"
              report="$report $d"$'\n'
              ;;
          esac
          ;;
      esac
    done <<<"$DATA"
    [ "$rstatus" = completed ] || return 0
    case $rconc in
      success) echo "Run $RUN ($rname) passed."; exit 0 ;;
      skipped) echo "Run $RUN ($rname) was skipped: nothing passed." >&2; exit 1 ;;
    esac
    echo "Run $RUN ($rname): $rconc" >&2
    printf '%s' "$report" >&2
    exit 1
  fi
  while IFS=$SEP read -r a b c d; do
    [ -n "$a" ] && [ "$a" != head ] || continue
    total=$((total + 1))
    seen="$seen$a"$'\n'
    if [ "$b" != completed ]; then pending=$((pending + 1)); continue; fi
    case $c in
      success | neutral) ok=$((ok + 1)) ;;
      skipped) skipped=$((skipped + 1)) ;;
      *) bad=$((bad + 1)); report="$report$a: $c $d"$'\n' ;;
    esac
  done <<<"$DATA"
  # The checks that must exist before "all passed" means anything: a commit's summary may not be
  # created yet when its first check has finished.
  if [ -n "$REQUIRED" ]; then
    while IFS= read -r req; do
      [ -n "$req" ] || continue
      case "$seen" in *$'\n'"$req"$'\n'*) ;; *) missing="$missing${missing:+, }$req" ;; esac
    done <<<"${REQUIRED//|/$'\n'}"
  fi
  MISSING=$missing
  if [ "$total" -eq 0 ] && [ -z "$said" ]; then
    echo "No checks on $short yet: waiting for them." >&2
    said=1
  elif [ -n "$missing" ] && [ "$total" -gt 0 ] && [ -z "$said" ]; then
    echo "Checks not there yet on $short: $missing. Waiting for them." >&2
    said=1
  fi
  [ "$total" -gt 0 ] && [ "$pending" -eq 0 ] || return 0
  # A failure stands whatever else is yet to come; "passed" waits for everything required.
  if [ "$bad" -eq 0 ] && [ -n "$missing" ]; then return 0; fi
  if [ "$bad" -gt 0 ]; then
    echo "$bad of $total checks on $short did not pass:" >&2
    printf '%s' "$report" >&2
    exit 1
  fi
  if [ "$ok" -eq 0 ]; then
    echo "Nothing passed on $short: all $skipped checks were skipped." >&2
    exit 1
  fi
  [ "$skipped" -gt 0 ] && extra=" ($skipped skipped)"
  echo "All $ok checks passed on $short$extra."
  exit 0
}

# Time awake: each look adds the time since the last, but never more than GAP.
awake=0 prev=$SECONDS
tick() {
  local gap=$((SECONDS - prev))
  prev=$SECONDS
  [ "$gap" -le "$GAP" ] || gap=$GAP
  awake=$((awake + gap))
}
last_sig="" last_move=0 PAUSE=$POLL said="" MISSING=""
while :; do
  tick
  if fetch; then
    PAUSE=$POLL
    if [ "$MODE" = commit ]; then
      HEAD=${DATA%%$'\n'*}
      HEAD=${HEAD#head$SEP}
      if [ -z "$SHA" ]; then
        SHA=$HEAD
      elif [ "$HEAD" != "$SHA" ]; then
        if [ -n "$FOLLOW" ]; then
          echo "PR $PR is now at $HEAD: waiting for that commit instead." >&2
          SHA=$HEAD said=""
        else
          echo "Not the newest: PR $PR is now at $HEAD, not $SHA. Wait for that commit instead." >&2
          exit 3
        fi
      fi
    fi
    sig=$(printf '%s' "$DATA" | cksum)
    if [ "$sig" != "$last_sig" ]; then last_sig=$sig; last_move=$awake; fi
    judge
  else
    pause_after_failure
  fi
  if [ $((awake - last_move)) -ge "$STALL" ]; then
    echo "Nothing has moved for $(((awake - last_move) / 60)) minutes${MISSING:+ (still not there: $MISSING)}: giving up waiting. Look at the run by hand." >&2
    exit 4
  fi
  sleep "$PAUSE"
done
