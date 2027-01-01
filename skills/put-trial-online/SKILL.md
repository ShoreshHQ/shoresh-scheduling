---
name: put-trial-online
description: Put Shoresh's open trial online on a site's Cloudflare (parts A to E: the made-up camps at /try, static files only), or the full app at its own subdomain (part F), check it, and take it down fast. Use only when Greg has decided to go online and named the site; never to rehearse, and never with real campers: only made-up camps go on these addresses.
---

# Put the open trial online

The trial is static files in `cloudflare/trial/built`, served by a Worker with no code of ours
(`cloudflare/trial/wrangler.jsonc`). It lives on a path (`/try`) of a site another site owns, so
the one real risk is touching that site. Nothing here names a host or an account: Greg signs in to Cloudflare; an agent never does, and never accepts terms or types a password.
Whoever is doing it may delete the two routes at once if something is wrong (E1), and tells Greg
straight after.

Greg has decided to go online, at the site already named to the agent who does this; the steps
need not ask that again, only who decides what is left (the routes, the settings, taking it down).
Only made-up camps go on this hostname (the present trial's or part F's), never real ones, not even to rehearse.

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
3. Build the core with the script, never with plain `cargo build` (it takes a turn: run it through
   `skills/helper-brief/heavy-lock.sh run`): in `core`,
   `./build-wasm.sh --features live --target-dir target/live`. Then in `cloudflare`, `npm ci` and
   `npm run trial:build`. Both builds refuse a core that names a folder of whoever built it.
4. Greg signs in to Cloudflare. Confirm it is the right account with `npx wrangler whoami`; never paste its
   output into a file, a message, a note or a pull request (it names the account). At the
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
6. On a computer: choose a camp, Generate, reload, go Back. Desktop only, no phones (Greg, 2026-11-10, 2026-12-30); 768 is the narrowest.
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

## F. The full app at its own address (a subdomain of the site)

The full app is not put at `/try` of the main site. It is a Worker of its own, `open-preview`
(`cloudflare/trial/wrangler.app.jsonc`), at the root of a subdomain of the domain Greg owns, so
a page of the main site can't read a camp kept in the tab (each address keeps its own). The present
trial and its Worker `open-trial` are not touched until part F8 says so. The real addresses are not
written in this public repo: whoever deploys sets them once, from Greg's decision (the wiki's plan page
holds them), and everything below says `$PREVIEW_HOST`:

    PREVIEW_HOST=<the subdomain Greg chose, such as try.example.org>
    MAIN_HOST=<the site's own address, such as example.org>

Nothing here needs a paid plan or a second domain: a Worker's custom domain and a single redirect rule
are free. If any screen asks to upgrade or to buy something, stop and tell Greg. No account id, key or
address of a person goes in a file; Greg signs in to Cloudflare, an agent never does.

1. **Look first, change nothing.** First `npx wrangler whoami` (in `cloudflare/`; Greg signs in, an agent never
   does) and read which account it is signed in to; the account must be the one that owns `$MAIN_HOST`'s
   domain (the dashboard's Websites list shows it under that account). If not, stop. Then, in the Cloudflare
   dashboard for the domain, the host free: no DNS record or Worker
   already uses `$PREVIEW_HOST`; no Worker is called `open-preview`; `/try` and `/try/` on `$MAIN_HOST`
   are served by `open-trial` (the present trial) and by nothing else; write down the redirect rules
   that exist. Whole-site settings (Always Use HTTPS, HSTS, Bot Fight Mode, Network Error Logging,
   Rocket Loader, Zaraz) are written down and left as they are.
2. **Before building.** Run `npm run app:open-calls` (in `cloudflare/`) and read what still answers
   "That isn't here yet"; the reviewers' lists are done and the walks are green on the commit built.
3. **Build.** `core/build-wasm.sh --features live --target-dir target/live`, then `cd cloudflare &&
npm run app:online` (the app at the root of `trial/built-app`: the choice page, `/small/`, `/medium/`,
   `/blank/`, and every other file under `/v/<build>/`). Check it:
   `node --test --import ./test/limit.ts test/app-online.test.ts`. That folder holds the one new build; an
   update's upload with the build before it is laid out by `cloudflare/app/keep-last.ts` (tested in
   `test/app-keep-last.test.ts`), which `deploy-preview.sh` runs.
