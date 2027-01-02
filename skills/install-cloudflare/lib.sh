# What deploy-camp.sh and take-down.sh share. Sourced, not run.
# Ends: 0 done, 1 stopped, 2 the person is needed (their go-ahead or their sign-in).

# Every line with a value in it goes through this, never `echo`, which reads \n and \0047 in what it
# is given. No control character in a value can start a line of its own.
say() { printf '%s' "$*" | LC_ALL=C tr '\000-\037\177' ' '; printf '\n'; }
# `warned` and `unasked` are what every ending from then on has to say as well (deploy-camp.sh).
stop() { say "STOPPED: $1 Next: $2${warned-}${unasked-}" >&2; exit "${3:-1}"; }
needs_you() { say "NEEDS YOU: $1 Next: $2${warned-}${unasked-}" >&2; exit 2; }

# What check-camp.sh said inside another run, marked so that its closing words can't be read as that
# run's result.
inner() { printf '%s\n' "$1" | sed 's/^/  check: /'; }

# The scripts' own names, cleared first: one the person's shell had exported would stay exported, so
# `wrangle` below would wipe it, and what the script starts would be handed its value.
unset name mark here repo app wrangler go_file cf_token chosen account_id after one started_by \
  who asked signed accounts line account_name version id running recorded status live worker state \
  code given kept agreed usage code_given update mend lock address commit named label taken kind reply built before \
  resolver unlooked file older was words first tied looked copy copy_print copy_day copy_holds \
  quiet heard outside seen again outside_before tables kept_up ways failed wrong person well unwell uploaded newer \
  count warned unasked kept_settings back history earlier now_live earlier_settings earlier_mark mend_it can_back

name=camp-scheduling
# The lasting mark: a setting every upload carries, with a random id made at the first. It is how a
# Worker is known to be Shoresh's own, however many uploads and dashboard changes came after.
mark=SCHEDULER_INSTALL
# Cloudflare's public resolver, asked about a new name in place of this computer's.
resolver=1.1.1.1

here="$(cd "$(dirname "$0")" && pwd -P)" || exit 1
repo="$(cd "$here/../.." && pwd -P)" || exit 1
app="$repo/cloudflare"
wrangler="$app/node_modules/wrangler/bin/wrangler.js"
# One use, and only for what was shown. Not a secret: git ignores this folder.
go_file="$app/.wrangler/go-ahead"

installed() {
  [ -f "$wrangler" ] || stop "wrangler isn't installed." "run 'npm ci' in cloudflare/, then run this again."
}

# A token stays in this shell: what the script starts, the build too, doesn't get it, and it is never
# on a command line, where `ps` would show it.
cf_token="${CLOUDFLARE_API_TOKEN-}"
unset CLOUDFLARE_API_TOKEN CF_API_TOKEN CLOUDFLARE_API_KEY CF_API_KEY
chosen="${CLOUDFLARE_ACCOUNT_ID-}"
account_id=""
# What was last done that couldn't be confirmed, when looking again after it.
after=""

# Wrangler reads settings from the environment: it gets the path, the home folder, its token and the
# one account. It gets no keyboard, so it asks nothing: the asking is the script's.
# $1 is who started it (local/only-local.ts lets only deploy-camp.sh's upload build).
wrangle() (
  started_by="$1"
  shift
  cd "$app" || exit 1
  # One settings file, named: wrangler looks for none, and it is the one checked.
  set -- node "$wrangler" "$@" --config wrangler.jsonc
  for one in $(env | sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p'); do
    case "$one" in
      PATH | HOME) ;;
      *) command unset "$one" 2>/dev/null ;;
    esac
  done
  [ -z "$cf_token" ] || export CLOUDFLARE_API_TOKEN="$cf_token"
  [ -z "$account_id" ] || export CLOUDFLARE_ACCOUNT_ID="$account_id"
  export STARTED_BY="$started_by" WRANGLER_SEND_METRICS=false WRANGLER_SEND_ERROR_REPORTS=false WRANGLER_HIDE_BANNER=true
  # No log file of its own: one would hold the account's id.
  export WRANGLER_WRITE_LOGS=false
  # Not for a look: at this level wrangler 4.177.0 may leave out the answer asked for.
  [ -z "$quiet" ] || export WRANGLER_LOG=error
  exec "$@" </dev/null
)
quiet=""

