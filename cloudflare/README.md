# The Cloudflare part

A small program (a Cloudflare "Worker") that builds a camp's week with the same Rust core every
other place uses, and keeps the camp's records in its own database (a "Durable Object"). Send it a
made-up camp; it sends back the week, byte for byte what the shared rulebook expects. Or open the app
in a browser, on a camp of its own.

**On Cloudflare a camp's week will be worked out in the person's browser**, as it is in Salesforce
today: the free plan gives a Worker too little time for it (below). So `POST /week` stays only as the
proof that the core runs, byte for byte, in the program Cloudflare runs Workers in. What a Worker is
for here is the camp's records, for the people the camp let in.

The app is its front page, at `/`: one camp of its own that starts empty and is kept on the server by the camp's
own object (`app/README.md`, "On a camp's own site"). It runs **only on the computer you start it on**. What comes
later, and what is only true of Cloudflare: `docs/conversion/cloudflare.md`.

## Run it

You need Node 22.19 or newer and the Rust in `core/rust-toolchain.toml`. It uses no Cloudflare
account and no real sign-in. On the shared Mac, `source ~/.profile` first.

```sh
# 1. Build the core (from core/): the Worker's copy, and the page's, which says how a Generate is going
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

The core can be asked by itself too. In another window, from `cloudflare/`, build the
benchmark's small made-up camp:

```sh
(printf '{"call":"generate","camp":'; cat bench/camps/small.json; printf '}') |
  curl --data-binary @- -H 'Origin: http://127.0.0.1:8787' -H 'Content-Type: application/json' \
    http://127.0.0.1:8787/week
