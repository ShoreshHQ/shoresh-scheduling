#!/bin/sh
# The only way up for a camp's signed-in Shoresh (the Worker `camp-scheduling`, cloudflare/wrangler.jsonc).
# SKILL.md beside this says when to run it and what to do after.
#
#   sh deploy-camp.sh <address>              looks, for a first install at an address nothing uses
#   sh deploy-camp.sh update                 looks, for a newer Shoresh over the one there
#   ... then the same with `go <code>`, the code the look printed, once the person said yes
#
# Ends: 0 uploaded, 1 stopped, 2 the person is needed, 3 stopped as the Shoresh there has another
# address, and its records are to stay.
#
# It stops when: the address isn't a plain lower-case name under a domain; the working tree has
# changes; a .env or .dev.vars file is under cloudflare/ (git ignores them, wrangler reads them); the
# Worker isn't named `camp-scheduling`; the account has a `camp-scheduling` without Shoresh's mark; on a first
# install, the address has a DNS record or answers, or the Shoresh there was given another; on an
# update, there is no Worker; the code doesn't fit; or any of that can't be told. All of it is looked
# at again after the build, and DONE is said only when Cloudflare shows the new version.
# Wrangler, run with no one at the keyboard, replaces another
# Worker's address or a DNS record without asking, so a first install looks first; an update names no
# address and so can't take one over.
set -u
. "$(dirname "$0")/lib.sh"

usage="run 'sh deploy-camp.sh <address>' for a first install or 'sh deploy-camp.sh update', and add 'go <code>' only after the person's yes."
[ $# -eq 1 ] || [ $# -eq 3 ] || stop "those aren't words this knows." "$usage"
code_given=""
if [ $# -eq 3 ]; then
  [ "$2" = go ] && [ -n "$3" ] || stop "those aren't words this knows." "$usage"
  code_given="$3"
fi
update=0
address=""
if [ "$1" = update ]; then
  update=1
else
  address="$1"
  case "$address" in
    *[!a-z0-9.-]*) stop "the address has a character that is not a lower-case letter, a digit, a dot or a hyphen." "give the bare name, such as camp.example.org." ;;
  esac
  label='[a-z0-9]([a-z0-9-]*[a-z0-9])?'
  printf '%s\n' "$address" | grep -Eq "^$label(\.$label){2,}\$" || stop "'$address' is not a name under a domain." "give one such as camp.example.org."
  case "$address" in
    www.*) stop "'$address' is a site's www." "pick a name nothing uses, such as camp.<the domain>." ;;
    *.workers.dev) stop "'$address' is a workers.dev address." "give a name under the camp's own domain." ;;
  esac
fi

# The code: a clean copy of one commit, and settings as check_settings wants them.
check_code() {
  status="$(git -C "$repo" status --porcelain 2>&1)" || stop "git can't say whether the code has been changed." "start from a fresh copy of the release."
  [ -z "$status" ] || stop "this copy of the code has changes of its own." "run this from a clean copy of the release."
  commit="$(git -C "$repo" rev-parse HEAD 2>/dev/null)" || stop "this isn't a git copy of the code." "clone it (SKILL.md, step 1)."
  check_settings
}

# The account and its Worker suit what was asked.
check_account() {
  look_at_account
  if [ "$update" -eq 1 ]; then
    [ "$worker" = ours ] || stop "the account has no Shoresh to update." "for a first install, give the address instead of 'update'."
  elif [ "$worker" = ours ] && [ "$recorded" != "$address" ]; then
    # A second address would be added beside the first, and the sign-in is made for one of them.
    stop "this account's Shoresh already has the address https://${recorded:-(not recorded)}." "run 'update' to put this build over it. To change the address, change the address and SCHEDULER_ADDRESS in Cloudflare's dashboard: the records should stay (SKILL.md, 'A new address')." 3
  fi
}

