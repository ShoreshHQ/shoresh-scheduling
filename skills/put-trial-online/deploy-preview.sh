#!/bin/sh
# The only way to put the preview (the Worker `open-preview`) on an address. It refuses, before Wrangler
# starts, anything that could take over a site that is already there: Wrangler, run with no one at the
# keyboard, asks nothing and replaces an existing host or DNS record.
#
#   sh deploy-preview.sh <preview host> <main host> "<words only the main site's own page has>" [update [stage|onestep]] [go]
#
#   <preview host>  one name under the main host, such as try.example.org
#   <main host>     the site's own name, such as example.org
#   PREVIEW_KEEP    (environment) the folder that holds the kept copy of the build that is live, default
#                   ~/.open-preview-kept: a full path of a folder of its own, not / or the home folder or in a
#                   repository. It is judged on every run before Wrangler starts, and used only when it is missing,
#                   empty or holds only a kept copy; an update refuses unless the copy there is what is live.
#   words           text only that site's own home page carries (its name, say): the main host is refused
#                   unless it answers with it, so a host that is only a public suffix (co.uk) can't pass
#   go              really deploy; without it only a dry run is made
#   update          the host already serves this preview, and this is a new version of it. The upload holds the
#                   new build and the one live now (kept from the last upload, and checked: see below), so
#                   a page of either finds its files while Cloudflare's machines catch up with each other.
#   onestep         with update and without stage: put the new pages online at once, though the new build's files are
#                   not live yet. It leaves the gap the two steps close (a new page on a machine that has only the old
#                   upload gets 404s for its files, for a minute or two). Without it, `update go` refuses until the
#                   new build's files answer at the host, which the first step makes so.
#   stage           with update: the first of two steps. The upload holds the pages that are live now, and
#                   both builds' files. Wait until check-live.sh says everything is settled, then run the
#                   same without `stage`, which switches the pages to the new build.
#
# It refuses when: a host has anything but lower-case letters, digits, dots and hyphens (a newline too), or
# isn't a plain name; the preview host is the main host, its www, or anything but one name directly under
# it; the main host doesn't answer with its words; the working tree has changes, or had when the files were
# built; the files weren't built (npm run app:online) from this commit; the host's DNS can't be read, or
# answers with anything but NXDOMAIN or an empty NOERROR for A, AAAA and CNAME; the host answers over https;
# or it has a record or answers and doesn't serve this preview (a tag only its first page has, read outside
# any comment) with the word `update` given. A lookup or request that fails is "can't tell", which is a
# refusal, never "free". It also refuses: words with an empty or blank line (they match any page); a Worker
# not named exactly open-preview; a `.env`, `.env.*` or `.dev.vars` file under cloudflare/ (git ignores them,
# Wrangler reads them); a first deploy when the signed-in account already has the Worker (it is online
# somewhere), and `update` when it has not. Wrangler starts with a clean environment: only its sign-in and the path are kept.
#
# For tests, and nothing else: PREVIEW_DEPLOY_REPO (the repository), PREVIEW_DEPLOY_WRANGLER, PREVIEW_DEPLOY_DIG
# (the program that asks DNS, called as dig is) and PREVIEW_DEPLOY_FETCH (given an address, prints what the host
# answers; ends as curl does, 6 or 7 when nothing answers). `go` is refused when the repository, the DNS or the
# request is a stand-in, unless Wrangler is a stand-in too. PREVIEW_DEPLOY_NODE: the node program.
set -u

refuse() { echo "REFUSED: $*" >&2; exit 1; }

here="$(cd "$(dirname "$0")" && pwd)"
repo="${PREVIEW_DEPLOY_REPO:-$(cd "$here/../.." && pwd)}"
wrangler="${PREVIEW_DEPLOY_WRANGLER:-npx wrangler}"
dig="${PREVIEW_DEPLOY_DIG:-dig}"
config="trial/wrangler.app.jsonc"
node="${PREVIEW_DEPLOY_NODE:-node}"
lastjs="$here/../../cloudflare/app/keep-last.ts"
keep="${PREVIEW_KEEP:-${HOME-}/.open-preview-kept}"