```

The week comes back as JSON. Ctrl+C stops the Worker; it stops by itself after an hour.

## The open trial

The same page with made-up camps, for anyone: no sign-in, no Worker of ours, nothing kept but in the
visitor's own browser tab (`docs/conversion/cloudflare.md`, "Built: the open trial"). It is its own
build, with its own settings (`trial/wrangler.jsonc`), and runs on this computer only.

```sh
npm run trial              # builds it into trial/built, and serves it at http://127.0.0.1:8788/try
npm run trial:build -- /play   # only builds it, under another base path
```

`/try` opens on a choice of camp; each camp is a file in `trial/camps/` (plain data, no code to
change). A week built in a camp stays through a reload and a trip back to the choice, and is gone when
the tab closes. The tests (`trial-camps.test.ts`, `trial-page.test.ts`, `trial-build.test.ts`,
`records-in-browser.test.ts`) are in the table below.

## Check it

| Check                                          | Command           |
| ---------------------------------------------- | ----------------- |
| Strict TypeScript                              | `npm run types`   |
| Strict lint, every warning an error            | `npm run lint`    |
| Every test, below                              | `npm test`        |
| What a week costs, against Cloudflare's limits | `npm run measure` |

CI runs all four on every change here, in `core/` or in `rulebook/` ("Cloudflare Worker, run
locally"; `docs/ci-setup.md`). The tests start the Worker in workerd, the program Cloudflare itself
runs Workers in, and talk to it over HTTP. The page's tests use the Chrome already on the computer
(`CHROME_PATH` says where, if it is somewhere unusual), with a new empty profile each time:

| Test                         | What it proves                                                                                                                                                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `week.test.ts`               | Every week case in the shared rulebook, through the Worker, byte for byte                                                                                                                                                              |
| `requests.test.ts`           | What it refuses (not JSON, no camp, a number for an id, another call, too big), in whose words, and that it still builds right afterwards                                                                                              |
| `records.test.ts`            | What every place that keeps records must do; every rulebook week they can hold, saved and read back; saves that are wrong, cut off by a crash, or sent twice                                                                           |
| `setup-store.test.ts`        | What every place that keeps setup must do, in the browser and in the camp's tables; a save cut off at any table or by a crash; who may; the biggest request                                                                            |
| `other-programs.test.ts`     | Every rulebook case with other programs, through the page's own request; and as a whole camp with a real second program                                                                                                                |
| `app-two-programs.test.ts`   | The app with two programs that share a dock: opened, built, changed by hand, published, restored, applied                                                                                                                              |
| `core-refuses.test.ts`       | The core stops or refuses part way through a save: nothing is kept, and the same save works later, in the camp's tables and in the tab                                                                                                 |
| `by-hand-records.test.ts`    | What every place that keeps records must do with a change by hand, a Lock and an Unlock, in the camp's own store                                                                                                                       |
| `by-hand-stand-in.test.ts`   | The stand-in the next two use does just the same                                                                                                                                                                                       |
| `by-hand.test.ts`            | Changing the open week by hand: each change, locks, Undo, the save queue, two people at once, what a cell offers                                                                                                                       |
| `by-hand-as-today.test.ts`   | 100 made-up afternoons of changes, slow saves, lost answers, someone else's changes and an activity deleted from setup, done in today's own week editor and the new one: the same requests, week, locks, Undo, questions and sentences |
| `migrations.test.ts`         | Tables brought up to date from each earlier step with a camp in them; a failed step put back; a newer camp left alone                                                                                                                  |
| `web.test.ts`                | What a browser hears when the reply isn't the camp's own                                                                                                                                                                               |
| `base-path.test.ts`          | It answers only inside its own part of a site                                                                                                                                                                                          |
| `core.test.ts`               | If the core breaks part way, a fresh one is asked once more                                                                                                                                                                            |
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
| `records-in-browser.test.ts` | The trial's records (a camp kept in the visitor's tab) pass the same shared cases as the camp's store, changes by hand and locks too, and survive a reload, unreadable kept text, and a browser that keeps nothing                     |
| `trial-camps.test.ts`        | Whatever camps are in `trial/camps/`: fit the records, no broken link, use every kind of setup between them, and the Rust core and today's engine build the same week from each                                                        |
| `trial-page.test.ts`         | The trial in a real Chrome: the choice, each camp's address, Back, reload, the week kept in the tab, no request outside `/try`, phone width, high contrast, the note at the bottom                                                     |
| `trial-build.test.ts`        | The trial's files, headers and settings: static only, strict policy, nothing of the real records' web code in it or of the trial's in the real page, no way to upload it by accident                                                   |
| `who-may.test.ts`            | Who may open and save the records: signed out, not listed, a scheduler, an admin, the owner; the list the camp keeps, read afresh for each request                                                                                     |

## What is here

A browser test waits for the thing itself (the card can be pressed, a frame was drawn, the font arrived),
never for a guessed time (the one exception is a wait to see that nothing moves, which has no event to watch and so keeps a fixed window), and never assumes a mouse: Chrome on GitHub's Linux says it has none, so
`startBrowser()` sets "a mouse" (or "touch": `startBrowser("touch")`) itself. Three trial tests failed
there for these reasons, only on Linux (the keys came before the cards were shown, the page took the
computer for a touch screen, and a cell scrolled behind the times column was judged as if seen).

| Path                                                                                  | What it does                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/core/core.ts`                                                                    | The one doorway to the Rust core; everything else asks through it                                                                                                                                                                               |
| `src/worker.ts`                                                                       | What Cloudflare runs                                                                                                                                                                                                                            |
| `src/requests/requests.ts`                                                            | Every request's path: sign-in, person, address, role                                                                                                                                                                                            |
| `src/access/own-page.ts`                                                              | Whether a change came from Shoresh's own page                                                                                                                                                                                                   |
| `src/access/sign-in.ts`                                                               | Checks Access's token; `src/access/keys.ts` holds the team's keys                                                                                                                                                                               |
| `src/access/people.ts`                                                                | Who the camp lets in; `src/access/roles.ts` says what each may do                                                                                                                                                                               |
| `src/settings.ts`                                                                     | What the camp's owner sets                                                                                                                                                                                                                      |
| `src/requests/week.ts`                                                                | `POST /week`: builds a week; `src/requests/status.ts` its status                                                                                                                                                                                |
| `src/requests/records-door.ts`                                                        | `POST /records/...` for a week and `POST /setup/...` for a season's setup                                                                                                                                                                       |
| `src/storage/camp.ts`                                                                 | The camp's Durable Object                                                                                                                                                                                                                       |
| `src/storage/camp-week.ts`                                                            | A week opened from its tables; a built one, a change by hand or a lock saved                                                                                                                                                                    |
| `src/storage/camp-setup.ts`                                                           | A season's setup in its tables                                                                                                                                                                                                                  |
| `src/storage/kept-camp.ts`                                                            | A whole camp as its app keeps it: seasons, weeks and every family's rows                                                                                                                                                                        |
| `src/storage/migrations.ts`                                                           | The tables, in numbered steps                                                                                                                                                                                                                   |
| `../screens/records/`                                                                 | What a screen asks and what every place answers (`../screens/README.md`)                                                                                                                                                                        |
| `src/requests/base-path.ts`                                                           | Which addresses are the Worker's                                                                                                                                                                                                                |
| `page/`                                                                               | The page: draws what `../screens/week/` says, and runs the core in a background worker so it never freezes                                                                                                                                      |
| `build/page.ts`, `build/carried.ts`                                                   | Packs the app into the one file the Worker holds, and builds the parts of the open trial's page (`npm run page`; `npm run dev` and the tests do it themselves). Today's own styles, tokens and fonts are read from `../force-app`, never copied |
| `src/page/page.ts`, `src/page/packed.ts`                                              | Gives out the page's files with their headers; how they are packed                                                                                                                                                                              |
| `build/trial.ts`, `trial/`, `../screens/records/in-browser.ts`                        | The open trial: its build, its camps (data), its settings and styles; the records kept in the visitor's tab                                                                                                                                     |
| `bench/`                                                                              | The measuring, and the three made-up camps it uses                                                                                                                                                                                              |
| `wrangler.jsonc`                                                                      | The Worker's settings                                                                                                                                                                                                                           |
| `src/core/engine.ts`, `src/requests/body.ts`, `src/requests/replies.ts`, `src/log.ts` | The core as this Worker loads it; a request's bytes up to a limit; the Worker's own answers; what a failure leaves in the log: its kind, never a name or camp data                                                                              |
| `local/`                                                                              | Starts it on this computer, with a made-up Access, people and camp, and a door to its tables (`local/worker.ts`, never uploaded); stops anything that would upload it                                                                           |