# An upload or a delete. After a deploy from the dashboard, wrangler 4.177.0 warns with the settings
# that differ, values and all (one is the owner's email): only errors are asked of it, and what it
# says is shown only when it fails or the change isn't there afterwards, through redact.mjs.
change() {
  heard="$(quiet=1; wrangle "$@" 2>&1)" && return 0
  tell_heard
  return 1
}
tell_heard() {
  printf '%s\n' "$heard" | node "$here/redact.mjs" >&2
  heard=""
}

# The value in wrangler's JSON answer: $1 is a JavaScript expression over `json`.
from_json() {
  node -e 'const all = require("fs").readFileSync(0, "utf8"); const text = all.trim(); const json = JSON.parse(text.startsWith("[") ? text : all.slice(all.indexOf("{"), all.lastIndexOf("}") + 1)); process.stdout.write(String((new Function("json", "return " + process.argv[1]))(json) ?? ""))' "$1" 2>/dev/null
}

# What wrangler would read besides what the script gives it, and the Worker's name. An account_id in
# the settings file comes before CLOUDFLARE_ACCOUNT_ID, so it could act on an account never shown.
check_settings() {
  for one in "$app"/.env "$app"/.env.* "$app"/.dev.vars "$app"/.dev.vars.*; do
    [ ! -e "$one" ] || stop "$one is there, and wrangler would read it." "move it out of the folder, then run this again."
  done
  ! grep -q account_id "$app/wrangler.jsonc" || stop "cloudflare/wrangler.jsonc has an account_id, which wrangler would use instead of the account shown." "run this from a clean copy of the release."
  named="$(sed -n 's/^ *"name": *"\([^"]*\)".*/\1/p' "$app/wrangler.jsonc" | head -1)"
  [ "$named" = "$name" ] || stop "the Worker's name in cloudflare/wrangler.jsonc is '${named:-nothing}', not $name." "run this from a clean copy of the release."
  installed
  looked="$(node "$here/keeps-records.mjs" "$app/wrangler.jsonc" 2>&1)" || stop "$looked" "run this from a clean copy of the release."
}

cant_ask() {
  [ -z "$after" ] || stop "Cloudflare couldn't be asked afterwards, so it can't be told whether $after happened." "run the same without 'go': it says what is there."
  stop "Cloudflare couldn't be asked about the account or its Worker $name." "check the connection and the sign-in, then run this again."
}

# Sets `account_id` and `account_name`: the one account the sign-in can use, or the one chosen.
which_account() {
  account_id="$chosen"
  who="$(wrangle looking whoami --json 2>/dev/null)"
  asked=$?
  signed="$(printf '%s' "$who" | from_json 'json.loggedIn')"
  if [ "$signed" = false ]; then
    [ -z "$after" ] || needs_you "wrangler's sign-in ended, so it isn't known whether $after happened." "the person signs in again (SKILL.md, step 3), then run the same without 'go': it says what is there."
    needs_you "wrangler isn't signed in to Cloudflare." "the person signs in (SKILL.md, step 3), then run this again."
  fi
  [ "$asked" -eq 0 ] && [ "$signed" = true ] || cant_ask
  accounts="$(printf '%s' "$who" | from_json 'json.accounts.map((one) => (one.id + " " + one.name).replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")).join("\n")')"
  [ -n "$accounts" ] || cant_ask
  if [ -n "$chosen" ]; then
    line="$(printf '%s\n' "$accounts" | awk -v id="$chosen" '$1 == id')"
    [ -n "$line" ] || stop "the account in CLOUDFLARE_ACCOUNT_ID isn't one this sign-in can use." "the person checks which account is the camp's, and its id is set."
  elif [ "$(printf '%s\n' "$accounts" | grep -c .)" -eq 1 ]; then
    line="$accounts"
  else
    printf '%s\n' "$accounts" >&2
    needs_you "this sign-in can use several accounts (listed above), and none is chosen." "the person says which is the camp's; set CLOUDFLARE_ACCOUNT_ID to its id for this command and each one after."
  fi
  account_id="${line%% *}"
  account_name="${line#* }"
}

