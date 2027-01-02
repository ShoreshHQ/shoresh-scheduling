#!/bin/sh
# Says whether the settings that let anyone into a camp's Shoresh are there. It changes nothing and
# prints no value. check-camp.sh can't see them from outside.
#
#   sh camp-settings.sh
#
# Ends: 0 all good, 1 stopped, 2 the person is needed.
set -u
. "$(dirname "$0")/lib.sh"

[ $# -eq 0 ] || stop "those aren't words this knows." "run 'sh camp-settings.sh'."
check_settings
look_at_account
[ "$worker" = ours ] || stop "the account has no Shoresh." "install it first (SKILL.md)."
echo "Account: $account_name (the person checks this is the camp's)"
printf '%s' "$live" | node "$here/camp-settings.mjs"
case $? in
  0) echo "DONE: the settings are there. Next: the person signs in, which alone shows they are right." ;;
  2) needs_you "the settings above aren't right yet." "the person fixes them in the dashboard (sign-in.md), then run this again." ;;
  *) stop "the settings couldn't be read." "run this again." ;;
esac
