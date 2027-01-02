#!/bin/sh
# The only way up for a camp's signed-in Shoresh (the Worker `camp-scheduling`, cloudflare/wrangler.jsonc).
# SKILL.md beside this says when to run it and what to do after.
#
#   sh deploy-camp.sh <address>              looks, for a first install at an address nothing uses
#   sh deploy-camp.sh update <camp file>     looks, for the camp's changed or newer copy over the one
#                                            there; the file is the camp as saved that day
#   sh deploy-camp.sh mend <camp file>     the same, for a camp that won't open, so no file can be saved
#                                            today: a sound one of any day will do
#   ... then the same with `go <code>`, the code the look printed, once the person said yes
#
# Ends: 0 uploaded, 1 stopped, 2 the person is needed, 3 stopped as the Shoresh there has another
# address, and its records are to stay.
#
# It stops when: the address isn't a plain lower-case name under a domain; the working tree has
# changes; a .env or .dev.vars file is under cloudflare/ (git ignores them, wrangler reads them); the
# Worker isn't named `camp-scheduling` or its storage settings wouldn't keep the records; the account has a
# `camp-scheduling` without Shoresh's mark (the person is needed); on a first
# install, the address has a DNS record or answers, or the Shoresh there was given another or is
# already set up; on an update, there is no Worker, or no sound camp file saved that day is named (one
# of any day will do to mend, or to go back to an earlier commit; neither goes back over a change of
# the camp's tables); the code doesn't fit; or any of that can't be told. All of it is looked
# at again after the build, and DONE is said only when Cloudflare shows the new version.
# Wrangler, run with no one at the keyboard, replaces another
# Worker's address or a DNS record without asking, so a first install looks first; an update names no
# address and so can't take one over.
set -u
. "$(dirname "$0")/lib.sh"

