# The Cloudflare part

A small program (a Cloudflare "Worker") that lets a camp's people in and keeps the camp's records in its
own database (a "Durable Object"). A week is worked out in the person's browser, by the same Rust core
every other place uses: the free plan gives a Worker too little time for it (below).

The app is its front page, at `/`: one camp of its own that starts empty and is kept on the server by the camp's
own object (`app/README.md`, "On a camp's own site"). It runs **only on the computer you start it on**. What comes
later, and what is only true of Cloudflare: `docs/conversion/cloudflare.md`.

## Run it

You need Node 22.19 or newer and the Rust in `core/rust-toolchain.toml`. It uses no Cloudflare
account and no real sign-in. On the shared Mac, `source ~/.profile` first.

```sh
# 1. Build the core (from core/): the tests' copy, and the page's, which says how a Generate is going
# (core/build-wasm.sh is cargo build -j 2 with the builder's folders written as /core, /cargo, /rustc)
./build-wasm.sh
./build-wasm.sh --features live --target-dir target/live

# 2. Start the Worker (from cloudflare/; the whole app is built with the repo's own packages, one folder up)
(cd .. && npm ci)
npm ci
npm run dev
```

It signs you in as a made-up owner, as Cloudflare Access would (`local/access.ts`), and says `Ready` with the
address. Open it in a browser. The camp is kept in `.wrangler/state` between runs;
`npm run dev -- --afresh` empties it. After changing anything in `app/`, `page/` or `../screens/`, start it again.

Ctrl+C stops the Worker; it stops by itself after an hour.

## The preview's choice of camp

The preview's first page (`app/README.md`) offers made-up camps, each a file in `trial/camps/` (plain data,
no code to change). It is static files, with no sign-in and no Worker of ours, and nothing is kept but in the
visitor's own browser tab.

## Check it

| Check                               | Command         |
| ----------------------------------- | --------------- |
| Strict TypeScript                   | `npm run types` |
| Strict lint, every warning an error | `npm run lint`  |
| Every test, below                   | `npm test`      |

