#!/bin/sh
# Says in plain words what is well with a camp's Shoresh and what isn't. It changes nothing and
# prints no value of a setting. Needs wrangler signed in.
#
#   sh camp-health.sh
#
# Ends: 0 well, 1 something is wrong or can't be told, 2 the person is needed.
set -u
. "$(dirname "$0")/lib.sh"

[ $# -eq 0 ] || stop "those aren't words this knows." "run 'sh camp-health.sh'."
check_settings
look_at_account
say "Account: $account_name (the person checks this is the camp's)"
[ "$worker" = ours ] || stop "NOT WELL: the account has no Shoresh." "install it first (SKILL.md); if it had one, tell the person before anything else."
commit="$(git -C "$repo" rev-parse HEAD 2>/dev/null)"
say "Runs:    commit ${running:-unknown}$([ -n "$running" ] && [ "$running" = "$commit" ] && say ", the one this copy of the code is at" || say "; this copy of the code is at ${commit:-unknown}")"
say "Address: https://${recorded:-(not recorded)}"

wrong=0
person=0
well=""
unwell=""
say
say "Settings that let people in:"
printf '%s' "$live" | node "$here/camp-settings.mjs"
case $? in
  0) well="$well the settings;" ;;
  2)
    person=1
    unwell="$unwell the settings (above; sign-in.md);"
    ;;
  *)
    wrong=1
    unwell="$unwell the settings can't be read;"
    ;;
esac
say
say "From outside, as a stranger:"
if [ -z "$recorded" ]; then
  wrong=1
  unwell="$unwell no address is recorded, so it can't be asked from outside (account.md, 'A new address');"
else
  seen="$(sh "$here/check-camp.sh" "$recorded" 2>&1)"
  outside=$?
  inner "$seen"
  case $outside in
    0) well="$well from outside, only Cloudflare's sign-in answers;" ;;
    2)
      person=1
      unwell="$unwell from outside, Cloudflare's sign-in isn't in front (above);"
      ;;
    *)
      wrong=1
      unwell="$unwell from outside, it fails or can't be told (FAIL above);"
      ;;
  esac
fi

say
[ -z "$well" ] || say "WELL:    ${well# }"
[ -z "$unwell" ] || say "NOT WELL: ${unwell# }"
say "Not checked: whether a signed-in person can open the camp, its records, and how much of the free plan's day is used. Only the person signing in shows the first two."
[ "$wrong" -eq 0 ] || exit 1
[ "$person" -eq 0 ] || exit 2
