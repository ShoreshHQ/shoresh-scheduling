#!/usr/bin/env bash
# The shared Mac's one-heavy-job lock, let go only by whoever took it.
#   heavy-lock.sh take NAME "what for"   exit 0: it's yours; exit 1: someone has it, and says who
#   heavy-lock.sh release NAME           exit 1, touching nothing, when it isn't NAME's
# NAME is one word, the same for both, and yours alone: your worktree's name.
set -euo pipefail
LOCK="${HEAVY_LOCK:-/tmp/shoresh-heavy}"
usage() { sed -n '3,5s/^# *//p' "$0" >&2; exit 2; }
holder() { cat "$LOCK.owner" 2>/dev/null || echo "someone who left no name"; }

[ $# -ge 2 ] && [[ $2 =~ ^[A-Za-z0-9._-]+$ ]] || usage
case "$1" in
  take)
    [ $# -eq 3 ] || usage
    if ! mkdir "$LOCK.lock" 2>/dev/null; then
      echo "Not yours: held by $(holder)" >&2
      echo "A browser walk or pictures? Run it on GitHub now, about 8 minutes: skills/walk-the-screens" >&2
      exit 1
    fi
    # One line, so release reads the name back; no name written, no lock left behind.
    if ! echo "$2 (${3//$'\n'/ }, since $(date +%H:%M))" >"$LOCK.owner"; then
      rmdir "$LOCK.lock"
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
  *) usage ;;
esac