4. **Deploy only with the script.** Never run `wrangler deploy --domain` by hand: run with no one at the keyboard,
   Wrangler asks nothing and replaces a host or DNS record that already exists, so a mistyped address could take
   over the main site. From a clean checkout of the merged commit, with the build above made from it (and from a
   clean tree: `app:online` records that too):
   `sh skills/put-trial-online/deploy-preview.sh "$PREVIEW_HOST" "$MAIN_HOST" "<words only the main site's home page has>"`
   is a dry run. It prints the host, the Worker's name (`open-preview`) and the commit, and refuses before Wrangler
   starts: a host with anything but lower-case letters, digits, dots and hyphens (a newline too); the main host, its
   www, or anything but one name directly under it; a main host that doesn't answer with those words (so a bare
   suffix such as co.uk can't pass); a working tree with changes; files not built from this commit, or from a
   tree with changes; DNS that can't be read or answers anything but NXDOMAIN or an empty NOERROR (server failure
   and refused are refusals) for A, AAAA and CNAME; a host with no record that answers over https anyway; and a
   host that has a record or answers, unless it serves this preview (a tag in its first page's head, outside any
   comment) and the word `update` is given. Wrangler's own dry run shows neither the host nor the Worker's name,
   and passes an empty host. Wrangler is started with a clean environment: its sign-in and the path only.
   It also refuses words with an empty or blank line, a Worker not named exactly `open-preview`, a `.env`,
   `.env.*` or `.dev.vars` file under `cloudflare/` (git ignores them; Wrangler reads them), a leftover
   `PREVIEW_DEPLOY_REPO` with `go`, and, by asking Wrangler read-only for the Worker's deployments
   (`wrangler deployments list --name open-preview`, which, when there is none, exits 1 with the line "This Worker does not exist on
   your account. [code: 10007]", seen against Cloudflare; only that line counts as "none"), a first deploy when the signed-in account already has
   the Worker (it is online somewhere) and `update` when it has not. If Wrangler can't answer, it refuses. Check
   the same by eye in the dashboard (step 1: no Worker called `open-preview`). If the script refuses, stop and tell Greg; don't work around it.

   An `update` also keeps the build that is live beside the new one (see step 5 and step 9). So it refuses, in a
   sentence, unless the kept copy of the build now live is there (`$PREVIEW_KEEP`, default `~/.open-preview-kept`),
   its files hash to its build's name (a build's name is the hash of its files, so altered, missing or extra files
   are caught), and it is what the live address gives now: the first page names that build, and every page is the
   same bytes as the kept page. It never rebuilds the old build. Its `_headers` are only read for the order of its
   pages, so a later change of the header rules never blocks an update; the first step puts today's rules on the old
   pages too. `$PREVIEW_KEEP` must be a full path of a folder of its own (not `/`, the home folder or anything in a
   repo; links are followed). Every run (a dry run too) checks it before Wrangler starts: it must be missing, empty or
   hold only a kept copy's own pages, `_headers` and `v/<build>/`, and anything else stops the run with a sentence
   and nothing is deleted. Keeping a copy is the only thing that writes there (new copy made whole beside, old moved
   aside, new moved in, old removed), so a stop leaves one whole copy.

   If the copy is missing (the first update after this was added, or a new computer), make it once, with the only
   writer. Commits from before this was added don't have it, so build in a separate worktree at the commit that is
   live (the build log says which) and run the script from the checkout you deploy from, with full paths: in the old
   worktree run `npm ci` in `cloudflare/`, build its core (`core/build-wasm.sh --features live --target-dir
target/live`, so a stale core can't be shipped), then `npm run app:online` in `cloudflare/`; then
   `node <this checkout>/cloudflare/app/keep-last.ts remember <old worktree>/cloudflare/trial/built-app "$PREVIEW_KEEP"`
   (with `PREVIEW_KEEP` set to the full path). A build of a commit has the same name everywhere, so a copy of the
   wrong commit is refused by its name, not accepted. A `go` keeps the new build for the next update; a first deploy
   needs nothing kept.

5. **Deploy.** The same command with the word `go` after the words (`... "<words>" go`). Only the first
   deploy is without `update`: always say `update` for a later version, and only at the host the preview is
   on now. Wrangler makes the DNS record for the custom domain. An update's upload holds the new build **and the
   build live now** (`/v/<new>/` and `/v/<old>/`, the old one the exact kept bytes), and rules that name both;
   never a third (the one before is dropped at the next update). Do an update in two steps (recommended; why in step 9):
   - **First step:** `... "<words>" update stage go`. The pages stay the old ones; both builds' files are put
     there. Then `ALSO_BUILD=<the new build, the one after "beside the new build" in the "Keeps:" line> sh skills/put-trial-online/check-live.sh "$PREVIEW_HOST"`,
     which looks again until it has three clean looks in a row (about a minute; up to five), and says that the new
     build's files answer (the pages must still name the old build). Only when it says "Settled" go on.
   - **Second step:** `... "<words>" update go`. The pages now name the new build; the old build's files are still
     there. Then `ALSO_BUILD=<the old build> sh skills/put-trial-online/check-live.sh "$PREVIEW_HOST"` the same way:
     it is WRONG while any page still names the old build (a machine that has not switched), so "Settled"
     means the switch has reached what was looked at.
     `update go` refuses unless the new build's `app.js` already answers at the host with the same bytes (which
     the first step makes so), and refuses a build that is already live. `update onestep go` puts the new pages
     online at once on purpose, when the first step can't be done, and leaves the whole gap (step 9).
     Then, for this address only (a rule whose test is "host equals `$PREVIEW_HOST`"), never for the whole site:
   - a Configuration Rule turning Rocket Loader, Web Analytics, Zaraz, the tag gateway and Email
     Obfuscation off;
   - a Redirect Rule sending `http` to `https`, same host and path, keeping the query (not "Always Use
     HTTPS", which covers the whole site; no HSTS).
     Check at once: `sh skills/put-trial-online/check-live.sh "$PREVIEW_HOST"` (it looks again until three clean
     looks in a row, ten seconds apart, within five minutes: right after an update the machines don't agree for
     a minute or two, and a real fault never gets clean looks and ends as WRONG; `SETTLE_LOOKS`, `SETTLE_PAUSE` and
     `SETTLE_LIMIT` change that, `SETTLE_LOOKS=1 SETTLE_LIMIT=0` is one look; the pages' strict policy and
     nosniff, also on a 404 and on a slash redirect, one build everywhere, `/v/` files kept a year and squeezed,
     404s, redirects, http to https, only our scripts and nothing put in by Cloudflare, no cookie). It answers
     WRONG for http that doesn't go to https and for any script that isn't ours: fix the rule, not the check.
     Desktop only, no phones (Greg, 2026-11-10, 2026-12-30); 768 is the narrowest.
     Then, in a private window on a computer, and once at 768 wide (the browser's responsive
     mode): choose a camp, Generate, reload, go
     Back; the console shows no errors; no request leaves `$PREVIEW_HOST`; no `Cookie` header is sent with a
     request (a cookie of the main site set for all its subdomains would be).
     After it is live: `$MAIN_HOST` itself is unchanged (its home page and other pages look and answer as
     before; the redirect of step 6 is not made yet), and `open-preview` holds exactly one domain,
     `$PREVIEW_HOST` (Workers & Pages, `open-preview`, Settings, Domains & Routes).
6. **Lead people there.** Dashboard, Rules, Redirect Rules, one rule: when the host is `$MAIN_HOST` and
   the path is exactly `/try` or exactly `/try/`, redirect (static) to `https://$PREVIEW_HOST/`, status
   302 (301 only after Greg has seen it work for a while). Never "starts with /try": it would take
   `/tryouts`. Redirect rules run before Workers, so `open-trial` stops answering those two paths and
   nothing else. Check: `MAIN=$MAIN_HOST sh skills/put-trial-online/check-live.sh "$PREVIEW_HOST"`.
   Then try the redirect once, its undo (step 8) and `wrangler rollback` (step 8) before it is relied on.
7. **Share** `https://$PREVIEW_HOST/`.
8. **The way back, one step each.**
   - Back to the present trial: disable that one redirect rule. `open-trial` still has its two routes
     and answers `/try` again as before.
   - Take the preview down: delete the Custom Domain of `open-preview` (Workers & Pages, `open-preview`,
     Settings, Domains & Routes), which also removes its DNS record, then delete the Worker, and remove the
     two rules of F5. The preview address then answers nothing. The certificate made for the name is not
     taken back by this, and the name can show in the public certificate logs for good.
   - Roll the preview back to its last build: `npx wrangler rollback --config trial/wrangler.app.jsonc`
     (not tried; try it once on the first deploy). Fallback: build the earlier commit and deploy again. A
     rollback puts back the earlier upload, which holds the build before it; the kept copy then no longer
     matches what is live, so the next `update` refuses until it is made again (step 4).
9. **Updates and the machines that disagree.** Cloudflare's machines don't all get a new upload at the same moment
   (its documentation says "up to a few seconds"; on 2026-12-26 it was one to two minutes, and a fixed wait or one
   look at one place proves nothing). Each holds only its own upload's files. There are two ways a page can be
   left asking for a file that machine lacks:
   - _An old page, on a machine that has the new upload._ The upload holds the old build too, so its files are
     there. Solved by keeping the build before (the old page's own files).
   - _A new page, on a machine that still has the old upload._ The new build is not there yet. Keeping the old
     build does not solve it. The two steps do: step one puts both builds' files there while the pages are still
     the old ones, and check-live waits until the site has settled; only then step two switches the pages. A
     machine that is late with step two serves the old pages, and the old build is still in its upload.
     This is what Cloudflare's own documentation advises ("deploy the current HTML with both releases' assets
     first, then change the HTML in a later deployment"). Version affinity and gradual deployments are not used:
     they split traffic between versions, which is more skew rather than less, and need the second build kept
     anyway; they are free but add moving parts for no gain here.
   - **What can still happen.** (1) A page two updates old (a tab left open across two updates) asks for a build
     that has been dropped: reload fixes it; keeping only one build is the choice, so this lasts as long as the tab
     stays open, not a minute. (2) "Settled" is three clean looks in a row from here, not a look at every machine:
     a machine nobody looked at could still lag, for the same few seconds to two minutes, with a small chance
     that a new page is served by it before it has the new files. (3) The one-step update (`update onestep go`) has the
     whole gap: for up to a couple of minutes, new pages on a machine with the old upload get 404 for their
     files, which is what happened on 2026-12-26. It clears by itself.
     A tab open across an update keeps working on what it has already loaded (the page, its script, the camp, and the
     engine, which the page starts fetching as it opens). The build before is still there for files the tab had not
     asked for yet, such as the reader of imported files; after a second update it is gone, and reloading fixes it. After a reload the camp is as it was: a camp is kept in its tab by the camp's own name, not
     by a build's address, and is used again while the camp's own file is unchanged. When a new version changes a
     made-up camp's file, the page says once "This camp was updated, so it's back to how it started." (a camp whose kept changes really can't be read says "Your changes in this tab couldn't be read, so this camp is back to how it started."). A reload keeps a camp, and
     closing the tab erases nothing sooner: a camp is erased a day after it was chosen (`door/shared/tab.ts`), and the
     first page says so once. The camp is sealed and kept on the visitor's disk, and it is erased only when the
     preview is next opened in that browser: a camp whose tab was closed and whose preview is not opened again stays on
     the disk, unreadable without its key (which went with the tab), until then.
   - **A version that keeps something new in a camp** (a mark, a kind of row an earlier build can't read). An
     earlier build takes such a camp for a damaged one and starts it again, and the visitor's changes are lost.
     So it goes online in two updates, in this order, never in one:
     1. The version that only _reads_ the new thing, in an update of its own, both steps of F5. For cells
        changed by hand that is pull request 925: online alone, before anything that writes the new marks.
     2. `check-live.sh` says "Settled" with every page naming that build.
     3. Only then the version that _writes_ it (for cells changed by hand, the one that stops locking them).
     4. From then on never roll back, or deploy an earlier commit, past the build of point 1.
        `wrangler rollback` goes back one upload; look at which build that holds first.

     Where an earlier build can't be made to read it, raise `FORMAT` in `cloudflare/app/door/shared/shelf.ts` as well: from
     pull request 925 on, a page that meets a higher number says "Your camp didn't open. It was saved by a newer
     Shoresh. Reload to open it." and leaves the camp whole. Builds from before it don't look at the number.
10. When Greg decides to retire the present trial, take `open-trial`'s two routes away (part E) after the
    redirect has been seen working. That is a separate decision.

## Not covered here

Network Error Logging and Bot Fight Mode are whole-site settings and stay Greg's call. Menu names on
Cloudflare may differ slightly from those written here.
