#!/bin/sh
# The only way up for a camp's signed-in Shoresh (the Worker `camp-scheduling`, cloudflare/wrangler.jsonc).
# SKILL.md beside this says when to run it and what to do after.
#
#   sh deploy-camp.sh <address>              looks, for a first install at an address nothing uses
#   sh deploy-camp.sh update <camp file>     looks, for the camp's changed or newer copy over the one
#                                            there; the file is the camp as saved that day
#   sh deploy-camp.sh mend <camp file>     the same, for a camp that won't open, so no file can be saved
#                                            today: a sound one of any day will do
#   sh deploy-camp.sh back                   looks, for the version that ran just before this one, to put
#                                            straight back when an update broke Shoresh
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
# the camp's tables); going `back`, there is no earlier version, the camp's tables changed or can't be
# compared, or a sign-in setting is missing there or differs; the code doesn't fit; more than one
# version is live; or any of that can't be told. All of it is looked
# at again after the build, and DONE is said only when Cloudflare shows the new version.
# Wrangler, run with no one at the keyboard, replaces another
# Worker's address or a DNS record without asking, so a first install looks first; an update names no
# address and so can't take one over.
set -u
. "$(dirname "$0")/lib.sh"

usage="run 'sh deploy-camp.sh <address>' for a first install, or 'sh deploy-camp.sh update <camp file>' ('mend <camp file>' or 'back' only for a camp that won't open), and add 'go <code>' only after the person's yes."
copy="the person, as an admin, opens Shoresh, Settings, Save Camp File; then run 'sh $(dirname "$0")/deploy-camp.sh update <that file>'."
update=0
mend=0
back=0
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
[ "$first" != back ] || back=1
if [ "$update" -eq 0 ] && [ "$back" -eq 0 ]; then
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

stranger_in() { case "$seen" in *": a stranger was answered ("*) return 0 ;; esac; return 1; }

# The settings a person makes, of the version in `live`, never printed. A hidden one (added as a
# secret) has no readable value: only whether it is there can be compared. The address is one of them.
theirs() {
  printf '%s' "$live" | from_json "JSON.stringify(json.resources.bindings.filter((one) => ['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'OWNER_EMAIL', 'GO_BACK', 'SCHEDULER_ADDRESS'].includes(one.name)).map((one) => [one.name, one.type, one.text]).sort())"
}

# check-camp.sh's closing lines advise what to do, which a run that goes on would overtake: so what it
# saw is printed here, and its advice (`advice`) only where the run ends on it.
saw() { printf '%s\n' "$seen" | grep -Ev '^  check: (STOPPED|NEEDS YOU|DONE|Not seen)'; }
advice() { printf '%s\n' "$seen" | grep -E '^  check: (STOPPED|NEEDS YOU)'; return 0; }
warn_if_open() {
  stranger_in || return 0
  say
  say "WARNING: a stranger was already answered at https://$recorded, before this changes anything. Tell the person now:"
  saw
}
# An update that stays, with its check failing.
stays() { advice; stop "$@"; }

# From outside, as a stranger: sets `outside` to check-camp.sh's end and `seen` to what it said. A
# failure is asked about again, as a new version can be slow to answer.
ask_outside() {
  for again in 1 2 3; do
    seen="$(sh "$here/check-camp.sh" "$recorded" 2>&1)"
    outside=$?
    seen="$(inner "$seen")"
    # Never asked over: a later ask that looks well doesn't undo what a stranger got.
    if stranger_in; then
      warned=" A stranger was answered at https://$recorded during this run: tell the person that too."
      return 0
    fi
    [ "$outside" -eq 1 ] && [ "$again" -lt 3 ] || return 0
    sleep 20
  done
}

# The end when going back didn't happen or can't be told: `failed` and `ways` are check_after's.
not_back() { stop "$failed" "run 'sh $here/camp-health.sh': it says what runs now. Then $ways"; }
# A look that can't be made would end the run without saying what failed, so it is tried on its own first.
look_again() {
  (look_at_account) >/dev/null 2>&1 || not_back
  look_at_account
}

