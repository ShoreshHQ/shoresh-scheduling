#!/bin/sh
# Looks at what an address gives out and says what is wrong. It changes nothing.
#   sh check-live.sh <host>          the host's name only, such as try.example.org (the app at its root)
#   PREFIX=/try sh check-live.sh <host>     the present trial, at /try/ of a site
#   MAIN=www.example.org sh check-live.sh <host>   also looks that /try and /try/ of that site lead here
#   ALSO_BUILD=<build name> sh check-live.sh <host>   also looks that this other build's files answer (the one
#                                      kept beside the live one in an update, or the new one in its first step)
# Needs curl. It prints one line for each thing looked at: ok, or WRONG with what it saw.
#
# Right after an update, Cloudflare's machines don't all hold the same files for a minute or two, so one look
# can say WRONG for something that is about to be right. This looks again until it has SETTLE_LOOKS clean looks
# in a row (default 3), SETTLE_PAUSE seconds apart (default 10), and says WRONG only when it has not got them within
# SETTLE_LIMIT seconds (default 300): a real fault never gets clean looks and ends as WRONG, with what the last
# look saw. SETTLE_LOOKS=1 SETTLE_LIMIT=0 is one look, as before. All of these are whole numbers of seconds
# (looks at least 1). Every request waits at most CHECK_MAX_TIME seconds (default 10), and one look at most
# SETTLE_LOOK_MAX (default 120), so a machine that does not answer ends as WRONG and does not hang this.
# SCHEME=http (and a host with its port) is for trying this on this computer first (npm run app).
whole() { # name value: a whole number of seconds, or a plain refusal
  case "$2" in
    "" | *[!0-9]*) echo "$1 must be a whole number of seconds, not '$2'"; exit 2 ;;
  esac
}
if [ -z "${LOOKING-}" ]; then
  looks="${SETTLE_LOOKS:-3}"
  limit="${SETTLE_LIMIT:-300}"
  pause="${SETTLE_PAUSE:-10}"
  lookmax="${SETTLE_LOOK_MAX:-120}"
  whole SETTLE_LOOKS "$looks"; whole SETTLE_LIMIT "$limit"; whole SETTLE_PAUSE "$pause"; whole SETTLE_LOOK_MAX "$lookmax"
  whole CHECK_MAX_TIME "${CHECK_MAX_TIME:-10}"
  [ "$looks" -ge 1 ] || { echo "SETTLE_LOOKS must be at least 1"; exit 2; }
  log="$(mktemp)" || exit 2
  start="$(date +%s)"
  clean=0
  count=0
  while :; do
    count=$((count + 1))
    LOOKING=1 sh "$0" "$@" > "$log" &
    pid=$!
    ( sleep "$lookmax"; kill "$pid" ) >/dev/null 2>&1 &
    killer=$!
    wait "$pid"
    code=$?
    kill "$killer" >/dev/null 2>&1
    if [ "$code" -ge 128 ]; then echo "WRONG  a look took longer than $lookmax seconds: something did not answer" >> "$log"; code=1; fi
    if [ "$code" -eq 2 ]; then cat "$log"; rm -f "$log"; exit 2; fi
    if [ "$code" -eq 0 ]; then clean=$((clean + 1)); else clean=0; fi
    if [ "$clean" -ge "$looks" ]; then
      cat "$log"; rm -f "$log"
      echo "Settled: $clean clean looks in a row (look $count)."
      exit 0
    fi
    if [ $(($(date +%s) - start)) -ge "$limit" ]; then
      cat "$log"; rm -f "$log"
      echo "Not settled after look $count: no $looks clean looks in a row within $limit seconds. What the last look saw is above."
      exit 1
    fi
    if [ "$code" -eq 0 ]; then
      echo "look $count: clean ($clean of $looks in a row); looking again in $pause seconds"
    else
      why="$(grep -m1 '^WRONG' "$log" | cut -c1-120)"
      [ -n "$why" ] || why="ended with code $code and no WRONG line"
      echo "look $count: not clean yet ($why); looking again in $pause seconds"
    fi
    sleep "$pause"
  done
