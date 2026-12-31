#!/bin/sh
# Asks a camp's address, as a stranger with no sign-in, for what only its people may have. It changes
# nothing and needs no Cloudflare account.
#
#   sh check-camp.sh <address>
#
# Ends 0: every address sends a stranger to Cloudflare's sign-in. 2: a stranger is refused, but not
# sent to the sign-in (the person still has it to set up). 1: a stranger got something, or it can't be
# told.
set -u

# Where the app opens. The one place to change when it moves to the front.
app_path=/app/

stop() { echo "STOPPED: $1 Next: $2" >&2; exit 1; }
[ $# -eq 1 ] || stop "those aren't words this knows." "run 'sh check-camp.sh <address>'."
address="$1"
case "$address" in
  "" | *[!a-z0-9.-]*) stop "that isn't an address alone." "give the bare name, such as camp.example.org." ;;
esac

bad=0
open=0
# $1 what it is, $2 the URL, the rest curl's own arguments.
ask() {
  what="$1"
  url="$2"
  shift 2
  got="$(curl -sS --max-time 20 -o /dev/null -w '%{http_code} %{redirect_url}' "$@" "$url" 2>/dev/null)" || {
    echo "FAIL  $what: no answer, so it can't be told"
    bad=1
    return
  }
  code="${got%% *}"
  to="${got#* }"
  host="${to#https://}"
  host="${host%%/*}"
  case "$code:$to" in
    30[2378]:https://*)
      case "$host" in
        *.cloudflareaccess.com)
          echo "ok    $what: sent to Cloudflare's sign-in"
          return
          ;;
      esac
      echo "FAIL  $what: sent somewhere else ($code)"
      bad=1
      ;;
    401:* | 403:* | 503:*)
      echo "SHUT  $what: refused ($code), but not sent to the sign-in"
      open=1
      ;;
    2??:*)
      echo "FAIL  $what: a stranger was answered ($code)"
      bad=1
      ;;
    *)
      echo "FAIL  $what: answered $code, so it can't be told"
      bad=1
      ;;
  esac
}

ask "the app" "https://$address$app_path"
ask "the front page" "https://$address/"
ask "who am I" "https://$address/me"
ask "the camp's records" "https://$address/records/read" -X POST -H "Origin: https://$address" -H "Content-Type: application/json" --data '{}'
ask "the app, with a made-up sign-in" "https://$address$app_path" -H "Cf-Access-Jwt-Assertion: made.up.token"

# Over plain http nothing may be handed out; nothing answering at all is fine.
plain="$(curl -sS --max-time 20 -o /dev/null -w '%{http_code}' "http://$address$app_path" 2>/dev/null)"
case "$plain" in
  2??)
    echo "FAIL  plain http: a stranger was answered ($plain)"
    bad=1
    ;;
  *) echo "ok    plain http: nothing handed out" ;;
esac

[ "$bad" -eq 0 ] || stop "a stranger was answered, or it can't be told (FAIL above)." "shut it (remove.md) and tell the person; a new address may just need a few minutes."
if [ "$open" -ne 0 ]; then
  echo "NEEDS YOU: Shoresh is there and lets nobody in, and Cloudflare's sign-in is not in front of it. Next: the person sets it up (sign-in.md)." >&2
  exit 2
fi
echo "DONE: every address sends a stranger to the sign-in."