usage="run 'sh deploy-camp.sh <address>' for a first install, or 'sh deploy-camp.sh update <camp file>' ('mend <camp file>' only for a camp that won't open), and add 'go <code>' only after the person's yes."
copy="the person opens Shoresh, Settings, Save Camp File; then run 'sh $(dirname "$0")/deploy-camp.sh update <that file>'."
update=0
mend=0
address=""
file=""
code_given=""
# "update", "mend" or the address: after an update's file is taken, the words left are the same for both.
first="${1-}"
if [ "${1-}" = update ] || [ "${1-}" = mend ]; then
  update=1
  if [ "$1" = mend ]; then
    mend=1
    [ $# -ne 1 ] || stop "a mend needs a camp file, and none is named." "name the newest one the camp has (update.md, 'A camp that won't open')."
    copy="name another camp file, the newest sound one the camp has (update.md, 'A camp that won't open')."
  fi
  [ $# -ne 1 ] || stop "an update needs a camp file saved today, and none is named." "$copy"
  file="$2"
  shift
fi
[ $# -eq 1 ] || [ $# -eq 3 ] || stop "those aren't words this knows." "$usage"
if [ $# -eq 3 ]; then
  [ "$2" = go ] && [ -n "$3" ] || stop "those aren't words this knows." "$usage"
  code_given="$3"
fi
if [ "$update" -eq 0 ]; then
  address="$first"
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
  [ -z "$status" ] || stop "this copy of the code has changes of its own." "commit the changes you mean to upload, or start from a clean copy; a camp file stays outside this folder."
  commit="$(git -C "$repo" rev-parse HEAD 2>/dev/null)" || stop "this isn't a git copy of the code." "clone it (SKILL.md, step 1)."
  check_settings
}

# The camp file named: sound, and saved today unless this mends or goes back to an earlier commit.
check_copy() {
  [ "$update" -eq 1 ] || return 0
  # "Today" is this computer's, as in the browser that named the file, whatever zone this shell is set to.
  looked="$(unset TZ; node "$here/camp-file.mjs" "$file" 2>&1)" || stop "$looked" "$copy"
  copy_print="$(printf '%s\n' "$looked" | sed -n 1p)"
  copy_day="$(printf '%s\n' "$looked" | sed -n 2p)"
  copy_holds="$(printf '%s\n' "$looked" | sed -n 3p)"
}

# What an update needs of the copy, once it is known what runs now.
check_copy_day() {
  [ "$update" -eq 1 ] || return 0
  older=0
  # Code without what runs now in its history: an earlier commit, or a fix made on one.
  if git -C "$repo" cat-file -e "$running^{commit}" 2>/dev/null && ! git -C "$repo" merge-base --is-ancestor "$running" "$commit"; then
    ! git -C "$repo" merge-base --is-ancestor "$commit" "$running" || older=1
    # A step over the camp's tables can't be gone back over: the code before refuses them.
    git -C "$repo" diff --quiet "$commit...$running" -- cloudflare/src/storage/migrations.ts || stop "the camp's tables changed since this earlier version, which would refuse them." "go forward instead: run this from the newer version."
  fi
  [ "$older" -eq 1 ] || [ "$mend" -eq 1 ] || [ "$copy_day" = today ] || stop "that camp file wasn't saved today (its name and its date must both say today)." "$copy If Shoresh won't open, see update.md, 'A camp that won't open'."
}

# The account and its Worker suit what was asked.
check_account() {
  look_at_account
  if [ "$update" -eq 1 ]; then
    [ "$worker" = ours ] || stop "the account has no Shoresh to update." "for a first install, give the address instead of 'update'."
  elif [ "$worker" = ours ] && [ "$recorded" != "$address" ]; then
    # A second address would be added beside the first, and the sign-in is made for one of them.
    stop "this account's Shoresh already has the address https://${recorded:-(not recorded)}." "run 'update' to put this build over it. To change the address, change the address and SCHEDULER_ADDRESS in Cloudflare's dashboard: the records should stay (account.md, 'A new address')." 3
  elif [ "$worker" = ours ] && [ "$(printf '%s' "$live" | from_json "json.resources.bindings.some((one) => ['OWNER_EMAIL', 'ACCESS_AUD', 'ACCESS_TEAM_DOMAIN'].includes(one.name))")" = true ]; then
    # It may hold records, and a first install takes no copy of them.
    stop "this account's Shoresh is already set up: it has sign-in settings, so it may hold the camp's records." "run 'sh $here/deploy-camp.sh update <camp file>'."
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

# A heavy build takes a turn on a shared Mac (core/build-wasm.sh refuses outside one). A run that
# isn't in one waits for its own; where nobody else takes turns, it starts at once.
in_a_turn() {
  lock="$repo/skills/helper-brief/heavy-lock.sh"
  if bash "$lock" mine >/dev/null 2>&1; then
    "$@"
  else
    bash "$lock" run camp-install "building a camp's copy" --minutes 15 -- "$@"
  fi
}

check_code
check_copy
check_account
check_copy_day
check_free

say
say "Account: $account_name (the person checks this is the camp's)"
say "Found:   $([ "$worker" = ours ] && say "Shoresh's Worker ($name, install $id), running commit ${running:-unknown}" || say "no Worker called $name in this account")"
if [ "$update" -eq 1 ]; then
  say "Address: https://${recorded:-(not recorded)}, as recorded (SCHEDULER_ADDRESS)"
  say "Will:    put this build over it. Its address, sign-in settings and records stay."
  say "Runs:    commit ${running:-unknown} now (keep it: it is the way back)"
  [ "$older" -eq 0 ] || say "Note:    this is an earlier version than the one running."
  git -C "$repo" cat-file -e "$running^{commit}" 2>/dev/null || say "Note:    this copy of the code doesn't hold that commit, so it can't be told whether this build is older, and the way back isn't here."
  say "Copy:    the camp file named holds $copy_holds$([ "$copy_day" = today ] && say ", saved today" || say ", NOT saved today")"
  [ "$mend" -eq 0 ] || say "Mend:    $([ "$copy_day" = today ] || say "NOT saved today: ")use this only because Shoresh won't open. What was saved after the file isn't in it."
else
  say "Will:    $([ "$worker" = ours ] && say "finish an install: upload it again and give it" || say "upload a new Worker, $name, at") https://$address"
fi
say "Build:   commit $commit"

# The words to say again, the file's name quoted for the shell.
words="$first"
[ "$update" -eq 0 ] || words="$first '$(printf '%s' "$file" | sed "s/'/'\\\\''/g")'"
tied="$first ${copy_print-}"
if [ -z "$code_given" ]; then
  new_code "$tied" "$commit"
  say "Nothing was uploaded."
  needs_you "this goes online only with the person's yes to what is above." "show it to them, and after their yes run 'sh $here/deploy-camp.sh $words go $code'."
fi
use_code "$code_given" "$tied" "$commit"

say "Building."
in_a_turn sh -c 'cd "$1/core" && ./build-wasm.sh && ./build-wasm.sh --features live --target-dir target/live' sh "$repo" || stop "the core didn't build, and nothing was uploaded." "fix what it says above (SKILL.md, step 1), then start again without 'go'."
in_a_turn sh -c 'cd "$1" && npm run page' sh "$app" || stop "the pages didn't build, and nothing was uploaded." "fix what it says above (SKILL.md, step 1), then start again without 'go'."

# The build takes minutes: everything is looked at again, right before the upload.
built="$commit"
check_code
[ "$commit" = "$built" ] || stop "the code changed while it was building, and nothing was uploaded." "start again without 'go'."
check_copy
check_account
check_copy_day
check_free
[ "$(state_of "$first ${copy_print-}" "$commit")" = "$agreed" ] || stop "what is in the account changed while it was building, and nothing was uploaded." "start again without 'go'."

[ -n "$id" ] || id="$(random_hex 16)"
[ "${#id}" -eq 32 ] || stop "the install's id couldn't be made, and nothing was uploaded." "start again without 'go'."
[ "$update" -eq 0 ] || address="$recorded"
before="$version"
was="$running"

say "Uploading."
# `immediate`: the camp's storage takes the new code at once, not up to five minutes later.
set -- deploy --var RUNS_ON:cloudflare --var "$mark:$id" --var "SCHEDULER_COMMIT:$commit"
[ -z "$address" ] || set -- "$@" --var "SCHEDULER_ADDRESS:$address"
set -- "$@" --message "Shoresh $commit" --durable-objects-code-update-mode immediate
[ "$update" -eq 1 ] || set -- "$@" --domain "$address"
change skills/install-cloudflare/deploy-camp.sh "$@" || stop "the upload failed, and part of it may be there." "run the same again without 'go': it looks afresh and says what it finds."

# Wrangler ending well isn't enough: the new version has to be there.
after="the upload"
look_at_account
[ "$worker" = ours ] && [ "$running" = "$commit" ] && [ "$version" != "$before" ] || { tell_heard; stop "Cloudflare doesn't show a new version of this build, so it can't be told that it was uploaded." "run the same without 'go': it says what is there."; }
# An update can't see the addresses the dashboard has, so it claims none.
[ "$update" -eq 0 ] || [ -z "$was" ] || say "To go back: check out commit $was and run this update again with the same camp file (update.md)."
[ "$update" -eq 0 ] || { say "DONE: uploaded. Next: run 'sh $here/check-camp.sh <address> $commit' with the address the camp uses now; the one recorded is https://${address:-(none)} (SKILL.md, step 5)."; exit 0; }
say "DONE: uploaded to https://$address. Next: run 'sh $here/check-camp.sh $address $commit' (SKILL.md, step 5)."