[ $# -ge 3 ] || refuse "give the preview host, the main host and words only the main site's page has, such as: try.example.org example.org 'Example Camp'"
host="$1"
main="$2"
words="$3"
shift 3
update=0
stage=0
onestep=0
go=0
for word in "$@"; do
  case "$word" in
    update) update=1 ;;
    stage) stage=1 ;;
    onestep) onestep=1 ;;
    go) go=1 ;;
    *) refuse "'$word' is not a word this knows (update, stage, onestep, go)" ;;
  esac
done
[ "$stage" -eq 0 ] || [ "$update" -eq 1 ] || refuse "'stage' is the first step of an update: say 'update stage'"
[ "$onestep" -eq 0 ] || [ "$update" -eq 1 ] || refuse "'onestep' is a way to update: say 'update onestep'"
[ "$onestep" -eq 0 ] || [ "$stage" -eq 0 ] || refuse "'stage' and 'onestep' are two different ways to update"
[ -n "$keep" ] && [ "$keep" != "/.open-preview-kept" ] || refuse "there is nowhere to keep the last build (set PREVIEW_KEEP to a folder)"
[ -n "$words" ] || refuse "the words only the main site's page has are empty"
# A blank line among them would match any page.
if printf '%s\n' "$words" | grep -Eq '^[[:space:]]*$'; then
  refuse "the words only the main site's page has hold an empty or blank line, which matches any page"
fi

# Whole-string checks first: a name with a newline or any other character is refused outright.
for one in "$host" "$main"; do
  case "$one" in
    *[!a-z0-9.-]*) refuse "a host has a character that is not a lower-case letter, a digit, a dot or a hyphen" ;;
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

# Stand-ins can't deploy for real: a real Wrangler with a pretend DNS would take any name.
if [ "$go" -eq 1 ] && [ -z "${PREVIEW_DEPLOY_WRANGLER-}" ] && { [ -n "${PREVIEW_DEPLOY_DIG-}" ] || [ -n "${PREVIEW_DEPLOY_FETCH-}" ] || [ -n "${PREVIEW_DEPLOY_REPO-}" ]; }; then
  refuse "'go' with a stand-in for the repository, the DNS or the request, and a real Wrangler"
fi

# The tree and the build: what is deployed is what was merged.
status="$(git -C "$repo" status --porcelain 2>&1)" || refuse "git can't say whether the working tree has changes"
[ -z "$status" ] || refuse "the working tree has changes: deploy a clean checkout of the merged commit"
commit="$(git -C "$repo" rev-parse HEAD 2>/dev/null)" || refuse "no commit here"
stamp="$repo/cloudflare/trial/built-app.commit"
built="$(sed -n 1p "$stamp" 2>/dev/null)"
tree="$(sed -n 2p "$stamp" 2>/dev/null)"
[ "$built" = "$commit" ] || refuse "the files in cloudflare/trial/built-app weren't built from $commit (built from '${built:-nothing}'): run npm run app:online in cloudflare/ first"
[ "$tree" = clean ] || refuse "the files were built from a working tree that had changes: build again from a clean checkout"
[ -d "$repo/cloudflare/trial/built-app" ] || refuse "there are no built files"
worker="$(sed -n 's/^ *"name": *"\([^"]*\)".*/\1/p' "$repo/cloudflare/$config" | head -1)"
[ "$worker" = open-preview ] || refuse "the Worker's name in $config is '${worker:-nothing}', not open-preview"
# Wrangler reads these too, and git ignores them, so a clean tree doesn't show them.
for one in "$repo"/cloudflare/.env "$repo"/cloudflare/.env.* "$repo"/cloudflare/.dev.vars "$repo"/cloudflare/.dev.vars.* "$repo"/cloudflare/trial/.env "$repo"/cloudflare/trial/.env.* "$repo"/cloudflare/trial/.dev.vars "$repo"/cloudflare/trial/.dev.vars.*; do
  [ ! -e "$one" ] || refuse "$one is there, and Wrangler would read it: take it away for the deploy"
done

# The kept copy's folder is judged on every run, before anything else is asked of anyone: it is only used when
# it is missing, empty or holds nothing but a kept copy, and it is never emptied otherwise.
safe="$($node "$lastjs" safe "$keep" "$repo" 2>&1)" || refuse "$safe"

# What a request ends with: 0 it answered (whatever it said), 6 or 7 nothing is there, any other can't be told.
fetch() {
  if [ -n "${PREVIEW_DEPLOY_FETCH-}" ]; then
    $PREVIEW_DEPLOY_FETCH "$1"
  else
    curl -sS --max-time 20 "$1" 2>/dev/null
  fi
}

# The main site is the one it says it is.
page="$(fetch "https://$main/")" || refuse "'$main' didn't answer, so it can't be told that it is the site meant"
printf '%s\n' "$page" | grep -Fq -- "$words" || refuse "'$main' answers, but not with the words only the site's own page has"

# DNS: only NXDOMAIN, or NOERROR with no record of A, AAAA or CNAME, is free; every other answer is not.
records=0
for kind in A AAAA CNAME; do
  reply="$($dig +time=5 +tries=2 +noall +comments +answer "$host" "$kind" 2>/dev/null)" || refuse "the DNS of '$host' couldn't be read, so it can't be told whether it is free"
  state="$(printf '%s\n' "$reply" | sed -n 's/.*status: \([A-Z]*\).*/\1/p' | head -1)"
  case "$state" in
    NXDOMAIN) ;;
    NOERROR) [ -z "$(printf '%s\n' "$reply" | grep -v '^;' | grep -v '^[[:space:]]*$')" ] || records=1 ;;
    *) refuse "the DNS of '$host' answered '${state:-nothing readable}' for $kind, so it can't be told whether it is free" ;;
  esac
