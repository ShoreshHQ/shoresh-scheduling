#!/usr/bin/env bash
# The shared Mac's one-heavy-job lock, let go only by whoever took it.
#   heavy-lock.sh wait NAME "what for"   joins the line and blocks until it is NAME's turn; run it in
#                                        the background, its end wakes you. Exit 0: the lock is yours;
#                                        1: refused; 3: the same holder for 45 minutes (not cleared); 130+: interrupted
#   heavy-lock.sh take NAME "what for"   exit 0: it's yours; exit 1: someone has it or is in line, and says who
#   heavy-lock.sh release NAME           exit 1, touching nothing, when it isn't NAME's
# NAME is one word, the same for all of them, and yours alone: your worktree's name.
set -euo pipefail
LOCK="${HEAVY_LOCK:-/tmp/shoresh-heavy}"
QUEUE="$LOCK.queue"                 # one ticket file per waiter, named by arrival: seconds-count
POLL="${HEAVY_POLL:-2}"             # seconds between looks at the lock (tests shorten it)
STALE="${HEAVY_STALE_SECS:-2700}"   # 45 minutes with the same holder (tests shorten it)
usage() { sed -n '3,8s/^# *//p' "$0" >&2; exit 2; }
holder() { cat "$LOCK.owner" 2>/dev/null || echo "someone who left no name"; }
started() { ps -o lstart= -p "$1" 2>/dev/null | sed 's/^ *//' || true; }

# A ticket's process is alive when its id answers and still started when the ticket says
# (an id reused by another program doesn't keep a dead waiter's place).
alive() {
  [[ $1 =~ ^[0-9]+$ ]] && kill -0 "$1" 2>/dev/null || return 1
  local now
  now=$(started "$1")
  [ -z "$2" ] || [ -z "$now" ] || [ "$2" = "$now" ]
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
      if ! echo "$2 (${3//$'\n'/ }, since $(date +%H:%M))" >"$LOCK.owner"; then
        rmdir "$LOCK.lock"
        exit 1
      fi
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
        rm -f "$LOCK.owner"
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

    held_id="" held_at=0
    while :; do
      [ "$interrupted" = 0 ] || exit "$interrupted"
      sweep
      if [ ! -f "$MINE" ]; then join; sweep; fi   # a ticket swept by mistake: rejoin
      if [ "${LIVE[0]:-}" = "$MINE" ] && mkdir "$LOCK.lock" 2>/dev/null; then
        taken=1
        if ! echo "$NAME ($WHAT, since $(date +%H:%M))" >"$LOCK.owner"; then
          rmdir "$LOCK.lock"
          taken=0
          exit 1
        fi
        break
      fi
      # Someone else's lock stays theirs, however abandoned it looks: only say so, and stop.
      if [ -d "$LOCK.lock" ]; then
        cur=$(holder)
        if [ "$cur" != "$held_id" ]; then
          held_id=$cur
          held_at=$SECONDS
        elif [ $((SECONDS - held_at)) -ge "$STALE" ]; then
          echo "Still held by $cur, the same holder for $(((SECONDS - held_at) / 60)) minutes. Not clearing it: that is the coordinator's alone, after checking the holder and its job have ended. Tell the coordinator." >&2
          exit 3
        fi
      else
        held_id=""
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