# A first install: nothing is at the address. Only an outside resolver is asked: this computer's would
# remember "not there" for a while after the name exists.
check_free() {
  [ "$update" -eq 0 ] || return 0
  # Without this, curl says "no such name" for a resolver it can't reach.
  curl -sS --max-time 20 -o /dev/null --doh-url "https://$resolver/dns-query" https://one.one.one.one/ >/dev/null 2>&1 || stop "the outside resolver couldn't be asked, so it can't be told whether '$address' is free." "check the connection, then run this again."
  taken="if this Shoresh is already at it, run 'update'; otherwise pick a name nothing uses."
  for kind in A AAAA CNAME; do
    reply="$(dig "@$resolver" +time=5 +tries=2 +noall +comments +answer "$address" "$kind" 2>/dev/null)" || stop "the DNS of '$address' couldn't be read, so it can't be told whether it is free." "check the connection, then run this again."
    state="$(printf '%s\n' "$reply" | sed -n 's/.*status: \([A-Z]*\).*/\1/p' | head -1)"
    case "$state" in
      NXDOMAIN) ;;
      NOERROR) [ -z "$(printf '%s\n' "$reply" | grep -v '^;' | grep -v '^[[:space:]]*$')" ] || stop "'$address' already has a DNS record." "$taken" ;;
      *) stop "the DNS of '$address' answered '${state:-nothing readable}', so it can't be told whether it is free." "try again in a few minutes." ;;
    esac
  done
  curl -sS --max-time 20 -o /dev/null --doh-url "https://$resolver/dns-query" "https://$address/" >/dev/null 2>&1
  case $? in
    0) stop "something already answers at '$address'." "$taken" ;;
    6 | 7) ;;
    *) stop "asking '$address' failed in a way that doesn't say nothing is there." "check the connection, or pick another name." ;;
  esac
}

check_code
check_account
check_free

echo
echo "Account: $account_name (the person checks this is the camp's)"
echo "Found:   $([ "$worker" = ours ] && echo "Shoresh's Worker ($name, install $id), running commit ${running:-unknown}" || echo "no Worker called $name in this account")"
if [ "$update" -eq 1 ]; then
  echo "Address: https://${recorded:-(not recorded)}, as recorded (SCHEDULER_ADDRESS)"
  echo "Will:    put this build over it. Its address, sign-in settings and records stay."
else
  echo "Will:    $([ "$worker" = ours ] && echo "finish an install: upload it again and give it" || echo "upload a new Worker, $name, at") https://$address"
fi
echo "Build:   commit $commit"

if [ -z "$code_given" ]; then
  new_code "$1" "$commit"
  echo "Nothing was uploaded."
  needs_you "this goes online only with the person's yes to what is above." "show it to them, and after their yes run 'sh $here/deploy-camp.sh $1 go $code'."
fi
use_code "$code_given" "$1" "$commit"

echo "Building."
(cd "$repo/core" && ./build-wasm.sh && ./build-wasm.sh --features live --target-dir target/live) || stop "the core didn't build, and nothing was uploaded." "fix what it says above (SKILL.md, step 1), then start again without 'go'."
(cd "$app" && npm run page) || stop "the pages didn't build, and nothing was uploaded." "fix what it says above (SKILL.md, step 1), then start again without 'go'."

# The build takes minutes: everything is looked at again, right before the upload.
built="$commit"
check_code
[ "$commit" = "$built" ] || stop "the code changed while it was building, and nothing was uploaded." "start again without 'go'."
check_account
check_free
[ "$(state_of "$1" "$commit")" = "$agreed" ] || stop "what is in the account changed while it was building, and nothing was uploaded." "start again without 'go'."

[ -n "$id" ] || id="$(random_hex 16)"
[ "${#id}" -eq 32 ] || stop "the install's id couldn't be made, and nothing was uploaded." "start again without 'go'."
[ "$update" -eq 0 ] || address="$recorded"
before="$version"

echo "Uploading."
# `immediate`: the camp's storage takes the new code at once, not up to five minutes later.
set -- deploy --var RUNS_ON:cloudflare --var "$mark:$id" --var "SCHEDULER_COMMIT:$commit"
[ -z "$address" ] || set -- "$@" --var "SCHEDULER_ADDRESS:$address"
set -- "$@" --message "Shoresh $commit" --durable-objects-code-update-mode immediate
[ "$update" -eq 1 ] || set -- "$@" --domain "$address"
wrangle skills/install-cloudflare/deploy-camp.sh "$@" || stop "the upload failed, and part of it may be there." "run the same again without 'go': it looks afresh and says what it finds."

# Wrangler ending well isn't enough: the new version has to be there.
after="the upload"
look_at_account
[ "$worker" = ours ] && [ "$running" = "$commit" ] && [ "$version" != "$before" ] || stop "Cloudflare doesn't show a new version of this build, so it can't be told that it was uploaded." "run the same without 'go': it says what is there."
# An update can't see the addresses the dashboard has, so it claims none.
[ "$update" -eq 0 ] || { echo "DONE: uploaded. Next: run 'sh $here/check-camp.sh <address> $commit' with the address the camp uses now; the one recorded is https://${address:-(none)} (SKILL.md, step 5)."; exit 0; }
echo "DONE: uploaded to https://$address. Next: run 'sh $here/check-camp.sh $address $commit' (SKILL.md, step 5)."