fi
curl() { command curl --max-time "${CHECK_MAX_TIME:-10}" "$@"; }
host="$1"
scheme="${SCHEME:-https}"
p="${PREFIX-}"
case "$host" in
  "" | */*) echo "Give the host's name only, such as www.example.org"; exit 2 ;;
  *:*) [ "$scheme" = http ] || { echo "Give the host's name only, such as www.example.org"; exit 2; } ;;
esac
base="$scheme://$host"
bad=0
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
trap 'exit 143' INT TERM

say() { # ok|WRONG, what, detail
  if [ "$1" = ok ]; then echo "ok     $2"; else echo "WRONG  $2: $3"; bad=1; fi
}
head_of() { # the headers, lower case, of a request: path, then any curl options
  p="$1"; shift
  curl -sS -o /dev/null -D - "$@" "$base$p" | tr 'A-Z' 'a-z' | tr -d '\r'
}
has() { printf '%s\n' "$1" | grep -q "$2"; }

# The pages: strict policy, nothing may rewrite them, and they are looked at again each time.
build=""
for page in "$p/" "$p/small/" "$p/medium/" "$p/blank/"; do
  h="$(head_of "$page")"
  has "$h" '^http/[0-9.]* 200' && say ok "$page answers" || say WRONG "$page answers" "$(printf '%s' "$h" | head -1)"
  has "$h" "^content-security-policy: default-src 'none'" && say ok "$page has the strict policy" || say WRONG "$page has the strict policy" "none"
  has "$h" '^x-content-type-options: nosniff' && say ok "$page nosniff" || say WRONG "$page nosniff" "missing"
  has "$h" '^cache-control: .*no-transform' && has "$h" '^cache-control: .*must-revalidate' && say ok "$page is looked at again, and not changed on the way" || say WRONG "$page cache-control" "$(printf '%s' "$h" | grep '^cache-control' | head -1)"
  has "$h" '^set-cookie' && say WRONG "$page has no cookie" "a cookie is set" || say ok "$page sets no cookie"
done

# Every file a page asks for is in one folder for one build, and is kept for a year.
curl -sS "$base$p/small/" > "$tmp/small.html"
build="$(grep -o 'v/[0-9a-f]\{12\}/' "$tmp/small.html" | sort -u)"
[ "$(printf '%s\n' "$build" | grep -c .)" = 1 ] && say ok "the camp's page names one build ($build)" || say WRONG "the camp's page names one build" "$build"
for other in "$p/" "$p/medium/" "$p/blank/"; do
  now="$(curl -sS "$base$other" | grep -o 'v/[0-9a-f]\{12\}/' | sort -u)"
  [ "$now" = "$build" ] && say ok "$other names the same build" || say WRONG "$other names the same build" "$now"
done
# A page that still names the build kept beside is one from a machine that has not switched yet.
if [ -n "${ALSO_BUILD-}" ] && [ "$build" = "v/$ALSO_BUILD/" ]; then
  say WRONG "the pages name the new build" "they still name build $ALSO_BUILD (a machine that has not switched, or the wrong build was given)"
fi
id="$(printf '%s' "$build" | sed 's#^v/##; s#/$##')"
for file in app.js opening.js app.css core-worker.js file-worker.js sheetjs.js engine.wasm camps/small.json camps/blank.json licences.txt files/inter-latin-400-normal.woff2; do
  h="$(head_of "$p/v/$id/$file" -H 'accept-encoding: br, gzip')"
  has "$h" '^http/[0-9.]* 200' || { say WRONG "$file answers" "$(printf '%s' "$h" | head -1)"; continue; }
  has "$h" '^cache-control: public, max-age=31536000, immutable' && say ok "$file kept for a year" || say WRONG "$file cache-control" "$(printf '%s' "$h" | grep '^cache-control' | head -1)"
  has "$h" "^content-security-policy: default-src 'none'" || say WRONG "$file has the strict policy" "missing"
  has "$h" '^x-content-type-options: nosniff' || say WRONG "$file nosniff" "missing"
  has "$h" '^set-cookie' && say WRONG "$file has no cookie" "a cookie is set"
  case "$file" in
    *.js | *.css | *.wasm | *.json | *.txt)
      has "$h" '^content-encoding: \(br\|gzip\|zstd\)' && say ok "$file is squeezed" || say WRONG "$file is squeezed" "no content-encoding" ;;
  esac
done

# The build kept beside this one (an update keeps the one before; its first step holds the new one): its
# files answer, and are kept a year. Pages never name it, so this is the only place it is looked at.
if [ -n "${ALSO_BUILD-}" ]; then
  case "$ALSO_BUILD" in
    *[!0-9a-f]* | "") say WRONG "ALSO_BUILD is a build's name" "$ALSO_BUILD" ;;
    *)
      for also in app.js opening.js app.css core-worker.js engine.wasm camps/small.json licences.txt; do
        h="$(head_of "$p/v/$ALSO_BUILD/$also")"
        has "$h" '^http/[0-9.]* 200' && has "$h" '^cache-control: public, max-age=31536000, immutable' && say ok "$also of build $ALSO_BUILD answers" || say WRONG "$also of build $ALSO_BUILD answers" "$(printf '%s' "$h" | head -1)"
        has "$h" "^content-security-policy: default-src 'none'" && has "$h" '^x-content-type-options: nosniff' && say ok "$also of build $ALSO_BUILD has the strict policy and nosniff" || say WRONG "$also of build $ALSO_BUILD has the strict policy and nosniff" "missing"
      done ;;
  esac
fi

# Addresses that are not there are 404, and the last slash is added.
for none in "$p/nothing-here" "$p/nothing-here/" "$p/v/" "$p/v/$id/" "$p/v/000000000000/app.js" "$p/v/$id/nothing.js" "$p/_headers" "$p/try/"; do
  h="$(head_of "$none")"
  has "$h" '^http/[0-9.]* 404' && say ok "$none is 404" || say WRONG "$none is 404" "$(printf '%s' "$h" | head -1)"
  # A file missing for a moment in a deploy must not be kept as missing.
  # (Cloudflare's header rules go by address: a made-up file in this build's own folder is 404 and
  # "kept a year" there, so those are left out. Another build's address must not be kept.)
  case "$none" in
    "$p/v/$id/"*) ;;
    *) has "$h" '^cache-control: .*\(immutable\|max-age=[1-9]\)' && say WRONG "$none (404) is not kept" "$(printf '%s' "$h" | grep '^cache-control')" ;;
  esac
done
for slash in "$p/small" "$p/medium" "$p/blank"; do
  h="$(head_of "$slash")"
  has "$h" "^location: \(https://$host\)\?$slash/\$" && say ok "$slash goes to $slash/" || say WRONG "$slash goes to $slash/" "$(printf '%s' "$h" | head -2 | tr '\n' ' ')"
done
if [ "$scheme" = https ]; then
  curl -sS -o /dev/null -D - "http://$host$p/" | tr 'A-Z' 'a-z' | tr -d '\r' | grep -q '^location: https://' && say ok "http goes to https" || say WRONG "http goes to https" "no redirect: add this address's own redirect rule (part F5), never the whole site's"
fi

# A 404 and a slash redirect are looked at too: a page or a file that is not there must not go out bare.
for odd in "$p/nothing-here" "$p/small"; do
  h="$(head_of "$odd")"
  has "$h" "^content-security-policy: default-src 'none'" && say ok "$odd has the strict policy" || say WRONG "$odd has the strict policy" "missing"
  has "$h" '^x-content-type-options: nosniff' && say ok "$odd nosniff" || say WRONG "$odd nosniff" "missing"
done

# Nothing but ours runs in a page: no script the site or Cloudflare puts in (Rocket Loader, Web Analytics,
# Zaraz, the tag gateway), no mail obfuscation. Ours come from this build's own folder.
for page in "$p/" "$p/small/" "$p/medium/" "$p/blank/"; do
  curl -sS "$base$page" > "$tmp/page.html"
  scripts="$(grep -io '<script[^>]*>' "$tmp/page.html" | grep -v "src=\"\(\.\./\)\?v/[0-9a-f]\{12\}/" || true)"
  [ -z "$scripts" ] && say ok "$page has only our scripts" || say WRONG "$page has only our scripts" "$(printf '%s' "$scripts" | head -2 | tr '\n' ' ')"
  grep -qi 'cdn-cgi\|rocket-loader\|zaraz\|__cf_email__\|beacon.min.js' "$tmp/page.html" && say WRONG "$page has nothing put in by Cloudflare" "found a Cloudflare script or mark: part F5's Configuration Rule" || say ok "$page has nothing put in by Cloudflare"
done

# What the site itself keeps: its own home page is not ours.
h="$(head_of "$p/small/")"
for header in nel report-to; do
  has "$h" "^$header:" && echo "note   $header is set by the site itself; turning it off is Greg's choice"
done

# The site that used to hold it only leads here: /try and /try/ (not /tryouts) go to this address.
if [ -n "${MAIN:-}" ]; then
  for from in /try /try/; do
    h="$(curl -sS -o /dev/null -D - "$scheme://$MAIN$from" | tr 'A-Z' 'a-z' | tr -d '\r')"
    has "$h" "^location: $scheme://$host/\?\$" && say ok "$MAIN$from leads to $host" || say WRONG "$MAIN$from leads to $host" "$(printf '%s' "$h" | head -2 | tr '\n' ' ')"
  done
  h="$(curl -sS -o /dev/null -D - "$scheme://$MAIN/tryouts" | tr 'A-Z' 'a-z' | tr -d '\r')"
  has "$h" "^location: $scheme://$host" && say WRONG "$MAIN/tryouts is left alone" "it leads here" || say ok "$MAIN/tryouts is left alone"
fi

[ "$bad" = 0 ] && echo "Everything looked at is as it should be." || echo "Something is WRONG (above): take it down (part E or F8) if it is more than a wording."
exit "$bad"
