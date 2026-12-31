#!/usr/bin/env bash
# The shared Mac's one-heavy-job lock.
#   heavy-lock.sh run NAME "what for" [--minutes N] -- command...
#       Waits in line, runs that one command, lets go when it ends, however it ends, and exits with
#       its code. Run it in the background. Exit 1 or 2: refused; 3: the holder looks gone or stuck
#       (nothing is cleared: tell the coordinator, don't retry); 130+: stopped.
#   Turns: a job of 3 minutes or less goes first; a longer one is next once it has been in line 20
#   minutes with no longer job finishing in that time.
#   A job over its time (its N, or else 15 minutes with others waiting) is reported, never stopped:
#   split a longer job, or give its minutes. NAME is one word, yours alone: your worktree's name.
#   heavy-lock.sh mine [command...]
#       Refuses, saying how, unless this process is inside the current turn (test runners ask; CI is
#       never refused). heavy-lock.sh waiting: exit 0 when somebody is in line.
#   Older, still answered for `ready` and other worktrees' copies: wait, take, release.
set -euo pipefail
LOCK="${HEAVY_LOCK:-/tmp/shoresh-heavy}"
QUEUE="$LOCK.queue"                 # one ticket file per waiter, named by arrival: seconds-count
POLL="${HEAVY_POLL:-2}"             # seconds between looks at the lock (tests shorten it)
STALE="${HEAVY_STALE_SECS:-2700}"   # 45 minutes with the same holder: look at whether its job lives
LIMIT="${HEAVY_LIMIT_SECS:-7200}"   # 2 hours: even a holder that looks alive is reported then
NONAME="${HEAVY_NONAME_SECS:-60}"   # a lock folder with no owner name this long is reported
GAP="${HEAVY_GAP_SECS:-30}"         # no look counts for more than this: the Mac may have slept
WHO="$LOCK.who"                     # what took the lock, for telling whether its job lives
TIME="$LOCK.time"                   # the holder's line, the minutes it said, and "run" when `run` has it
MINUTE="${HEAVY_MINUTE_SECS:-60}"
PASSED="${HEAVY_PASSED_SECS:-1200}" # in line 20 minutes: no later job goes first
KILLWAIT="${HEAVY_KILL_SECS:-10}"   # a stopped job that hasn't ended by then is killed
usage() { sed -n '2,/^set /s/^# \{0,1\}//p' "$0" >&2; exit 2; }
say() { echo "$@" >&2 || true; }    # a closed terminal must not end the script before its job
holder() { cat "$LOCK.owner" 2>/dev/null || echo "someone who left no name"; }
started() { ps -o lstart= -p "$1" 2>/dev/null | sed 's/^ *//; s/ *$//' || true; }

# The first process above this one that is not a shell: the session that ran take or wait, which
# lives as long as the job it started. Prints "pid|start", or nothing when none can be found.
agent_process() {
  local p=$PPID i=0 comm base
  while [[ $p =~ ^[0-9]+$ ]] && [ "$p" -gt 1 ] && [ "$i" -lt 12 ]; do
    comm=$(ps -o comm= -p "$p" 2>/dev/null | sed 's/^ *//' || true)
    [ -n "$comm" ] || return 0
    base=${comm##*/}
    base=${base#-}
    case " bash zsh sh dash ksh fish tcsh csh env sudo " in
      *" $base "*) ;;
      *) echo "$p|$(started "$p")"; return 0 ;;
    esac
    p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ' || true)
    i=$((i + 1))
  done
}
# Written beside the owner line by take and wait: that line, then the process above.
record_who() { { echo "$1"; agent_process; } >"$WHO" 2>/dev/null || true; }

# A ticket's process is alive when its id answers and still started when the ticket says
# (an id reused by another program doesn't keep a dead waiter's place).
alive() {
  [[ $1 =~ ^[0-9]+$ ]] && kill -0 "$1" 2>/dev/null || return 1
  local now
  now=$(started "$1")
  [ -z "$2" ] || [ -z "$now" ] || [ "$2" = "$now" ]
}

run_holds() { [ "$(sed -n 1p "$TIME" 2>/dev/null)" = "$1" ] && [ "$(sed -n 3p "$TIME" 2>/dev/null)" = run ]; }
# The minutes the holder of line $1 has: what it said, else 15.
minutes_of() {
  local m=""
  [ "$(sed -n 1p "$TIME" 2>/dev/null)" != "$1" ] || m=$(sed -n 2p "$TIME")
  echo "${m:-15}"
}

