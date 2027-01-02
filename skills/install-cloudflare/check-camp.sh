#!/bin/sh
# Asks a camp's address, as a stranger with no sign-in, for what only its people may have. It changes
# nothing and needs no Cloudflare account.
#
#   sh check-camp.sh <address> [commit]   with a commit, it also proves which version answered
#
# It also says whether a browser is moved off plain http and told never to use it (account.md, "The
# secure address"): a NOTE line, which changes no end, when either isn't seen.
# Ends 0: every address sends a stranger to Cloudflare's sign-in, which says nothing about what is
# behind it. 2: a stranger is refused, but not sent to the sign-in (the person still has it to set
# up), or the version asked about can't be seen from outside the sign-in. 1: a stranger got something,
# another version answered, or it can't be told.
set -u
# Its own names, cleared: one the person's shell had exported would be handed on to what it starts.
unset address commit bad open answered unread readable major minor format what url got code \
  rest to said host plain hsts held moved shown

# Never `echo`, which reads \n and \0047 in what it is given. No control character in a value can
# start a line of its own.
say() { printf '%s' "$*" | LC_ALL=C tr '\000-\037\177' ' '; printf '\n'; }
stop() { say "STOPPED: $1 Next: $2" >&2; exit 1; }
{ [ $# -eq 1 ] || [ $# -eq 2 ]; } || stop "those aren't words this knows." "run 'sh check-camp.sh <address> [commit]'."
address="$1"
commit="${2-}"
case "$commit" in
  *[!0-9a-f]*) stop "that isn't a commit." "give the whole commit the upload printed." ;;
esac
[ $# -eq 1 ] || [ "${#commit}" -eq 40 ] || stop "that isn't a commit." "give the whole commit the upload printed."
case "$address" in
  "" | *[!a-z0-9.-]*) stop "that isn't an address alone." "give the bare name, such as camp.example.org." ;;
esac

bad=0
open=0
answered=0
unread=0
# curl says a response header only from 7.84.
readable=0
major="$(curl --version 2>/dev/null | sed -n '1s/^curl \([0-9]*\)\..*/\1/p')"
minor="$(curl --version 2>/dev/null | sed -n '1s/^curl [0-9]*\.\([0-9]*\).*/\1/p')"
if [ "${major:-0}" -gt 7 ] || { [ "${major:-0}" -eq 7 ] && [ "${minor:-0}" -ge 84 ]; }; then
  readable=1
fi
format='%{http_code}|%{redirect_url}|'
[ "$readable" -eq 0 ] || format="$format%header{camp-scheduling-version}|%header{strict-transport-security}"
hsts=""
# $1 what it is, $2 the URL, the rest curl's own arguments.
ask() {
  what="$1"
  url="$2"
  shift 2
  got="$(curl -sS --max-time 20 -o /dev/null -w "$format" "$@" "$url" 2>/dev/null)" || {
    say "FAIL  $what: no answer, so it can't be told"
    bad=1
    return
  }
  code="${got%%|*}"
  rest="${got#*|}"
  to="${rest%%|*}"
  said="${rest#*|}"
  held=""
  case "$said" in
    *"|"*)
      held="${said#*|}"
      said="${said%%|*}"
      ;;
  esac
  [ "$url" != "https://$address/" ] || [ -n "$hsts" ] || hsts="$held"
  host="${to#https://}"
  host="${host%%/*}"
  case "$code:$to" in
    30[2378]:https://*)
      case "$host" in
        # Anything else in it, and a browser may go somewhere other than it reads.
        *[!A-Za-z0-9.-]*) ;;
        *.cloudflareaccess.com)
          say "ok    $what: sent to Cloudflare's sign-in"
          return
          ;;
      esac
      say "FAIL  $what: sent somewhere else ($code)"
      bad=1
      ;;
    401:* | 403:* | 503:*)
      say "SHUT  $what: refused ($code), but not sent to the sign-in"
      open=1
      # Shoresh's own answer says which version gave it.
      if [ -n "$commit" ] && [ "$readable" -eq 0 ]; then
        unread=1
      elif [ -n "$commit" ]; then
        if [ "$said" = "$commit" ]; then
          answered=1
        else
          # What a site sent is shown only when it is a commit.
          shown="${said:+not a commit}"
          case "$said" in
            *[!0123456789abcdef]*) ;;
            ????????????????????????????????????????) shown="$said" ;;
          esac
          say "FAIL  $what: answered by version '${shown:-unsaid}', not the one asked about"
          bad=1
        fi
      fi
      ;;
    2??:*)
      say "FAIL  $what: a stranger was answered ($code)"
      bad=1
      ;;
    *)
      say "FAIL  $what: answered $code, so it can't be told"
      bad=1
      ;;
  esac
}

ask "the app" "https://$address/"
ask "who am I" "https://$address/me"
ask "the camp's records" "https://$address/camp/read" -X POST -H "Origin: https://$address" -H "Content-Type: application/json" --data '{"what":"camp"}'
ask "the app, with a made-up sign-in" "https://$address/" -H "Cf-Access-Jwt-Assertion: made.up.token"

# Over plain http nothing may be handed out; nothing answering at all is fine.
plain="$(curl -sS --max-time 20 -o /dev/null -w '%{http_code}|%{redirect_url}' "http://$address/" 2>/dev/null)"
moved=0
case "$plain" in
  30[18]"|https://$address/"*) moved=1 ;;
esac
case "${plain%%|*}" in
  2??)
    say "FAIL  plain http: a stranger was answered (${plain%%|*})"
    bad=1
    ;;
  *) say "ok    plain http: nothing handed out" ;;
esac
[ "$moved" -eq 1 ] || say "NOTE  secure address: plain http isn't sent on to https (account.md, 'The secure address')"
if [ "$readable" -eq 1 ]; then
  case "$hsts" in
    *max-age=[1-9]*) say "ok    secure address: browsers are told to use https only" ;;
    *) say "NOTE  secure address: browsers aren't told to use https only (account.md, 'The secure address')" ;;
  esac
fi

[ "$bad" -eq 0 ] || stop "a stranger was answered, another version answered, or it can't be told (FAIL above)." "if the only FAIL lines say 'no answer', wait up to 30 minutes and check again; if it still fails, or anything else failed, tell the person. Only if a stranger was answered and the camp is in use, shut the site (remove.md, 'When to shut')."
[ "$unread" -eq 0 ] || say "NEEDS YOU: this computer's curl is too old to read which version answered (7.84 is needed). Next: run this on one with a newer curl." >&2
if [ "$open" -ne 0 ]; then
  [ "$answered" -eq 0 ] || say "ok    version: commit $commit answered"
  say "NEEDS YOU: Shoresh is there and lets nobody in, and Cloudflare's sign-in is not in front of it. Next: the person sets it up (sign-in.md)." >&2
  exit 2
fi
[ "$unread" -eq 0 ] || exit 2
if [ -n "$commit" ]; then
  say "NEEDS YOU: every address sends a stranger to the sign-in, so which version answers can't be seen from outside. Next: the person signs in, opens https://$address/me and reads the 'camp-scheduling-version' response header in the browser's developer tools; it should be $commit." >&2
  exit 2
fi
say "DONE: every address sends a stranger to the sign-in."
say "Not seen: Shoresh's own settings behind the sign-in, who the sign-in lets in, and whether anyone gets in at all. Next: the person opens https://$address/ in a private window and signs in."