`BASE_PATH` in `wrangler.jsonc` says where on its site the Worker lives: `/`, or a path such as
`/try` when something else serves the rest. Under `/try` it answers `/try/week`, never `/tryout`.

## Who gets in, and what they may do

Shoresh keeps no passwords. Cloudflare Access signs people in, and gives each request a signed token
that says who it is. The Worker lets a request in only when all of these are true, in this order:

1. The token is genuine: signed by the camp's own Access team, for this app, not expired.
2. Shoresh knows the person: the owner named at install, or someone on the camp's list.
3. The person's role allows it.

Anything else is refused in one plain sentence. Why goes to the Worker's own log, with no names.

| May                                           | Admin | Scheduler |
| --------------------------------------------- | ----- | --------- |
| See the camp and its schedules (`seeCamp`)    | Yes   | Yes       |
| Set up, build, change, publish (`changeCamp`) | Yes   | Yes       |
| Accept Shoresh's terms (`acceptTerms`)        | Yes   | No        |
| See who may use Shoresh (`choosePeople`)      | Yes   | No        |

These are today's roles for people on Salesforce: the admin, and the Shoresh Scheduler permission set
(`docs/conversion/core.md`, section 5). `src/access/roles.ts` is the only table, and every address in
`src/requests/requests.ts` must name what it needs. Nothing accepts terms or changes the list yet.