# alive, gone, or unknown (the lock was taken by a copy of this script that records nothing, or the
# record is another holder's): whether what took the lock is still there.
holder_state() {
  local line procs p st
  line=$(cat "$LOCK.owner" 2>/dev/null) || { echo unknown; return; }
  [ "$(sed -n 1p "$WHO" 2>/dev/null)" = "$line" ] || { echo unknown; return; }
  procs=$(sed -n '2,$p' "$WHO")
  [ -n "$procs" ] || { echo unknown; return; }
  while IFS='|' read -r p st; do
    [ -n "$p" ] || continue
    # `run` records its job too, which leads its own process group: what it started counts.
    if alive "$p" "$st" || { run_holds "$line" && kill -0 -- "-$p" 2>/dev/null; }; then echo alive; return; fi
  done <<<"$procs"
  echo gone
}

# The worktree this copy of the script is in.
tree_name() { local t; t=$(cd "$(dirname "$0")/../.." && pwd); echo "${t##*/}"; }
# Whether the process asking is the holder's: one of the processes recorded as the holder is it or
# above it. `run` records its job, so that is exact. `wait` and `take` record the session, which all
# its helpers share, so the holder's name must be this worktree's too. A holder with no record (a
# copy of this script from before it kept one) can't be told apart, and is let through.
in_turn() {
  [ -d "$LOCK.lock" ] || return 1
  local line p st n=0 mine=" "
  line=$(cat "$LOCK.owner" 2>/dev/null) || return 1
  [ "$(sed -n 1p "$WHO" 2>/dev/null)" = "$line" ] && [ -n "$(sed -n '2,$p' "$WHO")" ] || return 0
  if ! run_holds "$line"; then
    st=$(tree_name)
    case "${line%% *}" in "$st" | "$st"-* | "ready-$st"-*) ;; *) return 1 ;; esac
  fi
  p=$$
  while [[ $p =~ ^[0-9]+$ ]] && [ "$p" -gt 1 ] && [ "$n" -lt 40 ]; do
    mine+="$p "
    p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ' || true)
    n=$((n + 1))
  done
  while IFS='|' read -r p st; do
    if [ -n "$p" ] && [[ $mine == *" $p "* ]] && alive "$p" "$st"; then return 0; fi
  done <<<"$(sed -n '2,$p' "$WHO")"
  return 1
}

