#!/bin/sh
# The only way to put the preview (the Worker `open-preview`) on an address. It refuses, before Wrangler
# starts, anything that could take over a site that is already there: Wrangler, run with no one at the
# keyboard, asks nothing and replaces an existing host or DNS record.
#
#   sh deploy-preview.sh <preview host> <main host> [update] [go]
#
#   <preview host>  one name under the main host, such as try.example.org
#   <main host>     the site's own name, such as example.org
#   go              really deploy; without it only a dry run is made
#   update          the host already serves this preview, and this is a new version of it
#
# It refuses when: a host is empty or isn't a plain lower-case name; the preview host is the main host, its
# www, or anything but one name directly under it; the working tree has changes; the files weren't built
# (npm run app:online) from this commit; the host's DNS can't be read, or has a record, or answers, unless
# it serves this preview (a tag only our first page has) and `update` is given. A lookup or a request that
# fails is "can't tell", which is a refusal, never "free". Run it from nowhere in particular: it finds the repo.
#
# For tests, and nothing else: PREVIEW_DEPLOY_REPO (the repository), PREVIEW_DEPLOY_WRANGLER, PREVIEW_DEPLOY_LOOKUP
# (given the host, prints its records, fails when it can't tell) and PREVIEW_DEPLOY_FETCH (given an address,
# prints what the host answers, fails when it can't).
set -u

refuse() { echo "REFUSED: $*" >&2; exit 1; }

here="$(cd "$(dirname "$0")" && pwd)"
repo="${PREVIEW_DEPLOY_REPO:-$(cd "$here/../.." && pwd)}"
wrangler="${PREVIEW_DEPLOY_WRANGLER:-npx wrangler}"
config="trial/wrangler.app.jsonc"

host="${1-}"
main="${2-}"
[ $# -ge 2 ] || refuse "give the preview host and the main host, such as: try.example.org example.org"
shift 2
update=0
go=0
for word in "$@"; do
  case "$word" in
    update) update=1 ;;
    go) go=1 ;;
    *) refuse "'$word' is not a word this knows (update, go)" ;;
  esac
done

label='[a-z0-9]([a-z0-9-]*[a-z0-9])?'
name="^$label(\.$label)+\$"
printf '%s\n' "$host" | grep -Eq "$name" || refuse "the preview host '$host' is empty or not a plain lower-case name"
printf '%s\n' "$main" | grep -Eq "$name" || refuse "the main host '$main' is empty or not a plain lower-case name"
[ "$host" != "$main" ] || refuse "'$host' is the main site itself"
[ "$host" != "www.$main" ] || refuse "'$host' is the main site's www"
under="${host%."$main"}"
[ "$under" != "$host" ] || refuse "'$host' is not under '$main'"
case "$under" in
  *.*) refuse "'$host' is more than one name under '$main'" ;;
  www) refuse "'$host' is the main site's www" ;;
esac

# The tree and the build: what is deployed is what was merged.
status="$(git -C "$repo" status --porcelain 2>&1)" || refuse "git can't say whether the working tree has changes"
[ -z "$status" ] || refuse "the working tree has changes: deploy a clean checkout of the merged commit"
commit="$(git -C "$repo" rev-parse HEAD 2>/dev/null)" || refuse "no commit here"
built="$(cat "$repo/cloudflare/trial/built-app.commit" 2>/dev/null)"
[ "$built" = "$commit" ] || refuse "the files in cloudflare/trial/built-app weren't built from $commit (built from '${built:-nothing}'): run npm run app:online in cloudflare/ first"
[ -d "$repo/cloudflare/trial/built-app" ] || refuse "there are no built files"
worker="$(sed -n 's/^ *"name": *"\([^"]*\)".*/\1/p' "$repo/cloudflare/$config" | head -1)"
[ -n "$worker" ] || refuse "the Worker's name isn't in $config"

lookup() {
  if [ -n "${PREVIEW_DEPLOY_LOOKUP-}" ]; then
    $PREVIEW_DEPLOY_LOOKUP "$1"
  else
    for kind in A AAAA CNAME; do dig +short +time=5 +tries=2 "$1" "$kind" || return 1; done
  fi
}
fetch() {
  if [ -n "${PREVIEW_DEPLOY_FETCH-}" ]; then
    $PREVIEW_DEPLOY_FETCH "$1"
  else
    curl -sS --max-time 20 "$1"
  fi
}

records="$(lookup "$host")" || refuse "the DNS of '$host' couldn't be read, so it can't be told whether it is free"
if [ -z "$records" ]; then
  [ "$update" -eq 0 ] || refuse "'update' was given, but '$host' has no record: there is nothing to update (leave it out for a first deploy)"
else
  answer="$(fetch "https://$host/")" || refuse "'$host' has a DNS record, and asking it what it serves failed, so it can't be told what is there"
  printf '%s\n' "$answer" | grep -q '<meta name="shoresh-preview" content="open-preview"' || refuse "'$host' already has a DNS record and does not serve this preview: it is somebody's"
  [ "$update" -eq 1 ] || refuse "'$host' already serves this preview: to put a new version there, say 'update'"
fi

echo "Host:    $host (under $main)"
echo "Worker:  $worker"
echo "Commit:  $commit"
if [ "$go" -eq 1 ]; then
  echo "Deploying."
  cd "$repo/cloudflare" || exit 1
  $wrangler deploy --config "$config" --domain "$host"
else
  echo "Dry run only: add the word 'go' to deploy."
  cd "$repo/cloudflare" || exit 1
  $wrangler deploy --config "$config" --domain "$host" --dry-run
fi
