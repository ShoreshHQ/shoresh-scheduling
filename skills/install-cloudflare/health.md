# Is the camp's Shoresh well

From the code's top folder:

    sh skills/install-cloudflare/camp-health.sh

It changes nothing, and needs wrangler signed in (SKILL.md, step 3). It says which version runs,
checks the sign-in settings and asks the address as a stranger would, then sums up in `WELL` and
`NOT WELL` lines. Tell the person both, and what it didn't check, at once; ask them to confirm the
account it names is the camp's, without holding the result for that. A version other than this
copy's commit is not a fault. Each `NOT WELL` line says where to look; if a stranger is answered,
shut the site first ([remove.md](remove.md), "When to shut").

## When someone says something went wrong

This copy shows **no support code**: nobody could look one up. Ask what they did and what the screen
said, run the check above, then look where the detail is:

1. The browser's console on that page (developer tools, **Console**) [not seen]. It can quote the
   camp's records, so read it there and copy none of it into messages or files.
2. The Worker's log, in the dashboard: **Workers & Pages**, `camp-scheduling`, **Observability**
   [not seen]. It says what was being done and what kind of failure, never who. `Refused:` lines say
   why someone wasn't let in.

If nobody changed anything and it broke, look at that log, at whether the free plan's day is used up
(past a free limit requests fail) and at [Cloudflare's status](https://www.cloudflarestatus.com).

If an update broke it, see [update.md](update.md), "A camp that won't open". Otherwise change the
code (update.md). Shut only as [remove.md](remove.md), "When to shut", says.