CI runs all three on every change here, in `core/` or in `rulebook/` ("Cloudflare Worker, run
locally"; `docs/ci-setup.md`). The tests start the Worker in workerd, the program Cloudflare itself
runs Workers in, and talk to it over HTTP. The page's tests use the Chrome already on the computer
(`CHROME_PATH` says where, if it is somewhere unusual), with a new empty profile each time:

| Test                         | What it proves                                                                                                                                                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requests.test.ts`           | What it refuses (too big, another address or method), and that it still reads the camp afterwards                                                                                                                                      |
| `setup-store.test.ts`        | What every place that keeps setup must do, in records kept in the browser                                                                                                                                                              |
| `other-programs.test.ts`     | Every rulebook case with other programs, through the page's own request; and as a whole camp with a real second program                                                                                                                |
| `app-two-programs.test.ts`   | The app with two programs that share a dock: opened, built, changed by hand, published, restored, applied                                                                                                                              |
| `core-refuses.test.ts`       | The core stops or refuses part way through a save: nothing is kept, and the same save works later, in the tab                                                                                                                          |
| `by-hand-stand-in.test.ts`   | The stand-in the next two use does just the same                                                                                                                                                                                       |
| `by-hand.test.ts`            | Changing the open week by hand: each change, locks, Undo, the save queue, two people at once, what a cell offers                                                                                                                       |
| `by-hand-as-today.test.ts`   | 100 made-up afternoons of changes, slow saves, lost answers, someone else's changes and an activity deleted from setup, done in today's own week editor and the new one: the same requests, week, locks, Undo, questions and sentences |
| `migrations.test.ts`         | Tables brought up to date from each earlier step with a camp in them; a failed step put back; a newer camp left alone                                                                                                                  |
| `go-back.test.ts`            | Putting a camp back to an earlier time: who may, the 30 days, how to reverse it, and no save from before getting in; Cloudflare's history is a stand-in                                                                                |
| `web.test.ts`                | What a browser hears when the reply isn't the camp's own                                                                                                                                                                               |
| `base-path.test.ts`          | It answers only inside its own part of a site                                                                                                                                                                                          |
| `core.test.ts`               | If the core breaks part way, a fresh one is asked once more; and what the core itself refuses                                                                                                                                          |
| `time-limit.test.ts`         | A test file that never ends, even in its clean-up, is stopped after 3 minutes and named, with its Chrome and Worker ended; only `local/browser.ts` and `local/server.ts` start those (the lint holds it)                               |
| `ports.test.ts`              | The local Worker starts even when another program takes one of its ports first; a port asked for by number, or any other failure, still stops it at once                                                                               |
| `not-online.test.ts`         | It can't go online by accident                                                                                                                                                                                                         |
| `strict.test.ts`             | Each strict rule catches a deliberate mistake, and no comment can switch one off                                                                                                                                                       |
| `sign-in.test.ts`            | Nobody gets in without a genuine sign-in, a place on the list and a role that allows it ("What is defended")                                                                                                                           |
| `uploaded.test.ts`           | What would be uploaded is `src/worker.ts`, with nothing from `local/` in it, and lets only the owner in until the camp lists someone                                                                                                   |
| `open-week.test.ts`          | The open week by itself, with stand-in records: every state, two people saving at once, no answer, a sign-in that ended                                                                                                                |
| `as-today.test.ts`           | The new week says exactly what today's Salesforce screen says, for every rulebook week records can hold: today's own code is run beside it                                                                                             |
| `live-core.test.ts`          | The page's copy of the core builds every rulebook week byte for byte, and says what it is doing no faster than a person can follow                                                                                                     |
| `files.test.ts`              | The page's files come whole, only after sign-in, with the policy below                                                                                                                                                                 |
| `app-front.test.ts`          | The app at the front of a site in a real Chrome: at `/` and under a path, nothing asked for outside it, the policy stops what is written into the page                                                                                 |
| `records-in-browser.test.ts` | The preview's records (a camp kept in the visitor's tab) pass the shared cases, changes by hand and locks too, and survive a reload, unreadable kept text, and a browser that keeps nothing                                            |
| `trial-camps.test.ts`        | Whatever camps are in `trial/camps/`: fit the records, no broken link, use every kind of setup between them, and the Rust core and today's engine build the same week from each                                                        |
| `rulebook-in-tab.test.ts`    | Every rulebook week camp records can hold: saved and read back in the tab                                                                                                                                                              |
| `kept-camp.test.ts`          | The whole camp on the server: saved, read back, refused, cut off by a crash or sent twice                                                                                                                                              |
| `choice-page.test.ts`        | The preview's choice of camp in a real Chrome: keyboard, high contrast, 768 wide, Back, the dot field, a slow font                                                                                                                     |
| `choice-build.test.ts`       | The choice's styles and headers, and what may be in its script                                                                                                                                                                         |
| `big-camp.test.ts`           | A 600-camper, 8-week camp saved whole and opened in pieces, rows each elective action writes, and what a day's limit says                                                                                                              |
| `who-may.test.ts`            | Who may open and save the camp: signed out, not listed, a scheduler, an admin, the owner; the list the camp keeps, read afresh for each request                                                                                        |

## What is here

A browser test waits for the thing itself (the card can be pressed, a frame was drawn, the font arrived),
never for a guessed time (the one exception is a wait to see that nothing moves, which has no event to watch and so keeps a fixed window), and never assumes a mouse: Chrome on GitHub's Linux says it has none, so
`startBrowser()` sets "a mouse" (or "touch": `startBrowser("touch")`) itself. Three browser tests failed
there for these reasons, only on Linux (the keys came before the cards were shown, the page took the
computer for a touch screen, and a cell scrolled behind the times column was judged as if seen).

| Path                                                            | What it does                                                                                                                                                                                                                                        |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/core/core.ts`                                              | The one doorway to the Rust core, for the page's background worker and the tests                                                                                                                                                                    |
| `src/worker.ts`                                                 | What Cloudflare runs                                                                                                                                                                                                                                |
| `src/requests/requests.ts`                                      | Every request's path: sign-in, person, address, role                                                                                                                                                                                                |
| `src/access/own-page.ts`                                        | Whether a change came from Shoresh's own page                                                                                                                                                                                                       |
| `src/access/sign-in.ts`                                         | Checks Access's token; `src/access/keys.ts` holds the team's keys                                                                                                                                                                                   |
| `src/access/people.ts`                                          | Who the camp lets in; `src/access/roles.ts` says what each may do                                                                                                                                                                                   |
| `src/settings.ts`                                               | What the camp's owner sets                                                                                                                                                                                                                          |
| `src/requests/records-door.ts`                                  | How `POST /camp/...` takes a request and answers it                                                                                                                                                                                                 |
| `src/storage/camp.ts`                                           | The camp's Durable Object                                                                                                                                                                                                                           |
| `src/storage/kept-camp.ts`                                      | A whole camp as its app keeps it: seasons, weeks and every family's rows                                                                                                                                                                            |
| `src/storage/migrations.ts`                                     | The tables, in numbered steps                                                                                                                                                                                                                       |
| `../screens/records/`                                           | What a screen asks and what every place answers (`../screens/README.md`)                                                                                                                                                                            |
| `src/requests/base-path.ts`                                     | Which addresses are the Worker's                                                                                                                                                                                                                    |
| `page/`                                                         | The page: draws what `../screens/week/` says, and runs the core in a background worker so it never freezes                                                                                                                                          |
| `build/page.ts`, `build/carried.ts`                             | Packs the app into the one file the Worker holds, and builds the parts of the preview's choice page (`npm run page`; `npm run dev` and the tests do it themselves). Today's own styles, tokens and fonts are read from `../force-app`, never copied |
| `src/page/page.ts`, `src/page/packed.ts`                        | Gives out the page's files with their headers; how they are packed                                                                                                                                                                                  |
| `build/trial.ts`, `trial/`, `../screens/records/in-browser.ts`  | The preview's choice of camp: its build, its camps (data), its settings and styles; the records kept in the visitor's tab                                                                                                                           |
| `bench/`                                                        | Three made-up camps, for tests and for `npm run dev`                                                                                                                                                                                                |
| `wrangler.jsonc`                                                | The Worker's settings                                                                                                                                                                                                                               |
| `src/requests/body.ts`, `src/requests/replies.ts`, `src/log.ts` | A request's bytes up to a limit; the Worker's own answers; what a failure leaves in the log: its kind, never a name or camp data                                                                                                                    |
| `local/`                                                        | Starts it on this computer, with a made-up Access, people and camp, and a door to its tables (`local/worker.ts`, never uploaded); stops anything that would upload it                                                                               |

`BASE_PATH` in `wrangler.jsonc` says where on its site the Worker lives: `/`, or a path such as
`/try` when something else serves the rest. Under `/try` it answers `/try/me`, never `/tryout`.

## Who gets in, and what they may do

Shoresh keeps no passwords. Cloudflare Access signs people in, and gives each request a signed token
that says who it is. The Worker lets a request in only when all of these are true, in this order:

1. The token is genuine: signed by the camp's own Access team, for this app, not expired.
2. Shoresh knows the person: the owner named at install, or someone on the camp's list.
3. The person's role allows it.

Anything else is refused in one plain sentence. Why goes to the Worker's own log, with no names.

| May                                            | Admin | Scheduler |
| ---------------------------------------------- | ----- | --------- |
| See the camp and its schedules (`seeCamp`)     | Yes   | Yes       |
| Set up, build, change, publish (`changeCamp`)  | Yes   | Yes       |
| Accept Shoresh's terms (`acceptTerms`)         | Yes   | No        |
| See and change who may use it (`choosePeople`) | Yes   | No        |
| Save or open the camp file (`useCampFile`)     | Yes   | No        |

These are today's roles for people on Salesforce: the admin, and the Shoresh Scheduler permission set
(`docs/conversion/core.md`, section 5). `src/access/roles.ts` is the only table, and every address in
`src/requests/requests.ts` must name what it needs. Nothing accepts terms yet.

The camp file holds the whole camp, campers' names and all. Opening one is refused by the server to anyone
but an admin. Saving one is held by the button alone: a scheduler's page already loads the whole camp to
work with, so the server can't refuse that read without breaking scheduling.

**The camp keeps its list of people with its records**, in the Durable Object (`person`,
`src/storage/migrations.ts`). It is read afresh for every request and never held on to: someone taken off it
is refused at their next request. A camp starts with nobody on it. An admin adds, changes and removes
people in Settings, People (`src/requests/people.ts`, `app/page/people.ts`); the owner can't be removed or
lowered.

The owner setting stays an admin whatever the list says, and is known without reading it, so whoever
holds the camp's Cloudflare account can always get back in, even when the list can't be read. Anyone
else is then refused, as if something broke. The sign-in tests use a made-up list instead
(`local/server.ts`).

### What the camp's owner sets

Three settings, made in the Cloudflare dashboard. The clicks, and the Access application they come
from, are in `../skills/install-cloudflare/sign-in.md`, part of the skill that installs a camp's own
copy (`SKILL.md` there). It has never been run on a real account.

| Setting              | What it is                                                              |
| -------------------- | ----------------------------------------------------------------------- |
| `ACCESS_TEAM_DOMAIN` | `https://<team>.cloudflareaccess.com`, with no `/` at the end           |
| `ACCESS_AUD`         | The application's AUD tag                                               |
| `OWNER_EMAIL`        | One whole email address: the owner's, as they sign in to Access with it |
| `GO_BACK`            | Leave it out. `on` lets the owner put the camp back to an earlier time  |

A missing or wrong one of the first three lets nobody in. `GO_BACK` is for a rescue (`docs/conversion/cloudflare.md`, "Putting a camp back"). None goes in this repository; `keep_vars` in `wrangler.jsonc`
keeps them when a newer Shoresh is put over it.

### What is defended

Tests are in `sign-in.test.ts` unless named.

| Threat                                               | What stops it                                                                                                                                                                    | Test                                                                                               |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Someone gets round Access and asks the Worker itself | No token, no answer, at any address                                                                                                                                              | "every address asks for a sign-in first"                                                           |
| A made-up or changed token                           | The signature is checked with the team's published keys, by RS256 only, whatever the token says                                                                                  | "the sign-in": another key, alg none, swapped, tampered                                            |
| A real token from another app or team, or an old one | Audience, issuer, expiry and start are checked                                                                                                                                   | "the sign-in": for another app, another team, expired                                              |
| A plain email header or cookie says who it is        | Neither is read                                                                                                                                                                  | "refused: none, whatever the plain email header..."                                                |
| Access changes its keys, or takes one back           | A new key is fetched when first seen; an old one is dropped within the hour                                                                                                      | "the team's keys": when changed                                                                    |
| Access is down or slow                               | One try of 3 seconds, then 10 seconds' rest; keys held longer than an hour are not trusted. Refused, never let in                                                                | "the team's keys": when Access gives..., never answers                                             |
| Made-up key names used to flood Access               | The same 10 seconds' rest limits repeats. It doesn't limit a burst: requests that come before Access's first answer ask once each at most. People whose key is held still get in | "made-up key names can't make the Worker ask again...", "...sent at once ask once each at most..." |
| A huge token, or two in one header                   | Over 16 KB is refused before any of it is decoded; two are not one token                                                                                                         | "the sign-in": longer than 16 KB, two good ones                                                    |
| The list has the owner as less than an admin         | The owner setting wins, and they are listed once                                                                                                                                 | "the owner stays an admin, listed once..."                                                         |
| An answer or a log line gives people away            | Browsers keep no answer (`no-store`, `nosniff`); the log says why or what kind of error, never who; the list shows emails and roles only                                         | "no answer or refusal is kept...", "why goes to the log...", "when something breaks..."            |
| What is uploaded has the local stand-ins in it       | It is built and run by itself: only `src/`, `../screens/records/` and `../screens/setup/`, the built page, the owner alone on a new camp's list, the real clock                  | `uploaded.test.ts`                                                                                 |
| Access lets in someone the camp didn't list          | Shoresh's own list, whole emails only; an unknown role or a person listed twice is refused, and the kept list can hold neither                                                   | "refused everywhere"; `who-may.test.ts`                                                            |
| A scheduler does what only an admin may              | The roles table, read in one place                                                                                                                                               | "may do just what the table says"                                                                  |
| Someone taken off the list still gets in             | The list is read for each request, never held on to                                                                                                                              | `who-may.test.ts`, "someone taken off it..."                                                       |
| A browser says someone else saved the camp           | The person comes from the checked sign-in alone, and the Worker tells the records                                                                                                | `who-may.test.ts`, "what the browser says..."                                                      |
| Another way to the records                           | `src/requests/requests.ts` is the only one: every address is a route there and names what it needs                                                                               | `who-may.test.ts`; "every address asks for a sign-in first"                                        |
| A setting is missing or mistyped                     | Nobody is let in                                                                                                                                                                 | "missing or wrong settings let nobody in"                                                          |
| Another site sends a change as a signed-in person    | A change must name Shoresh's own site (`Origin`) and be JSON, which a form or link can't send                                                                                    | "a request that isn't from Shoresh's own page"; `uploaded.test.ts`, "a change from..."             |
| It goes online by accident                           | The next section                                                                                                                                                                 | `not-online.test.ts`                                                                               |
| The page's files are a way round sign-in             | They are answered by `src/requests/requests.ts` like any address, after sign-in, and need `seeCamp`. Browsers may keep them but ask again each time                              | `files.test.ts`; `uploaded.test.ts`, "gives none of the page's files..."                           |
| A script put into the page, by a name or otherwise   | A strict policy: only the page's own files, nothing inline, nothing from elsewhere, never inside another site's frame. WebAssembly is the one thing let in. Names go in as text  | `files.test.ts`; `app-front.test.ts`, "stops scripts and styles..."                                |

**Not defended: a script running on the same site.** When Shoresh lives at a path such as `/try`, the
rest of the site is, to a browser, the same place. A harmful script on the public page could act as a
signed-in person who opens it. Nothing the Worker checks can tell them apart. A camp's real Shoresh
should have an address of its own (one only it uses, on the camp's domain).

**No library checks the token.** It is one algorithm and four claims, so `src/access/sign-in.ts` and
`src/access/keys.ts` use the crypto built into the platform. `jose`, the library in Cloudflare's example, is well
kept, but would be the Worker's only outside code, for the part that matters most.

## It can't go online by accident

Putting it online is the decision of whoever's account it is: Greg's for this project, the camp's for
its own copy. There is one way up,
`../skills/install-cloudflare/deploy-camp.sh`, which uploads only when told `go` with the code its
look printed. People start it as `./shoresh install` or `update`. Three things stop
every other way, and `not-online.test.ts` holds each:

1. **Wrangler's build stops**, and with it the upload, unless `local/server.ts` started a `dev` or the
   deploy script started a `deploy` (`local/only-local.ts`). So `wrangler deploy`,
   `versions upload` and any `wrangler dev` typed by hand stop. `wrangler dev --remote`, which runs
   the code on Cloudflare, is one of those, but it may sign in to Cloudflare first, so don't type it.
   The tests never run it, only plain `wrangler dev`, which the stop can't tell from it.
2. **The Worker refuses every request** (503) unless it was told it runs on this computer (by
   `local/server.ts`) or was put online by the deploy script.
3. **It has no web address of its own:** in `wrangler.jsonc`, `workers_dev` and `preview_urls` are
   off, there is no route, and nothing is marked `remote`. The deploy script names the address.

These stop accidents, not someone who edits the files, imitates the script or turns it on in
Cloudflare's dashboard.

`npm run dev` and `npm test` start wrangler with an empty home folder and without
the computer's `CLOUDFLARE_` and `CF_` settings, so a login saved by `wrangler login` is not used.
Wrangler typed by hand does use it. The Worker they start listens on this computer only (127.0.0.1).

## Does it fit Cloudflare's limits?

**A week can't be built on the free plan's processor time, so the Worker builds none.** That is why the week
is worked out in the person's browser, and why there is no cap on a camp's size.

Cloudflare's published limits, read 2026-12-24
([limits](https://developers.cloudflare.com/workers/platform/limits/),
[prices](https://developers.cloudflare.com/workers/platform/pricing/)):

|                          | Free   | Paid                                  |
| ------------------------ | ------ | ------------------------------------- |
| Processor time a request | 10 ms  | 30 seconds, or up to 5 minutes if set |
| Memory                   | 128 MB | 128 MB                                |

Measured on GitHub's Linux machine while the Worker still built weeks (2026-12-24, CI run 51597749226): each
build after the first took 76 ms for a 60-cell camp and 958 ms for an 840-cell one. What keeping a camp costs:
`docs/conversion/cloudflare.md`, "What it costs".

## What it depends on

Eight packages, each pinned to one version, with their own `package-lock.json`. None is in the Worker
itself or its page, which are only the files in `src/`, `page/` and `../screens/`, today's own styles
and fonts, and the core (which the page runs, not the Worker). The page's tests drive Chrome with Node's own WebSocket, so they add none.

| Package                       | Why                                                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wrangler`                    | Cloudflare's own tool: builds the Worker and runs it in workerd                                                                                               |
| `esbuild`, `miniflare`        | The parts of wrangler that build a Worker and run it, for `uploaded.test.ts`; `esbuild` also builds the page. Keep both at the versions wrangler itself names |
| `typescript`                  | The strict type check. 6.0, because the lint rules can't read 7 yet                                                                                           |
| `@cloudflare/workers-types`   | What a Worker can use, for that check                                                                                                                         |
| `@types/node`                 | The same for the tests and tools, which run in Node                                                                                                           |
| `eslint`, `typescript-eslint` | The strict lint                                                                                                                                               |

Wrangler's reports to Cloudflare are off: usage in `wrangler.jsonc` (`send_metrics`), and usage,
error reports and its look-up of where you are in `local/server.ts`. Start it with `npm run dev`,
not `npx wrangler dev`, which would skip the last two.
