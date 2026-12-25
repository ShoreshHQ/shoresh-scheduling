#!/bin/sh
# Looks at what a site gives out at /try/ and says what is wrong. It changes nothing.
#   sh check-live.sh <host>          the host's name only, such as www.example.org
# Needs curl. It prints one line for each thing looked at: ok, or WRONG with what it saw.
# SCHEME=http (and a host with its port) is for trying this on this computer first (npm run app).
host="$1"
scheme="${SCHEME:-https}"
case "$host" in
  "" | */*) echo "Give the host's name only, such as www.example.org"; exit 2 ;;
  *:*) [ "$scheme" = http ] || { echo "Give the host's name only, such as www.example.org"; exit 2; } ;;
esac
base="$scheme://$host"
bad=0
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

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
for page in /try/ /try/small/ /try/medium/ /try/blank/; do
  h="$(head_of "$page")"
  has "$h" '^http/[0-9.]* 200' && say ok "$page answers" || say WRONG "$page answers" "$(printf '%s' "$h" | head -1)"
  has "$h" "^content-security-policy: default-src 'none'" && say ok "$page has the strict policy" || say WRONG "$page has the strict policy" "none"
  has "$h" '^x-content-type-options: nosniff' && say ok "$page nosniff" || say WRONG "$page nosniff" "missing"
  has "$h" '^cache-control: .*no-transform' && has "$h" '^cache-control: .*must-revalidate' && say ok "$page is looked at again, and not changed on the way" || say WRONG "$page cache-control" "$(printf '%s' "$h" | grep '^cache-control' | head -1)"
  has "$h" '^set-cookie' && say WRONG "$page has no cookie" "a cookie is set" || say ok "$page sets no cookie"
done

# Every file a page asks for is in one folder for one build, and is kept for a year.
curl -sS "$base/try/small/" > "$tmp/small.html"
build="$(grep -o 'v/[0-9a-f]\{12\}/' "$tmp/small.html" | sort -u)"
[ "$(printf '%s\n' "$build" | grep -c .)" = 1 ] && say ok "the camp's page names one build ($build)" || say WRONG "the camp's page names one build" "$build"
for other in /try/ /try/medium/ /try/blank/; do
  now="$(curl -sS "$base$other" | grep -o 'v/[0-9a-f]\{12\}/' | sort -u)"
  [ "$now" = "$build" ] && say ok "$other names the same build" || say WRONG "$other names the same build" "$now"
done
id="$(printf '%s' "$build" | sed 's#^v/##; s#/$##')"
for file in app.js opening.js app.css core-worker.js engine.wasm camps/small.json camps/blank.json licences.txt files/inter-latin-400-normal.woff2; do
  h="$(head_of "/try/v/$id/$file" -H 'accept-encoding: br, gzip')"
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

# Addresses that are not there are 404, and the last slash is added.
for none in /try/nothing-here /try/nothing-here/ /try/v/ "/try/v/$id/" "/try/v/000000000000/app.js" "/try/v/$id/nothing.js" /try/_headers; do
  h="$(head_of "$none")"
  has "$h" '^http/[0-9.]* 404' && say ok "$none is 404" || say WRONG "$none is 404" "$(printf '%s' "$h" | head -1)"
done
for slash in /try /try/small /try/medium /try/blank; do
  h="$(head_of "$slash")"
  has "$h" "^location: \(https://$host\)\?$slash/\$" && say ok "$slash goes to $slash/" || say WRONG "$slash goes to $slash/" "$(printf '%s' "$h" | head -2 | tr '\n' ' ')"
done
if [ "$scheme" = https ]; then
  curl -sS -o /dev/null -D - "http://$host/try/" | tr 'A-Z' 'a-z' | tr -d '\r' | grep -q '^location: https://' && say ok "http goes to https" || say WRONG "http goes to https" "no redirect"
fi

# What the site itself keeps: its own home page is not ours.
h="$(head_of /try/small/)"
for header in nel report-to; do
  has "$h" "^$header:" && echo "note   $header is set by the site itself; turning it off is Greg's choice"
done

[ "$bad" = 0 ] && echo "Everything looked at is as it should be." || echo "Something is WRONG (above): take /try down (part E) if it is more than a wording."
exit "$bad"
