# Is the camp's Shoresh well

    sh skills/install-cloudflare/camp-health.sh

It changes nothing, and needs wrangler signed in (SKILL.md, step 3). It says which version runs,
checks the sign-in settings and asks the address as a stranger would, then sums up in `WELL` and
`NOT WELL` lines. Tell the person both, and what it didn't check. Each `NOT WELL` line says where to
look; if a stranger is answered, shut the site first ([remove.md](remove.md)).

## When someone says something went wrong

This copy shows **no support code**: nobody could look one up. Ask what they did and what the screen
said, run the check above, then look where the detail is:

1. The browser's console on that page (developer tools, **Console**) [not seen]. It can quote the
   camp's records, so read it there and copy none of it into messages or files.
2. The Worker's log, in the dashboard: **Workers & Pages**, `camp-scheduling`, **Observability**
   [not seen]. It says what was being done and what kind of failure, never who. `Refused:` lines say
   why someone wasn't let in.

If an update broke it, `deploy-camp.sh back` ([update.md](update.md), "A camp that won't open") puts
the version before back. Otherwise change the code (update.md), or shut the door
([remove.md](remove.md)).