# Says that nothing is known from outside, on every ending until the address has been asked.
not_asked() { unasked=" Nothing was checked from outside since: run 'sh $here/check-camp.sh ${recorded:-${address:-<address>}}' now."; }

# Puts the version `before` (commit `was`) back and asks from outside. `failed` and `ways` are the
# caller's, for `not_back`.
put_back() {
  not_asked
  change looking rollback "$before" --name "$name" --message "Shoresh: back to $was" --durable-objects-code-update-mode immediate --yes || not_back
  after="the going back"
  look_again
  [ "$worker" = ours ] && [ "$version" = "$before" ] || { tell_heard; not_back; }
  [ -n "$recorded" ] || return 0
  ask_outside
  unasked=""
  say "Checked again:"
  saw
}

# After an update or a mend: what a stranger gets now. An update that made that fail is taken back to
# the version that was there, unless the camp's tables may have changed, which the old code refuses.
check_after() {
  [ -n "$recorded" ] || needs_you "uploaded, but no address is recorded, so it was NOT checked from outside and can't be put back by itself." "the person sets SCHEDULER_ADDRESS (account.md, 'A new address'), then run 'sh $here/check-camp.sh <address>'."
  ask_outside
  unasked=""
  say
  say "Checked from outside after the upload, as a stranger, at the address recorded (https://$recorded):"
  saw
  [ "$outside" -ne 2 ] || needs_you "uploaded, but Cloudflare's sign-in isn't in front of it (SHUT above), so nobody gets in." "the person sets it up (sign-in.md), then run 'sh $here/camp-health.sh'."
  [ "$outside" -ne 0 ] || return 0
  kept_up="The new version (commit $commit) is still what runs."
  # Anything but a fail is the check itself not finishing: no reason to go back, and no pass.
  [ "$outside" -eq 1 ] || stop "uploaded, but the check from outside didn't finish, so it is NOT checked. $kept_up" "run 'sh $here/check-camp.sh $recorded' and read what it says."
  ways="fix it and upload again (update.md, 'A camp that won't open')."
  ! stranger_in || ways="shut the site first (remove.md), as a stranger is being answered; then fix it and upload again (update.md, 'A camp that won't open')."
  # Only a check that ran to its end and didn't fail can show that the update broke it.
  case "$outside_before" in
    0 | 2) ;;
    1) stays "uploaded, and the check fails (FAIL above). It failed before this update too, perhaps differently, so it isn't taken back. $kept_up" "$ways" ;;
    *) stays "uploaded, and the check fails (FAIL above). The check before this update didn't finish, so it can't be told that the update caused it, and it isn't taken back. $kept_up" "$ways" ;;
  esac
  [ "$mend" -eq 0 ] || stays "uploaded, and the check fails (FAIL above). What ran before was the broken one, so it isn't put back. $kept_up" "$ways"
  case "$tables" in
    changed) stays "uploaded, and the check fails (FAIL above), but the camp's tables changed with this update, so it is not taken back: the version before would refuse them. $kept_up" "$ways" ;;
    unknown) stays "uploaded, and the check fails (FAIL above), but this copy of the code can't compare the camp's tables with the version before, so it is not taken back. $kept_up" "$ways" ;;
  esac
  say
  say "The check failed, so the version from before is being put back."
  failed="uploaded, the check failed, and going back didn't happen or can't be told. The new version (commit $commit) may still be what runs."
  # The checks take a while, and a setting changed in the dashboard makes a version of its own.
  uploaded="$version"
  look_again
  [ "$worker" = ours ] && [ "$version" = "$uploaded" ] || stays "uploaded, and the check failed (FAIL above), but the camp's Shoresh was changed in Cloudflare since, so it is not taken back over that change." "run 'sh $here/camp-health.sh': it says what runs now. Then $ways"
  # One changed while it uploaded is in the version before too, as it was: a shut site would open.
  [ "$(theirs)" = "$kept_settings" ] || stays "uploaded, and the check failed (FAIL above), but a setting the person makes isn't what it was before the upload, so it is not taken back over that change." "run 'sh $here/camp-health.sh': it says what is there. Then $ways"
  # A hidden one has no value to compare.
  case "$kept_settings" in
    *secret_text*) stays "uploaded, and the check failed (FAIL above), but a setting the person makes is hidden, so it can't be told that it is what it was: it is not taken back." "run 'sh $here/camp-health.sh': it says what is there. Then $ways" ;;
  esac
  put_back
  say "WENT BACK: Cloudflare runs the version from before again, commit $was. The update is not online; the camp file and the camp's records were not touched.${newer:+ $newer}"
  stop "the update failed its check and was taken back." "tell the person it was tried, failed and was taken back, and have them sign in to see their camp. Fix the code before trying again.$([ "$outside" -ne 1 ] || say " The check still FAILS after going back, so the update may not be the cause. If a stranger is answered, shut the site first (remove.md).")"
}