done

answer="$(fetch "https://$host/")"
answered=$?
if [ "$records" -eq 0 ]; then
  case "$answered" in
    0) refuse "'$host' has no DNS record, yet answers over https: it is somebody's" ;;
    6 | 7) ;;
    *) refuse "asking '$host' over https failed in a way that doesn't say nothing is there" ;;
  esac
  [ "$update" -eq 0 ] || refuse "'update' was given, but '$host' has no record: there is nothing to update (leave it out for a first deploy)"
else
  [ "$answered" -eq 0 ] || refuse "'$host' has a DNS record, and asking it what it serves failed, so it can't be told what is there"
  # The real tag in the head: not one in a comment, nor anywhere below it.
  head="$(printf '%s\n' "$answer" | awk '
    { all = all $0 "\n" }
    END {
      out = ""
      while ((s = index(all, "<!--")) > 0) {
        out = out substr(all, 1, s - 1)
        all = substr(all, s + 4)
        e = index(all, "-->")
        if (e == 0) { all = ""; break }
        all = substr(all, e + 3)
      }
      out = out all
      h = index(tolower(out), "</head>")
      if (h > 0) out = substr(out, 1, h)
      printf "%s", out
    }')"
  printf '%s\n' "$head" | grep -q '<meta name="preview-of" content="open-preview"' || refuse "'$host' already has a DNS record and does not serve this preview: it is somebody's"
  [ "$update" -eq 1 ] || refuse "'$host' already serves this preview: to put a new version there, say 'update'"
fi

# Wrangler reads settings from the environment (CLOUDFLARE_ENV picks another environment of the config, and
# WRANGLER_* and CF_* others): it gets its sign-in and the path, and nothing else.
cd "$repo/cloudflare" || exit 1
set -- env -i "PATH=$PATH" "HOME=${HOME-}"
[ -z "${CLOUDFLARE_API_TOKEN-}" ] || set -- "$@" "CLOUDFLARE_API_TOKEN=$CLOUDFLARE_API_TOKEN"
[ -z "${CLOUDFLARE_ACCOUNT_ID-}" ] || set -- "$@" "CLOUDFLARE_ACCOUNT_ID=$CLOUDFLARE_ACCOUNT_ID"

# The signed-in account: is the preview's Worker already there? That read-only question is Wrangler's
# own (its list of the Worker's deployments); a Worker that isn't there is answered, exit 1, with the line
# "This Worker does not exist on your account. [code: 10007]" and nothing else counts as that: not a missing
# program, another "not found", another "does not exist", a number that holds 10007. Anything else (not signed
# in, no network) is "can't tell", a refusal.
# A first deploy needs it absent: it is online somewhere already if not, and `update` is the only way to
# change it. `update` needs it present.
seen="$("$@" $wrangler deployments list --name "$worker" 2>&1)"
asked=$?
if [ "$asked" -eq 0 ]; then
  [ "$update" -eq 1 ] || refuse "the signed-in account already has a Worker called $worker, online at some address: a first deploy is refused, and 'update' changes it only at the host it is on now"
