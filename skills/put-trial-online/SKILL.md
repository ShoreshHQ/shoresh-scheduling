---
name: put-trial-online
description: Put Shoresh's open trial (the made-up camps at /try, static files only, no sign-in) online on a site's Cloudflare, check it, and take it down fast. Use only when Greg has decided to go online and named the site; never to rehearse, and never for the real app.
---

# Put the open trial online

The trial is static files in `cloudflare/trial/built`, served by a Worker with no code of ours
(`cloudflare/trial/wrangler.jsonc`). It lives on a path (`/try`) of a site another site owns, so
the one real risk is touching that site. Nothing here names a host or an account: Greg signs in to Cloudflare; an agent never does, and never accepts terms or types a password.
Whoever is doing it may delete the two routes at once if something is wrong (E1), and tells Greg
straight after.

Greg has decided to go online, at the site already named to the agent who does this; the steps
need not ask that again, only who decides what is left (the routes, the settings, taking it down).
The real app is never put on this hostname, not even to rehearse it.

## A. Look first, change nothing

1. Greg has said yes to going online, and named the hostname.
2. The hostname is proxied through Cloudflare, and `/try` and `/try/` show nothing the other site needs.
3. Write down every existing Worker route on it. Look for one that already covers `/try`.
4. Look for anything site-wide that would touch `/try`: redirects, header or cache rules, firewall
   challenges, an Access application, snippets.
5. Write down the current state of Always Use HTTPS, HSTS, Rocket Loader, Web Analytics, Zaraz, the
   tag gateway, Email Obfuscation, Bot Fight Mode and Network Error Logging.
6. In a private window, save the headers and cookies of the other site's home page and of `/tryouts`,
   to compare with later.
7. No Worker called `open-trial` exists already.

## B. Prepare

1. The change is merged with every check green. Work from that commit.
2. The trial's settings have no upload guard (the real Worker's keep theirs). Keep `workers_dev` and
   `preview_urls` false; add no `main`, bindings, `vars` or observability; write no host in the repository.
3. Build the core with the script, never with plain `cargo build`: in `core`,
   `./build-wasm.sh --features live --target-dir target/live`. Then in `cloudflare`, `npm ci` and
   `npm run trial:build`. Both builds refuse a core that names a folder of whoever built it.
4. Greg signs in to Cloudflare. Confirm it is the right account with `npx wrangler whoami`. At the
   end, `npx wrangler logout` only if the sign-in was made just for this.

## C. Set

1. Add a Configuration Rule for the path `/try` and paths starting `/try/`: Rocket Loader, Web
   Analytics, Zaraz, the tag gateway and Email Obfuscation off.
2. Add a Redirect Rule for http requests to `/try` or paths starting `/try/`: same host and path, to
   https, keeping the query, status 302 at first. Not "Always Use HTTPS", which covers the whole site.
   No HSTS, no Access.
3. Bot Fight Mode and Network Error Logging affect the whole site: do not change them without Greg.
4. Rehearse without uploading, in `cloudflare`, typing exactly this command (no script name and no
   `--assets`):
   `npx wrangler deploy --config trial/wrangler.jsonc --route '<host>/try' --route '<host>/try/*' --dry-run`
   It must say about 0.3 KiB total upload and "No bindings found". The real Worker's code would show
   about 3,600 KiB: if it does, stop.
5. Run it again without `--dry-run`. Exactly those two routes, never `/try*` (it would take `/tryouts`).

## D. Check straight after, in a private window

The first time, `/try` may answer the site's old 404 for about a minute while the address spreads. Wait
and look again before taking anything down.

1. `/try` goes to `/try/`, and `/try/small` to `/try/small/`, on the same host. `http://` goes to `https://`.
2. `/try/`, both camps, `page.js`, `page.css`, `engine.wasm`, a camp file and a font all carry the
   strict policy and `nosniff`. Pages also say `no-transform`.
3. `/try/nothing-here` is a 404.
4. No `set-cookie` (including `cf_clearance`) on `/try`. `nel` and `report-to` may be there from the
   site's own setting: that doesn't stop going live, and turning them off is Greg's choice.
5. The page source has no script except ours, the browser console shows no errors, and every request
   stays under `/try/`.
6. On a computer and a phone: choose a camp, Generate, reload, go Back.
7. The other site's home page and `/tryouts` match what was saved in A6. `/try` and `/tryouts` are
   already empty 404s, so tell them apart by our strict policy header: `/try/nothing-here` has it,
   `/tryouts` doesn't.
8. The Worker has exactly two routes and no `workers.dev` or preview address.
9. Share the address with its last slash (`<host>/try/`).

## E. Take it down fast

1. Cloudflare dashboard, Workers & Pages, `open-trial`, Settings, Domains & Routes: delete both
   routes. The other site answers `/try` again.
2. In a private window, check that `/try/` no longer has our strict policy header (it is an empty 404
   again) and the other site works.
3. Remove the Configuration Rule, and the HTTPS rule if one was added.
4. Delete the `open-trial` Worker once nobody needs it to find the cause.
5. Nothing of anyone's is stored with us. Tabs already open keep working until closed.
6. If the other site breaks, do step 1 first and look for the cause afterwards.

## F. Putting the full app at /try/ instead of the present trial

Same Worker, same two routes, same dry run; only what is built into `trial/built` differs.

1. Before building: run `npm run app:open-calls` (in `cloudflare/`) and read what still answers "That isn't
   here yet"; the reviewers' lists must be done and the walks green on the commit you build.
2. Build the engine for the browser: `core/build-wasm.sh --features live --target-dir target/live`.
3. `cd cloudflare && npm run app:online` builds the app into `trial/built` (the three camps and the
   choice page at `/try/`, every other file under `/try/v/<build id>/`, one `_headers`). Run
   Then check it: `node --test --import ./test/limit.ts test/app-online.test.ts`.
4. The dry run and the deploy are steps C4 and C5 above, unchanged.
5. Check it live with `sh skills/put-trial-online/check-live.sh <host>` (pages' strict policy and
   nosniff, one build id on every page, `/try/v/` files kept a year and compressed, 404s, redirects,
   http to https, no cookie). Then D4 to D9 by hand, on a phone too.
6. Go back to the present trial in one step: `npx wrangler rollback --config trial/wrangler.jsonc`
   (not tried yet; try it once on the first deploy). If that fails: `npm run trial:build` and deploy
   again with the same two routes.
7. A tab open across a deploy asks only for its own build's folder. Once an old folder is gone it may say
   a file didn't come; reloading fixes it. Kept work stays, as its key doesn't change between builds.

## Not covered here

Network Error Logging and Bot Fight Mode are whole-site settings and stay Greg's call. Menu names on
Cloudflare may differ slightly from those written here.
