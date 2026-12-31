# What deploy-camp.sh and take-down.sh share. Sourced, not run.
# Ends: 0 done, 1 stopped, 2 the person is needed (their go-ahead or their sign-in).

stop() { echo "STOPPED: $1 Next: $2" >&2; exit 1; }
needs_you() { echo "NEEDS YOU: $1 Next: $2" >&2; exit 2; }

name=shoresh
# The lasting mark: a setting every upload carries, with a random id made at the first. It is how a
# Worker is known to be Shoresh's own, however many uploads and dashboard changes came after.
mark=SHORESH_INSTALL

here="$(cd "$(dirname "$0")" && pwd -P)" || exit 1
repo="$(cd "$here/../.." && pwd -P)" || exit 1
app="$repo/cloudflare"
wrangler="$app/node_modules/wrangler/bin/wrangler.js"
# One use, and only for what was shown. Not a secret: git ignores this folder.
go_file="$app/.wrangler/go-ahead"

installed() {
  [ -f "$wrangler" ] || stop "wrangler isn't installed." "run 'npm ci' in cloudflare/, then run this again."
}

# Wrangler reads settings from the environment: it gets its sign-in and the path, and nothing else.
# $1 is who started it (local/only-local.ts lets only deploy-camp.sh's upload build).
wrangle() (
  by="$1"
  shift
  cd "$app" || exit 1
  set -- node "$wrangler" "$@"
  [ -z "${CLOUDFLARE_API_TOKEN-}" ] || set -- "CLOUDFLARE_API_TOKEN=$CLOUDFLARE_API_TOKEN" "$@"
  [ -z "${CLOUDFLARE_ACCOUNT_ID-}" ] || set -- "CLOUDFLARE_ACCOUNT_ID=$CLOUDFLARE_ACCOUNT_ID" "$@"
  env -i "PATH=$PATH" "HOME=${HOME-}" "STARTED_BY=$by" WRANGLER_SEND_METRICS=false WRANGLER_SEND_ERROR_REPORTS=false WRANGLER_HIDE_BANNER=true "$@"
)

# The value in wrangler's JSON answer: $1 is a JavaScript expression over `json`.
from_json() {
  node -e 'const all = require("fs").readFileSync(0, "utf8"); const json = JSON.parse(all.slice(all.indexOf("{"), all.lastIndexOf("}") + 1)); process.stdout.write(String((new Function("json", "return " + process.argv[1]))(json) ?? ""))' "$1" 2>/dev/null
}

cant_ask() {
  stop "Cloudflare couldn't be asked whether the account has a Worker called $name." "check the connection and the sign-in, then run this again."
}

# Sets `account` (who is signed in), `worker` (none, or ours), `id` (its lasting mark), `running`
# (the commit it says it was built from) and `seen` (what the account answered). Anything else stops.
look_at_account() {
  account="$(wrangle looking whoami 2>&1)"
  case "$account" in
    *"not authenticated"*) needs_you "wrangler isn't signed in to Cloudflare." "the person signs in (SKILL.md, step 3), then run this again." ;;
  esac
  id=""
  running=""
  if seen="$(wrangle looking deployments status --name "$name" --json 2>&1)"; then
    version="$(printf '%s' "$seen" | from_json 'json.versions[0].version_id')"
    [ -n "$version" ] || cant_ask
    live="$(wrangle looking versions view "$version" --name "$name" --json 2>&1)" || cant_ask
    var='(json.resources.bindings.find((one) => one.type === "plain_text" && one.name === "X") || {}).text'
    id="$(printf '%s' "$live" | from_json "$(printf '%s' "$var" | sed "s/X/$mark/")")"
    running="$(printf '%s' "$live" | from_json "$(printf '%s' "$var" | sed "s/X/SHORESH_COMMIT/")")"
    printf '%s\n' "$id" | grep -Eq '^[0-9a-f]{32}$' || stop "the account has a Worker called $name that this skill did not put there, so it is left alone." "the person looks at it in the Cloudflare dashboard, under Workers & Pages, and decides what it is."
    worker=ours
    seen="$seen $live"
  else
    # Only this answer counts as "no such Worker".
    printf '%s\n' "$seen" | grep -Eq 'This Worker does not exist on your account\. \[code: 10007\]' || cant_ask
    worker=none
  fi
  echo "Signed in as (the person checks this is the camp's account):"
  printf '%s\n' "$account"
}

# $1 bytes of randomness, in hex.
random_hex() {
  od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'
}

# What a go-ahead is tied to: the words given ($@), who is signed in and what the account holds.
state_of() {
  printf '%s\n' "$@" "${CLOUDFLARE_ACCOUNT_ID-}" "$account" "$seen" | git hash-object --stdin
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
  [ "$kept" = "$given $(state_of "$@")" ] || stop "that go-ahead doesn't fit what is here now (wrong, used, over an hour old, or something changed)." "run the same without 'go', show the person what it says, and ask them again."
}