elif printf '%s\n' "$seen" | grep -Eq 'This Worker does not exist on your account\. \[code: 10007\]'; then
  [ "$update" -eq 0 ] || refuse "the signed-in account has no Worker called $worker: there is nothing to update (leave 'update' out for a first deploy)"
else
  refuse "Wrangler couldn't say whether the signed-in account has a Worker called $worker (signed in? online?), so it can't be told"
fi

# The folder Wrangler uploads, and the settings that point at it. A first deploy uploads the built files as
# they are. An update lays out the new build and the one live now, which is kept from the last upload.
work="$(mktemp -d)" || refuse "no temporary folder could be made"
trap 'rm -rf "${work:?}"' EXIT
upload="$repo/cloudflare/trial/built-app"
upconfig="$config"
keeps="nothing before (a first deploy)"
if [ "$update" -eq 1 ]; then
  kept_id="$($node "$lastjs" check "$keep" 2>&1)" || refuse "$kept_id"
  # What the live address gives now is the kept copy: the build it names, and each page, byte for byte.
  fetch "https://$host/" > "$work/live.html" || refuse "'$host' didn't answer, so the kept copy can't be set against what is live"
  live_ids="$(grep -o 'v/[0-9a-f]\{12\}/' "$work/live.html" | sort -u | sed 's#^v/##; s#/$##')"
  [ "$live_ids" = "$kept_id" ] || refuse "the live first page names build '$(printf '%s' "$live_ids" | tr '\n' ' ')', and the kept copy is build $kept_id: the kept copy is not what is live, so the old build can't be kept from it"
  (cd "$keep" && find . -name index.html -not -path './v/*' | sed 's#^\./##' | sort) > "$work/pages"
  while IFS= read -r page; do
    where="${page%index.html}"
    fetch "https://$host/$where" > "$work/live-page" || refuse "page /$where of '$host' didn't answer, so it can't be set against the kept copy"
    cmp -s "$work/live-page" "$keep/$page" || refuse "page /$where is not what the kept copy holds: the kept copy is not what is live"
  done < "$work/pages"
  pages=new
  [ "$stage" -eq 0 ] || pages=old
  staged="$($node "$lastjs" stage "$upload" "$keep" "$work/upload" "$pages" 2>&1)" || refuse "$staged"
  new_id="${staged%% *}"
  if [ "$stage" -eq 0 ] && [ "$onestep" -eq 0 ]; then
    # The new pages go online only when the new build's files already answer there (the first step made it so).
    fetch "https://$host/v/$new_id/app.js" > "$work/live-app" 2>/dev/null
    cmp -s "$work/live-app" "$upload/v/$new_id/app.js" || refuse "the new build's files are not online yet at '$host' (its app.js doesn't answer there): run 'update stage go' first and wait until check-live.sh says settled, or say 'onestep' to put the new pages online at once, which leaves the gap the two steps close"
  fi
  # The settings are the Worker's own, with the folder it serves swapped for this one.
  grep -Eq '^ *"directory": *"\./built-app",' "$repo/cloudflare/$config" || refuse "the settings' folder line is not the one this knows how to swap"
  sed "s#^\( *\"directory\": *\)\"\./built-app\"#\1\"$work/upload\"#" "$repo/cloudflare/$config" > "$work/wrangler.jsonc"
  grep -Fq "\"$work/upload\"" "$work/wrangler.jsonc" || refuse "the settings couldn't be pointed at the upload"
  upconfig="$work/wrangler.jsonc"
  keeps="build $(printf '%s' "$staged" | cut -d' ' -f2) beside the new build $(printf '%s' "$staged" | cut -d' ' -f1), pages of the $pages build"
fi

echo "Host:    $host (under $main)"
echo "Worker:  $worker"
echo "Commit:  $commit"
echo "Keeps:   $keeps"
if [ "$go" -eq 1 ]; then
  echo "Deploying."
  "$@" $wrangler deploy --config "$upconfig" --domain "$host" || exit 1
  if [ "$stage" -eq 0 ]; then
    # The next update keeps this build, and checks it against what is live then.
    $node "$lastjs" remember "$upload" "$keep" || { echo "It is online, but the build could not be kept for the next update." >&2; exit 1; }
  else
    echo "First step done: the pages are still the old ones. Wait until check-live.sh says settled, then run the same without 'stage'."
  fi
else
  echo "Dry run only: add the word 'go' to deploy."
  "$@" $wrangler deploy --config "$upconfig" --domain "$host" --dry-run
fi
