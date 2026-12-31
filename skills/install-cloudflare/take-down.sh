#!/bin/sh
# Takes a camp's Shoresh down for good: the Worker `shoresh`, its address, and the camp's records
# with it. It cannot be undone. remove.md has the way that keeps them.
#
#   sh take-down.sh shoresh              looks, and deletes nothing
#   sh take-down.sh shoresh go <code>    deletes, with the code the look printed, after the person's yes
#
# Ends: 0 deleted or nothing there, 1 stopped, 2 the person is needed.
#
# Wrangler, run with no one at the keyboard, deletes without asking, so the asking is here.
set -u
. "$(dirname "$0")/lib.sh"

usage="run 'sh take-down.sh $name', and add 'go <code>' only after the person's yes."
{ [ $# -eq 1 ] || { [ $# -eq 3 ] && [ "$2" = go ] && [ -n "$3" ]; }; } && [ "$1" = "$name" ] || stop "those aren't words this knows." "$usage"
installed
look_at_account
if [ "$worker" = none ]; then
  echo "DONE: the account has no Worker called $name, so there is nothing to take down."
  exit 0
fi

echo
echo "Found:   Shoresh's Worker ($name, install $id) is in this account"
echo "Will:    delete it, its address and every camp record it holds. This cannot be undone."
if [ $# -eq 1 ]; then
  new_code take-down
  echo "Nothing was deleted."
  needs_you "deleting needs the person's yes to what is above." "show it to them, and after their yes run 'sh $here/take-down.sh $name go $code'."
fi
use_code "$3" take-down

wrangle looking delete --name "$name" || stop "Cloudflare didn't delete it." "run this again without 'go' to see what is there."
echo "DONE: deleted. Next: the person does what remove.md says under 'After deleting'."