**The camp keeps its list of people with its records**, in the Durable Object (`person`,
`src/storage/migrations.ts`). It is read afresh for every request and never held on to: someone taken off it
is refused at their next request. A camp starts with nobody on it. **No screen or address changes it
yet; that comes later.**

The owner setting stays an admin whatever the list says, and is known without reading it, so whoever
holds the camp's Cloudflare account can always get back in, even when the list can't be read. Anyone
else is then refused, as if something broke. The sign-in tests use a made-up list instead
(`local/server.ts`).

### What the camp's owner sets

For the go-live step; nothing can be put online yet. Screen names are from Cloudflare's own pages, read
2026-12-24, and haven't been clicked through. In the Cloudflare dashboard:

1. **Zero Trust**, **Settings**: note the team domain, `<team>.cloudflareaccess.com`.
2. **Zero Trust**, **Access controls**, **Applications**, **Create new application**,
   **Self-hosted and private**, **Add public hostname**: choose the domain. A real camp gets a hostname
   of its own (`docs/conversion/cloudflare.md`, "Before a real camp uses it"); a path (`try`, for
   `BASE_PATH` `/try`) is only for the open trial with made-up camps, never the real app.
3. Under **Access policies**, a policy that allows the emails of the people who may use Shoresh.
   Never "everyone". Choose a **Session Duration**, such as 24 hours, then **Create**.
4. **Edit** the application, **Advanced settings**, **Cookie settings**: turn on **HttpOnly** and the
   cookie's path, and set **SameSite** to **Lax**.
5. In the same place, **Additional settings**: copy the Application Audience (AUD) tag, 64 letters
   and numbers.
6. **Workers & Pages**, the Worker, **Settings**, **Variables and Secrets**, **Add** each of these
   three, then **Deploy**:

| Setting              | What it is                                                              |
| -------------------- | ----------------------------------------------------------------------- |
| `ACCESS_TEAM_DOMAIN` | `https://<team>.cloudflareaccess.com`, with no `/` at the end           |
| `ACCESS_AUD`         | The tag from step 5                                                     |
| `OWNER_EMAIL`        | One whole email address: the owner's, as they sign in to Access with it |

A missing or wrong one lets nobody in. None goes in this repository; `keep_vars` in `wrangler.jsonc`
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
| What is uploaded has the local stand-ins in it       | It is built and run by itself: only `src/`, `../screens/records/` and `../screens/setup/`, the built page and the core, the owner alone on a new camp's list, the real clock     | `uploaded.test.ts`                                                                                 |
| Access lets in someone the camp didn't list          | Shoresh's own list, whole emails only; an unknown role or a person listed twice is refused, and the kept list can hold neither                                                   | "refused everywhere"; `who-may.test.ts`                                                            |
| A scheduler does what only an admin may              | The roles table, read in one place                                                                                                                                               | "may do just what the table says"                                                                  |
| Someone taken off the list still gets in             | The list is read for each request, never held on to                                                                                                                              | `who-may.test.ts`, "someone taken off it..."                                                       |
| A browser says someone else saved a week             | The person comes from the checked sign-in alone, and the Worker tells the records                                                                                                | `who-may.test.ts`, "what the browser says..."                                                      |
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

Putting it online is Greg's decision, in a step of its own. Until then, three things stand in the
way, and `not-online.test.ts` holds each:

1. **Wrangler's build stops**, and with it the upload, unless `local/server.ts` started it
   (`local/only-local.ts`). That covers `deploy`, `versions upload` and any `wrangler dev` typed by
   hand. `wrangler dev --remote`, which runs the code on Cloudflare, is one of those,
   but it may sign in to Cloudflare first, so don't type it. The tests never run it, only plain
   `wrangler dev`, which the stop can't tell from it.
2. **The Worker refuses every request** (503) unless it was told it runs on this computer, which
   only `local/server.ts` tells it.
3. **It has no web address:** in `wrangler.jsonc`, `workers_dev` and `preview_urls` are off, there is
   no route, and nothing is marked `remote`.

