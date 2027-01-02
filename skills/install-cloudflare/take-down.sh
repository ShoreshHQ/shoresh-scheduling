#!/bin/sh
# Takes a camp's Shoresh down for good: the Worker `camp-scheduling`, its address, and the camp's records
# with it. It cannot be undone. remove.md has the way that keeps them.
#
#   sh take-down.sh camp-scheduling              looks, and deletes nothing
#   sh take-down.sh camp-scheduling go <code>    deletes, with the code the look printed, after the person's yes
#
# Ends: 0 deleted or nothing there, 1 stopped, 2 the person is needed.
#
# Wrangler, run with no one at the keyboard, deletes without asking, so the asking is here.
set -u
. "$(dirname "$0")/lib.sh"

usage="run 'sh take-down.sh $name', and add 'go <code>' only after the person's yes."
{ [ $# -eq 1 ] || { [ $# -eq 3 ] && [ "$2" = go ] && [ -n "$3" ]; }; } && [ "$1" = "$name" ] || stop "those aren't words this knows." "$usage"
check_settings
look_at_account
# Only the Worker is looked at: wrangler can't list what records are left, and an address asked right
# after a delete may be answered from memory.
unlooked="Not checked: the camp's records (Durable Objects), the address's DNS record and certificate, and the sign-in's application and policy. Look at each by hand (remove.md, 'After deleting')."
if [ "$worker" = none ]; then
  say "DONE: the account $account_name has no Worker called $name, so there is no Worker to take down."
  say "$unlooked"
  exit 0
fi

say
say "Account: $account_name (the person checks this is the camp's)"
say "Found:   Shoresh's Worker ($name, install $id)"
say "Address: https://${recorded:-(not recorded)}, as recorded (SCHEDULER_ADDRESS)"
say "Will:    delete it, its address and every camp record it holds. This cannot be undone."
say "Also:    Other Workers that use this one would stop working. This script can't see whether any do."
say "Instead: to shut the door and keep the records, the person deletes OWNER_EMAIL in the dashboard (remove.md)."
if [ $# -eq 1 ]; then
  new_code take-down
  say "Nothing was deleted."
  needs_you "deleting needs the person's yes to what is above." "show it to them, and after their yes run 'sh $here/take-down.sh $name go $code'."
fi
use_code "$3" take-down

change looking delete --name "$name"
# Wrangler ends well when it is told no: only a Worker that is gone counts.
after="the delete"
look_at_account
[ "$worker" = none ] || { tell_heard; stop "the Worker is still there: it was not deleted." "the person looks in the Cloudflare dashboard at why, then run this again without 'go'."; }
say "DONE: deleted. The Worker $name is gone."
say "$unlooked"