# The form commit $1 saves the camp's records in.
saved_form() {
  git -C "$repo" show "$1:screens/records/kept-camp.ts" 2>/dev/null | grep 'KEPT_FORMAT ='
}

# Sets `tables` (same, changed or unknown) for going from commit $2 back to commit $1, and `newer`
# when the two save the camp's records in different forms.
compare_tables() {
  tables=unknown
  newer=""
  git -C "$repo" cat-file -e "$1^{commit}" 2>/dev/null && git -C "$repo" cat-file -e "$2^{commit}" 2>/dev/null || return 0
  git -C "$repo" diff --quiet "$1" "$2" -- cloudflare/src/storage/migrations.ts
  case $? in
    0) tables=same ;;
    1) tables=changed ;;
  esac
  [ "$(saved_form "$1")" = "$(saved_form "$2")" ] || newer="The two save records in different forms: if the older one says a newer Shoresh saved the camp, upload the newer commit again; nothing is lost."
}

# `back`: the version that ran just before this one, as it is. It uploads nothing, so it needs no
# clean code; and no camp file, as a broken Shoresh can't save one.
go_back_one() {
  check_settings
  look_at_account
  [ "$worker" = ours ] || stop "the account has no Shoresh." "install it first (SKILL.md)."
  mend_it="fix the code and mend it (update.md, 'A camp that won't open')."
  history="$(wrangle looking deployments list --name "$name" --json 2>/dev/null)" || cant_ask
  case "$version" in
    *[!A-Za-z0-9-]*) cant_ask ;;
  esac
  # As wrangler's own rollback picks one: the latest before this that had a single version.
  earlier="$(printf '%s' "$history" | from_json "json.sort((a, b) => b.created_on.localeCompare(a.created_on)).map((one) => one.versions.find((each) => each.percentage === 100)).find((each) => each && each.version_id !== '$version')?.version_id")"
  case "$earlier" in
    '' | *[!A-Za-z0-9-]*) stop "there is no earlier version to go back to." "$mend_it" ;;
  esac
  # The one running ran, another did, and it runs again: it was put back over what ran between.
  [ "$(printf '%s' "$history" | from_json "((ids) => ids.lastIndexOf('$version') > ids.findIndex((one) => one !== '$version'))(json.sort((a, b) => b.created_on.localeCompare(a.created_on)).map((one) => one.versions.find((each) => each.percentage === 100)?.version_id))")" = false ] || stop "the version running was itself put back, so the one before it is what was taken back." "$mend_it"
  [ -n "$running" ] && [ "$(setting SCHEDULER_BACK)" = "$running" ] || stop "the version before may have been open to strangers: the one running is a mend, or went up over one whose check failed or never ran, so the one before isn't put back." "$mend_it"
  now_live="$live"
  kept_settings="$(theirs)"
  live="$(wrangle looking versions view "$earlier" --name "$name" --json 2>/dev/null)" || cant_ask
  earlier_mark="$(setting "$mark")"
  was="$(setting SCHEDULER_COMMIT)"
  hex_of "$was" 40 || was=""
  earlier_settings="$(theirs)"
  signed="$(printf '%s' "$live" | from_json "['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'OWNER_EMAIL'].every((name) => json.resources.bindings.some((one) => one.name === name))")"
  live="$now_live"
  [ "$earlier_mark" = "$id" ] || stop "the version before isn't this Shoresh's, so it isn't put back." "$mend_it"
  compare_tables "$was" "$running"
  case "$tables" in
    changed) stop "the camp's tables changed between the version before and this one, which the old code would refuse." "go forward: $mend_it" ;;
    unknown) stop "the camp's tables can't be compared: this copy of the code doesn't hold both commits." "$mend_it" ;;
  esac
  [ "$signed" = true ] || stop "the version before lacks the sign-in settings, so nobody could get in." "$mend_it"
  [ "$earlier_settings" = "$kept_settings" ] || stop "a setting the person makes (the sign-in, who the owner is, GO_BACK or the address) was changed since the version before, and going back would undo that, which could open a site that was shut." "$mend_it"
  case "$kept_settings" in
    *secret_text*) stop "a setting the person makes is hidden (added as a secret), so it can't be told that the version before has the same." "$mend_it" ;;
  esac
  [ "$was" != "$running" ] || stop "the version before runs the same code (commit $was), so going back would not mend anything." "$mend_it"

  say
  say "Account: $account_name (the person checks this is the camp's)"
  say "Address: https://${recorded:-(not recorded)}, as recorded (SCHEDULER_ADDRESS)"
  say "Runs:    commit $running now"
  say "Back to: commit $was, the version that ran just before"
  say "Will:    put that version back at once, with the same sign-in settings, and check from outside."
  say "Not:     the camp's records are not touched or copied: they stay as they are now, with whatever the newer version did to them. No camp file is needed, as a broken Shoresh can't save one, so the last one the person saved may be older than the records."
  [ -z "$newer" ] || say "Note:    $newer"

  if [ -z "$code_given" ]; then
    new_code back "$was"
    say "Nothing was changed."
    needs_you "this goes online only with the person's yes to what is above." "show it to them, and after their yes run 'sh $here/deploy-camp.sh back go $code'."
  fi
  use_code "$code_given" back "$was"
  before="$earlier"
  failed="going back didn't happen or can't be told. The version that doesn't work may still be what runs."
  ways="$mend_it If a stranger is answered, shut the site first (remove.md)."
  uploaded="$version"
  if [ -n "$recorded" ]; then
    ask_outside
    warn_if_open
  fi
  # Asking takes a while, and the site may have been shut meanwhile.
  look_again
  [ "$worker" = ours ] && [ "$version" = "$uploaded" ] || stop "the camp's Shoresh was changed in Cloudflare since the look, so nothing was put back over that change." "run this again without 'go'."
  put_back
  [ -n "$recorded" ] || needs_you "the version from before is back, but no address is recorded, so it was NOT checked from outside." "the person sets SCHEDULER_ADDRESS (account.md, 'A new address'), then run 'sh $here/check-camp.sh <address>'."
  case "$outside" in
    0) ;;
    2) needs_you "the version from before is back, but Cloudflare's sign-in isn't in front of it (SHUT above), so nobody gets in." "the person sets it up (sign-in.md), then run 'sh $here/camp-health.sh'." ;;
    1) stop "the version from before is back, and the check fails (FAIL above)." "$ways" ;;
    *) stop "the version from before is back, but the check from outside didn't finish, so it is NOT checked." "run 'sh $here/check-camp.sh $recorded' and read what it says." ;;
  esac
  [ -z "${warned-}" ] || needs_you "the version from before is back, and this is no plain success: the camp's records may have been seen." "tell the person, then have them sign in and see their camp (update.md, step 5)."
  say "DONE: Cloudflare runs commit $was again. Next: the person signs in, reloads and sees their camp (update.md, step 5). Fix the code before updating again."
  exit 0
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

