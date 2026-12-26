#!/usr/bin/env bash
# The shared Mac's one-heavy-job lock, let go only by whoever took it.
#   heavy-lock.sh wait NAME "what for"   joins the line and blocks until it is NAME's turn; run it in
#                                        the background, its end wakes you. Exit 0: the lock is yours,
#                                        and only 0 means go; 1: refused; 3: the holder looks gone, has
#                                        held it for hours, or the lock has no name (nothing is cleared:
#                                        tell the coordinator, don't retry); 130+: interrupted
#   heavy-lock.sh take NAME "what for"   exit 0: it's yours; exit 1: someone has it or is in line, and says who
#   heavy-lock.sh release NAME           exit 1, touching nothing, when it isn't NAME's
# NAME is one word, the same for all of them, and yours alone: your worktree's name.
set -euo pipefail
LOCK="${HEAVY_LOCK:-/tmp/shoresh-heavy}"
QUEUE="$LOCK.queue"                 # one ticket file per waiter, named by arrival: seconds-count
POLL="${HEAVY_POLL:-2}"             # seconds between looks at the lock (tests shorten it)
STALE="${HEAVY_STALE_SECS:-2700}"   # 45 minutes with the same holder: look at whether its job lives
LIMIT="${HEAVY_LIMIT_SECS:-7200}"   # 2 hours: even a holder that looks alive is reported then
NONAME="${HEAVY_NONAME_SECS:-60}"   # a lock folder with no owner name this long is reported
GAP="${HEAVY_GAP_SECS:-30}"         # no look counts for more than this: the Mac may have slept
WHO="$LOCK.who"                     # what took the lock, for telling whether its job lives
usage() { sed -n '3,10s/^# *//p' "$0" >&2; exit 2; }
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
    if alive "$p" "$st"; then echo alive; return; fi
  done <<<"$procs"
  echo gone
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
      echo "A browser walk or pictures? Run it on GitHub now, about 8 minutes: skills/walk-the-screens" >&2
      echo "To be served in turn instead: heavy-lock.sh wait $2 \"what for\", in the background" >&2
      exit 1
    fi
    ;;
  release)
    # No name yet means someone took it this moment, or by hand: not ours either.
    if [ "$(holder | cut -d' ' -f1)" != "$2" ]; then
      echo "Not yours to let go: held by $(holder)" >&2
      exit 1
    fi
    rm "$LOCK.owner"
    rm -f "$WHO"
    rmdir "$LOCK.lock"
    ;;
  wait)
    [ $# -eq 3 ] || usage
    NAME=$2
    WHAT=${3//$'\n'/ }
    MINE="$QUEUE/none"
    taken=0 ok=0 interrupted=0
    # A signal only notes itself; the loop below acts on it between steps, so a lock taken in
    # that instant is never half-held: any exit but 0 lets go of what this process took.
    trap 'interrupted=130' INT
    trap 'interrupted=129' HUP
    trap 'interrupted=143' TERM
    cleanup() {
      rm -f "$MINE" "$QUEUE/.new.$$"
      rmdir "$QUEUE" 2>/dev/null || true
      if [ "$taken" = 1 ] && [ "$ok" != 1 ]; then
        rm -f "$LOCK.owner" "$WHO"
        rmdir "$LOCK.lock" 2>/dev/null || true
      fi
    }
    trap cleanup EXIT

    # Takes the next ticket: the seconds of arrival, then a count that never goes back, so two
    # arriving together are told apart by who made the file first (ln fails if it exists).
    join() {
      local tries=0 tmp="$QUEUE/.new.$$" sec n last t max
      while [ "$tries" -lt 50 ]; do
        tries=$((tries + 1))
        mkdir -p "$QUEUE" 2>/dev/null || continue
        printf '%s\n%s\n%s\n%s\n' "$$" "$(started "$$")" "$NAME" "$WHAT" >"$tmp" 2>/dev/null || continue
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
      echo "Not joining: $NAME already holds the lock. Release it first, or use another name." >&2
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
    awake=0 prev=$SECONDS held_id="" held_at=0 noname_at=-1 said=0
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
      if [ "${LIVE[0]:-}" = "$MINE" ] && mkdir "$LOCK.lock" 2>/dev/null; then
        taken=1
        line="$NAME ($WHAT, since $(date +%H:%M))"
        if ! echo "$line" >"$LOCK.owner"; then
          rmdir "$LOCK.lock"
          taken=0
          exit 1
        fi
        record_who "$line"
        break
      fi
      # Someone else's lock stays theirs, however abandoned it looks: only say so, and stop. A holder
      # that has had it 45 minutes but whose job looks alive keeps its lock and this waiter its place.
      if [ -d "$LOCK.lock" ] && [ -s "$LOCK.owner" ]; then
        noname_at=-1
        cur=$(holder)
        if [ "$cur" != "$held_id" ]; then
          held_id=$cur
          held_at=$awake
          said=0
        elif [ $((awake - held_at)) -ge "$STALE" ]; then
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
    [ "$interrupted" = 0 ] || exit "$interrupted"   # taken a moment ago: let go, nothing half-held
    ok=1
    echo "Yours: $NAME has the lock. Release it with: heavy-lock.sh release $NAME"
    ;;
  *) usage ;;
esac