# The plain setting $1 of the version in `live`.
setting() {
  printf '%s' "$live" | from_json "(json.resources.bindings.find((one) => one.type === 'plain_text' && one.name === '$1') || {}).text"
}

# Whether $1 is $2 characters of lower-case hex, and nothing else.
hex_of() {
  case "$1" in
    *[!0123456789abcdef]*) return 1 ;;
  esac
  [ "${#1}" -eq "$2" ]
}

# Sets the account (which_account), `worker` (none, or ours), and for ours `version` (the one live),
# `id` (its lasting mark), `running` (the commit it was built from) and `recorded` (the address it
# was given). Anything else stops.
look_at_account() {
  which_account
  version=""
  id=""
  running=""
  recorded=""
  if status="$(wrangle looking deployments status --name "$name" --json 2>/dev/null)"; then
    count="$(printf '%s' "$status" | from_json 'json.versions.length')"
    case "$count" in
      1) ;;
      '' | 0 | *[!0-9]*) cant_ask ;;
      *) stop "Cloudflare has $count versions of Shoresh live at once, so it can't be told which one people get." "the person puts one of them at 100% in the Cloudflare dashboard, then run this again." ;;
    esac
    version="$(printf '%s' "$status" | from_json 'json.versions[0].version_id')"
    [ -n "$version" ] || cant_ask
    live="$(wrangle looking versions view "$version" --name "$name" --json 2>/dev/null)" || cant_ask
    id="$(setting "$mark")"
    hex_of "$id" 32 || needs_you "the account has a Worker called $name that this skill did not put there, so it is left alone." "the person looks at it in the Cloudflare dashboard, under Workers & Pages: when it was last changed and what address it has. Then either they use another account of the camp's, or, only if they are sure it is nobody's, they remove it themselves."
    # Not a commit, not said: it is printed, and given to git.
    running="$(setting SCHEDULER_COMMIT)"
    hex_of "$running" 40 || running=""
    recorded="$(setting SCHEDULER_ADDRESS)"
    case "$recorded" in
      *[!a-z0-9.-]*) recorded="" ;;
    esac
    worker=ours
  else
    # Only this answer counts as "no such Worker". What it says besides names a log file, new each
    # time, and the account's id, so none of it is kept or shown.
    wrangle looking deployments status --name "$name" --json 2>&1 | grep -Eq 'This Worker does not exist on your account\. \[code: 10007\]' || cant_ask
    worker=none
  fi
}

# $1 bytes of randomness, in hex.
random_hex() {
  od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'
}

# What a go-ahead is tied to, chosen facts only: the words given ($@), the account's id, whether the
# Worker is there, its mark and the version live.
state_of() {
  printf '%s\n' "$@" "$account_id" "$worker" "$id" "$version" | git hash-object --stdin
}

# Makes the one-use code for the state given and prints it.
new_code() {
  state="$(state_of "$@")" || stop "the go-ahead code couldn't be made." "run this again."
  code="$(random_hex 4)"
  [ "${#code}" -eq 8 ] || stop "the go-ahead code couldn't be made." "run this again."
  mkdir -p "${go_file%/*}" && printf '%s %s\n' "$code" "$state" >"$go_file" || stop "the go-ahead code couldn't be kept." "check that cloudflare/ can be written to, then run this again."
}

# Takes the code given ($1) against the state now (the rest). It is used up either way.
use_code() {
  given="$1"
  shift
  kept=""
  [ -z "$(find "$go_file" -mmin -60 2>/dev/null)" ] || kept="$(cat "$go_file")"
  rm -f "$go_file"
  agreed="$(state_of "$@")"
  [ "$kept" = "$given $agreed" ] || stop "that go-ahead doesn't fit what is here now (wrong, used, over an hour old, or something changed)." "run the same without 'go', show the person what it says, and ask them again."
}