These stop accidents, not someone who edits the files or turns it on in Cloudflare's dashboard.

`npm run dev`, `npm test` and `npm run measure` start wrangler with an empty home folder and without
the computer's `CLOUDFLARE_` and `CF_` settings, so a login saved by `wrangler login` is not used.
Wrangler typed by hand does use it. The Worker they start listens on this computer only (127.0.0.1).

## Does it fit Cloudflare's limits?

**Memory, yes. Processor time on the free plan, no, not even for small camps.** That is why the week
is worked out in the person's browser on Cloudflare, and why there is no cap on a camp's size.

Cloudflare's published limits, read 2026-12-24
([limits](https://developers.cloudflare.com/workers/platform/limits/),
[prices](https://developers.cloudflare.com/workers/platform/pricing/)):

|                          | Free   | Paid                                  |
| ------------------------ | ------ | ------------------------------------- |
| Processor time a request | 10 ms  | 30 seconds, or up to 5 minutes if set |
| Memory                   | 128 MB | 128 MB                                |

Going over 10 ms now and then is let through; "consistently" is not, and the request is stopped.

Saving a week costs the Worker in front about 4 ms, and the camp's own object 1 to 2 ms for 60 groups with 10 time
blocks for 5 days, 12 ms for 56 days, and 90 ms when all 56 days are changed by hand in one step (a Mac, 2026-12-25).
Whether a free account's object has 10 ms or 30 seconds is not plain from Cloudflare's pages:
`docs/conversion/cloudflare.md`, "What it costs".

Measured by `npm run measure` on GitHub's Linux machine (2026-12-24, CI run 51597749226; every later
run prints its own). A cell is one group in one time
block on one day. "First build" is on a Worker just started, "each after" on one already running:

| Benchmark camp | Cells | First build | Each after | Memory |
| -------------- | ----- | ----------- | ---------- | ------ |
| Small          | 60    | 180 ms      | 76 ms      | 3 MB   |
| Medium         | 330   | 240 ms      | 114 ms     | 4 MB   |
| Large          | 840   | 1,210 ms    | 958 ms     | 7 MB   |

How hard a week is matters more than its size, so every week case in the rulebook was timed too
(each build after the first; about 3 ms of each is only the asking and answering):

| Cells        | Camps | Middle | 9 in 10 under | Most   | Over 10 ms |
| ------------ | ----- | ------ | ------------- | ------ | ---------- |
| Under 10     | 194   | 3 ms   | 4 ms          | 20 ms  | 2          |
| 10-24        | 78    | 4 ms   | 27 ms         | 340 ms | 19         |
| 25-49        | 37    | 10 ms  | 206 ms        | 356 ms | 18         |
| 50-99        | 59    | 29 ms  | 142 ms        | 634 ms | 35         |
| 100-199      | 53    | 84 ms  | 384 ms        | 992 ms | 47         |
| 200 and over | 13    | 20 ms  | 612 ms        | 784 ms | 9          |

How hard a week is decides it, so no size is safe: one 12-cell week takes 340 ms, 34 times the free
limit, and 3 groups with 4 time blocks over 5 days is already 60 cells, where more than half of the
weeks are over. These are GitHub's machine's times; Cloudflare's own were not measured. A Mac takes
about half to two thirds as long, still over. The paid plan ($5 a month) would fit every camp here:
the large one uses about 1 of its 30 seconds.

The most memory a request can make the core take is far higher than a camp's: 1 MB of very many tiny
records takes 59 to 63 MB, under half the limit, and the core keeps it for as long as it runs.

Opening and saving a week costs far less: `docs/conversion/cloudflare.md`, "What it costs".

## What it depends on

Eight packages, each pinned to one version, with their own `package-lock.json`. None is in the Worker
itself or its page, which are only the files in `src/`, `page/` and `../screens/`, today's own styles
and fonts, and the core. The page's tests drive Chrome with Node's own WebSocket, so they add none.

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