[ "$back" -eq 0 ] || go_back_one

check_code
check_copy
check_account
check_copy_day
check_free

# Whether a failed update could be taken back: not over a change of the camp's tables.
tables=unknown
newer=""
[ "$update" -eq 0 ] || compare_tables "$running" "$commit"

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
  if [ "$mend" -eq 1 ]; then
    say "If it fails: it is checked from outside afterwards and stays; a mend is never taken back by itself."
  else
    case "$tables" in
      same) say "If it fails: it is checked from outside, and put back by itself only if that newly fails. All of Shoresh is behind the sign-in, so a broken one looks the same from outside and will usually NOT go back by itself: the person signs in right after, and says if it won't open." ;;
      changed) say "If it fails: this changes the camp's tables, so it CAN'T be put back by itself." ;;
      *) say "If it fails: the camp's tables can't be compared with the version running, so it won't be put back by itself." ;;
    esac
  fi
  [ -z "$newer" ] || say "Note:    $newer"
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

# What a stranger gets now: a check that already fails can't be blamed on the update.
outside_before=1
if [ "$update" -eq 1 ] && [ -n "$recorded" ]; then
  ask_outside
  outside_before="$outside"
  warn_if_open
fi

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
kept_settings="$(theirs)"

say "Uploading."
# `immediate`: the camp's storage takes the new code at once, not up to five minutes later.
set -- deploy --var RUNS_ON:cloudflare --var "$mark:$id" --var "SCHEDULER_COMMIT:$commit"
[ -z "$address" ] || set -- "$@" --var "SCHEDULER_ADDRESS:$address"
# The commit `back` may go back from, never a mend's or one over a failed check. The commit itself, as an
# upload keeps what it isn't told to change, so an older script leaves the last mark in place.
can_back=no
case "$mend$outside_before" in
  00 | 02) can_back="$commit" ;;