# Drops the tickets of dead waiters; LIVE is the rest, first in line first.
LIVE=()
sweep() {
  local f pid st
  LIVE=()
  for f in "$QUEUE"/.new.*; do
    [ -e "$f" ] || continue
    kill -0 "${f##*.}" 2>/dev/null || rm -f "$f"
  done
  for f in "$QUEUE"/*; do
    [ -f "$f" ] || continue
    pid=$(sed -n 1p "$f" 2>/dev/null || true)
    st=$(sed -n 2p "$f" 2>/dev/null || true)
    if alive "$pid" "$st"; then LIVE+=("$f"); else rm -f "$f"; fi
  done
}

short() { [[ $1 =~ ^[0-9]+$ ]] && [ "$1" -le 3 ]; }
# Whose turn: a longer job that has been in line PASSED with no longer job finishing in that time,
# else the first short one, else the first in line. An older copy's ticket states no minutes, so it
# is a longer one. Two who disagree for an instant are kept apart by the mkdir.
next_ticket() {
  local f sec now last first=""
  now=$(date +%s)
  last=$(cat "$QUEUE/.long" 2>/dev/null || echo 0)
  for f in ${LIVE[@]+"${LIVE[@]}"}; do
    if short "$(sed -n 5p "$f" 2>/dev/null || true)"; then
      [ -n "$first" ] || first=$f
      continue
    fi
    sec=${f##*/}
    sec=$((10#${sec%%-*}))
    [ "$last" -le "$sec" ] || sec=$last
    if [ $((now - sec)) -ge "$PASSED" ]; then
      echo "$f"
      return
    fi
  done
  echo "${first:-${LIVE[0]:-}}"
}
# Takes the line's folder away once nobody is in it.
drop_queue() {
  local f
  for f in "$QUEUE"/*; do [ ! -e "$f" ] || return 0; done
  rm -f "$QUEUE/.long"
  rmdir "$QUEUE" 2>/dev/null || true
}
# Lets go of the lock, whose holder's line is $1, noting when a longer job finished.
let_go() {
  if ! short "$(minutes_of "$1")"; then
    sweep
    [ "${#LIVE[@]}" = 0 ] || date +%s >"$QUEUE/.long" 2>/dev/null || true
  fi
  rm -f "$LOCK.owner" "$WHO" "$TIME"
  rmdir "$LOCK.lock" 2>/dev/null || true
}

case "${1:-}" in
  mine)
    shift
    if [ -z "${CI:-}" ] && ! in_turn; then
      say "Not run: tests take turns on this Mac. Use: skills/helper-brief/heavy-lock.sh run $(tree_name) \"what for\" --minutes 3 -- <your command>"
      exit 1
    fi
    [ $# -eq 0 ] || exec "$@"
    exit 0
    ;;
  waiting)
    sweep
    [ "${#LIVE[@]}" -gt 0 ]
    exit
    ;;
esac

[ $# -ge 2 ] && [[ $2 =~ ^[A-Za-z0-9._-]+$ ]] || usage
case "$1" in
  take)
    [ $# -eq 3 ] || usage
    sweep
    # Never ahead of someone in line: a live waiter goes first.
    if [ "${#LIVE[@]}" -eq 0 ] && mkdir "$LOCK.lock" 2>/dev/null; then
      # One line, so release reads the name back; no name written, no lock left behind.
      line="$2 (${3//$'\n'/ }, since $(date +%H:%M))"
      if ! echo "$line" >"$LOCK.owner"; then
        rmdir "$LOCK.lock"
        exit 1
      fi
      record_who "$line"
    else
      if [ -d "$LOCK.lock" ]; then
        echo "Not yours: held by $(holder)" >&2
      else
        echo "Not yours: free, but others are in line first" >&2
      fi
      first=""
      [ "${#LIVE[@]}" -gt 0 ] && first=", first: $(sed -n 3p "${LIVE[0]}")"
      echo "${#LIVE[@]} waiting$first" >&2
      echo "To be served in turn instead: heavy-lock.sh run $2 \"what for\" -- command, in the background" >&2
      exit 1
    fi
    ;;
  release)
    # No name yet means someone took it this moment, or by hand: not ours either.
    if [ "$(holder | cut -d' ' -f1)" != "$2" ]; then
      echo "Not yours to let go: held by $(holder)" >&2
      exit 1
    fi
    let_go "$(holder)"
    ;;
  wait | run)
    MODE=$1
    [ $# -ge 3 ] || usage
    NAME=$2
    WHAT=${3//$'\n'/ }
    MINUTES="" CMD=()
    if [ "$MODE" = run ]; then
      shift 3
      if [ "${1:-}" = --minutes ]; then
        [[ ${2:-} =~ ^[1-9][0-9]*$ ]] || usage
        MINUTES=$2
        shift 2
      fi
      [ "${1:-}" = -- ] && [ $# -ge 2 ] || usage
      shift
      CMD=("$@")
    else
      [ $# -eq 3 ] || usage
    fi
    # Inside a turn already (`ready` under `run`): waiting would never end.
    if [ "${HEAVY_INSIDE:-}" = "$LOCK" ] && [ -d "$LOCK.lock" ]; then
      say "Not joining: this is already inside a turn. Run it on its own: ready takes its own turns."
      exit 1
    fi
    MINE="$QUEUE/none"
    taken=0 keep=0 interrupted=0 child="" line=""
    # A signal only notes itself; the loop below acts on it between steps, so a lock taken in
    # that instant is never half-held: any exit but 0 lets go of what this process took.
    trap 'interrupted=130' INT
    trap 'interrupted=129' HUP
    trap 'interrupted=143' TERM
    trap : PIPE
    # Lets go of what this process took: never while its job runs, never a lock that is now another's.
    cleanup() {
      rm -f "$MINE" "$QUEUE/.new.$$"
      drop_queue
      [ "$taken" = 1 ] && [ "$keep" = 0 ] || return 0
      [ -z "$child" ] || ! kill -0 -- "-$child" 2>/dev/null || return 0
      [ ! -s "$LOCK.owner" ] || [ "$(holder)" = "$line" ] || return 0
      let_go "$line"
    }
    trap cleanup EXIT

    # Takes the next ticket: the seconds of arrival, then a count that never goes back, so two
    # arriving together are told apart by who made the file first (ln fails if it exists).
    join() {
      local tries=0 tmp="$QUEUE/.new.$$" sec n last t max
      while [ "$tries" -lt 50 ]; do
        tries=$((tries + 1))
        mkdir -p "$QUEUE" 2>/dev/null || continue
        printf '%s\n%s\n%s\n%s\n%s\n' "$$" "$(started "$$")" "$NAME" "$WHAT" "$MINUTES" >"$tmp" 2>/dev/null || continue
        sec=$(date +%s)
        n=0
        last=$(ls -1 "$QUEUE" 2>/dev/null | tail -1 || true)
        if [[ $last =~ ^([0-9]+)-([0-9]+)$ ]]; then
          if [ $((10#${BASH_REMATCH[1]})) -gt "$sec" ]; then
            sec=$((10#${BASH_REMATCH[1]}))
            n=$((10#${BASH_REMATCH[2]} + 1))
          elif [ $((10#${BASH_REMATCH[1]})) -eq "$sec" ]; then
            n=$((10#${BASH_REMATCH[2]} + 1))
          fi
        fi
        max=$((n + 500))
        while [ "$n" -lt "$max" ] && [ -d "$QUEUE" ]; do
          t=$(printf '%s/%012d-%06d' "$QUEUE" "$sec" "$n")
          if ln "$tmp" "$t" 2>/dev/null; then
            MINE=$t
            rm -f "$tmp"
            return 0
          fi
          n=$((n + 1))
        done
      done
      echo "Could not join the line at $QUEUE" >&2
      exit 1
    }

    # Already holding it under this name: waiting would never end.
    if [ -d "$LOCK.lock" ] && [ "$(holder | cut -d' ' -f1)" = "$NAME" ]; then
      say "Not joining: $NAME already holds the lock. Use another name, or let that job end."
      exit 1
    fi
    join
    sweep
    # Two in line under one name: the one that came first stays, the other is refused.
    for f in ${LIVE[@]+"${LIVE[@]}"}; do
      [ "$f" = "$MINE" ] && break
      if [ "$(sed -n 3p "$f")" = "$NAME" ]; then
        echo "Not joining: $NAME is already in line (process $(sed -n 1p "$f"))." >&2
        exit 1
      fi
    done
    echo "In line: ${#LIVE[@]} waiting including $NAME" >&2

    # The rest between looks, in steps of at most a second: a signal is acted on within one step.
    # (A rest started in the background and killed on a signal can be missed: the kill can land
    # in the instant before the new process becomes `sleep`.)
    nap() {
      local whole=${POLL%%.*} frac="" k
      [[ $POLL == *.* ]] && frac=${POLL#*.}
      for ((k = 0; k < ${whole:-0}; k++)); do
        [ "$interrupted" = 0 ] || return 0
        sleep 1
      done
      [ "$interrupted" != 0 ] || [ -z "$frac" ] || sleep "0.$frac"
    }

    # Time awake: each look adds the time since the last, but never more than GAP, so a Mac that
    # slept for hours between two looks adds one look, not hours.
    awake=0 prev=$SECONDS held_id="" held_at=0 noname_at=-1 said=0 over_said=""
    tick() {
      local gap=$((SECONDS - prev))
      prev=$SECONDS
      [ "$gap" -le "$GAP" ] || gap=$GAP
      awake=$((awake + gap))
    }
    give_up() {
      echo "$1 Not clearing it: that is the coordinator's alone, after checking the holder and its job have ended. Tell the coordinator; don't retry." >&2
      exit 3
    }
    while :; do
      [ "$interrupted" = 0 ] || exit "$interrupted"
      tick
      sweep
      if [ ! -f "$MINE" ]; then join; sweep; fi   # a ticket swept by mistake: rejoin
      if [ "$(next_ticket)" = "$MINE" ] && mkdir "$LOCK.lock" 2>/dev/null; then
        taken=1
        line="$NAME ($WHAT, since $(date +%H:%M))"
        if ! echo "$line" >"$LOCK.owner"; then
          rmdir "$LOCK.lock"
          taken=0
          exit 1
        fi
        if [ "$MODE" = run ]; then
          printf '%s\n%s\nrun\n' "$line" "$MINUTES" >"$TIME"
          printf '%s\n%s|%s\n' "$line" "$$" "$(started "$$")" >"$WHO"
        else
          rm -f "$TIME"
          record_who "$line"
        fi
        break
      fi
      # Someone else's lock stays theirs, however abandoned it looks: only say so, and stop. A holder
      # that has had it 45 minutes but whose job looks alive keeps its lock and this waiter its place.
      if [ -d "$LOCK.lock" ] && [ -s "$LOCK.owner" ]; then
        noname_at=-1
        cur=$(holder)
        allowed=$(minutes_of "$cur")
        age=$(($(date +%s) - $(date -r "$LOCK.owner" +%s 2>/dev/null || date +%s)))
        if [ "$over_said" != "$cur" ] && [ "$age" -gt $((allowed * MINUTE)) ]; then
          over_said=$cur
          say "Over its time: $cur has held the lock $((age / MINUTE)) minutes of $allowed. It isn't stopped."
        fi
        # A `run` whose script and job are both gone will never let go: say so soon.
        after=$STALE
        ! run_holds "$cur" || [ "$(holder_state)" != gone ] || after=$NONAME
        if [ "$cur" != "$held_id" ]; then
          held_id=$cur
          held_at=$awake
          said=0
        elif [ $((awake - held_at)) -ge "$after" ]; then
          span=$(((awake - held_at) / 60))
          state=$(holder_state)
          # Look again before saying anything: the holder may have let go in the middle of the
          # look (release takes the name away, then the record, then the folder), which reads as
          # "no record" or "gone". Only a lock still held by the same holder is reported.
          if [ "$state" != alive ] && { [ ! -d "$LOCK.lock" ] || [ "$(holder)" != "$cur" ]; }; then
            nap
            continue
          fi
          case $state in
            alive)
              if [ $((awake - held_at)) -ge "$LIMIT" ]; then
                give_up "Still held by $cur, $span minutes now: its job looks alive, but that is past the limit."
              fi
              [ "$said" = 1 ] || echo "Held by $cur for over $span minutes and its job looks alive: still waiting, your place in line is kept." >&2
              said=1
              ;;
            gone) give_up "Held by $cur for $span minutes, and what took it looks gone." ;;
            *) give_up "Held by $cur for $span minutes by a copy of this script that records nothing, so whether its job lives can't be told." ;;
          esac
        fi
      elif [ -d "$LOCK.lock" ]; then
        held_id=""
        [ "$noname_at" -ge 0 ] || noname_at=$awake
        if [ $((awake - noname_at)) -ge "$NONAME" ]; then
          give_up "The lock folder has had no owner name for over $((NONAME / 60)) minute(s)."
        fi
      else
        held_id=""
        noname_at=-1
      fi
      nap
    done
    rm -f "$MINE"
    MINE="$QUEUE/none"   # that name is free now: a later waiter may be given it
    [ "$interrupted" = 0 ] || exit "$interrupted"   # taken a moment ago: let go, nothing half-held
    if [ "$MODE" = wait ]; then
      keep=1
      echo "Yours: $NAME has the lock. Release it with: heavy-lock.sh release $NAME"
      exit 0
    fi
    drop_queue
    say "Your turn: $NAME."

    # The job leads its own process group, so what it starts is seen, waited for and stopped with it.
    export HEAVY_INSIDE="$LOCK"
    set -m
    if [ -t 0 ]; then "${CMD[@]}" </dev/null & else "${CMD[@]}" & fi
    child=$!
    set +m
    echo "$child|$(started "$child")" >>"$WHO" 2>/dev/null || true
    awake=0 prev=$SECONDS stopped_at="" over_said=0 left=0
    while kill -0 -- "-$child" 2>/dev/null; do
      if [ "$interrupted" != 0 ]; then
        if [ -z "$stopped_at" ]; then
          stopped_at=$SECONDS
          kill -s "$((interrupted - 128))" -- "-$child" 2>/dev/null || true
        elif [ $((SECONDS - stopped_at)) -ge "$KILLWAIT" ]; then
          kill -s KILL -- "-$child" 2>/dev/null || true
        fi
      fi
      tick
      allowed=$(minutes_of "$line")
      sweep
      if [ "$over_said" = 0 ] && [ "$awake" -gt $((allowed * MINUTE)) ] && { [ -n "$MINUTES" ] || [ "${#LIVE[@]}" -gt 0 ]; }; then
        over_said=1
        say "Over its time: $NAME's job has run $((awake / MINUTE)) minutes of $allowed, ${#LIVE[@]} waiting. It isn't stopped."
      fi
      if ! kill -0 "$child" 2>/dev/null; then
        left=$((left + 1))
        [ "$left" != 3 ] || say "The command has ended, but programs it started still run (process ids: $(pgrep -g "$child" | tr '\n' ' ')). The turn is kept until they end."
      fi
      sleep "$POLL" || true
    done
    code=0
    wait "$child" || code=$?
    [ "$interrupted" = 0 ] || code=$interrupted
    exit "$code"
    ;;
  *) usage ;;
esac