esac
set -- "$@" --var "SCHEDULER_BACK:$can_back"
set -- "$@" --message "Shoresh $commit" --durable-objects-code-update-mode immediate
[ "$update" -eq 1 ] || set -- "$@" --domain "$address"
not_asked
change skills/install-cloudflare/deploy-camp.sh "$@" || stop "the upload failed, and part of it may be there." "run the same again without 'go': it looks afresh and says what it finds."

# Wrangler ending well isn't enough: the new version has to be there.
after="the upload"
look_at_account
[ "$worker" = ours ] && [ "$running" = "$commit" ] && [ "$version" != "$before" ] || { tell_heard; stop "Cloudflare doesn't show a new version of this build, so it can't be told that it was uploaded." "run the same without 'go': it says what is there."; }
# An update can't see the addresses the dashboard has, so it claims none.
[ "$update" -eq 0 ] || check_after
[ "$update" -eq 0 ] || say "Not checked: whether it opens for a signed-in person, and the camp's records. The person signs in and looks."
[ "$update" -eq 0 ] || [ -z "$was" ] || say "To go back: check out commit $was and run this update again with the same camp file (update.md)."
# Never a plain success over an address that was open.
[ -z "${warned-}" ] || needs_you "uploaded, and this is no plain success: the camp's records may have been seen." "tell the person, then have them sign in and see their camp (update.md, step 5)."
[ "$update" -eq 0 ] || { say "DONE: uploaded. Next: the person signs in with the address the camp uses now, reloads and sees their camp (update.md, step 5), right away (if it won't open: 'A camp that won't open' there); the one recorded is https://${address:-(none)}."; exit 0; }
say "DONE: uploaded to https://$address. Next: run 'sh $here/check-camp.sh $address $commit' (SKILL.md, step 5)."
