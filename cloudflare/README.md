# The Cloudflare part

A small program (a Cloudflare "Worker") that builds a camp's week with the same Rust core every
other place uses, and keeps the camp's records in its own database (a "Durable Object"). Send it a
made-up camp; it sends back the week, byte for byte what the shared rulebook expects. Or open the
made-up camp it keeps, and save a built week.

**On Cloudflare a camp's week will be worked out in the person's browser**, as it is in Salesforce
today: the free plan gives a Worker too little time for it (below). So this Worker's one call stays
as the proof that the core runs, byte for byte, in the program Cloudflare runs Workers in. What a
Worker is for here is the camp's records; sign-in and the screens come later.

These are the first pieces only. It has no sign-in and no screens, and runs **only on the computer you
start it on**. What comes later, and what is only true of Cloudflare:
`docs/conversion/cloudflare.md`.

## Run it

You need Node 22.19 or newer and the Rust in `core/rust-toolchain.toml`. It uses no Cloudflare
account and no sign-in. On the shared Mac, `source ~/.profile` first.

```sh
# 1. Build the core (from core/)
cargo build -j 2 --locked --release --lib -p engine --target wasm32-unknown-unknown

# 2. Start the Worker (from cloudflare/)
npm ci
npm run dev
```

It puts one made-up camp in (kept in `.wrangler/state` between runs), and says `Ready` with a line to
read its week. In another window, from `cloudflare/`, build the
benchmark's small made-up camp:

```sh
(printf '{"call":"generate","camp":'; cat bench/camps/small.json; printf '}') |
  curl --data-binary @- http://127.0.0.1:8787/week
```

The week comes back as JSON. Ctrl+C stops the Worker; it stops by itself after an hour.

## Check it

| Check                                          | Command           |
| ---------------------------------------------- | ----------------- |
| Strict TypeScript                              | `npm run types`   |
| Strict lint, every warning an error            | `npm run lint`    |
| Every test, below                              | `npm test`        |
| What a week costs, against Cloudflare's limits | `npm run measure` |

CI runs all four on every change here, in `core/` or in `rulebook/` ("Cloudflare Worker, run
locally"; `docs/ci-setup.md`). The tests start the Worker in workerd, the program Cloudflare itself
runs Workers in, and talk to it over HTTP:

| Test                 | What it proves                                                                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `week.test.ts`       | Every week case in the shared rulebook, through the Worker, byte for byte                                                                                    |
| `requests.test.ts`   | What it refuses (not JSON, no camp, a number for an id, another call, too big), in whose words, and that it still builds right afterwards                    |
| `records.test.ts`    | What every place that keeps records must do; every rulebook week they can hold, saved and read back; saves that are wrong, cut off by a crash, or sent twice |
| `migrations.test.ts` | Tables brought up to date from each earlier step with a camp in them; a failed step put back; a newer camp left alone                                        |
| `web.test.ts`        | What a browser hears when the reply isn't the camp's own                                                                                                     |
| `base-path.test.ts`  | It answers only inside its own part of a site                                                                                                                |
| `core.test.ts`       | If the core breaks part way, a fresh one is asked once more                                                                                                  |
| `not-online.test.ts` | It can't go online by accident                                                                                                                               |
| `strict.test.ts`     | Each strict rule catches a deliberate mistake, and no comment can switch one off                                                                             |

## What is here

| Path                                               | What it does                                                                                                                                         |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/core.ts`                                      | The one doorway to the Rust core; everything else asks through it                                                                                    |
| `src/status.ts`                                    | The status each kind of reply gets                                                                                                                   |
| `src/log.ts`                                       | What a failure leaves in the log: its kind, never camp data                                                                                          |
| `src/worker.ts`                                    | The Worker: which address does what, and who is asking                                                                                               |
| `src/records-door.ts`                              | `POST /records/read` and `POST /records/save`                                                                                                        |
| `src/camp.ts`                                      | The camp's Durable Object                                                                                                                            |
| `src/camp-week.ts`                                 | A week opened from its tables, and a built one saved                                                                                                 |
| `src/migrations.ts`                                | The tables, in numbered steps                                                                                                                        |
| `src/engine.ts`, `body.ts`, `replies.ts`, `who.ts` | The core as this Worker loads it; a request's bytes up to a limit; a refusal; the signed-in person                                                   |
| `../screens/records/`                              | What a screen asks and what every place answers (`../screens/README.md`)                                                                             |
| `src/base-path.ts`                                 | Which addresses are the Worker's                                                                                                                     |
| `local/`                                           | Starts it on this computer with a made-up camp and a door to its tables (`local/worker.ts`, never uploaded), and stops anything that would upload it |
| `bench/`                                           | The measuring, and the three made-up camps it uses                                                                                                   |
| `wrangler.jsonc`                                   | The Worker's settings                                                                                                                                |

`BASE_PATH` in `wrangler.jsonc` says where on its site the Worker lives: `/`, or a path such as
`/try` when something else serves the rest. Under `/try` it answers `/try/week`, never `/tryout`.

## It can't go online by accident

There is no sign-in yet, so anyone who found it could use it. Until there is one, three things stand
in the way, and `not-online.test.ts` holds each:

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

Six packages, each pinned to one version, with their own `package-lock.json`. None is in the Worker
itself, which is only the files in `src/` and `../screens/records/`, and the core.

| Package                       | Why                                                                 |
| ----------------------------- | ------------------------------------------------------------------- |
| `wrangler`                    | Cloudflare's own tool: builds the Worker and runs it in workerd     |
| `typescript`                  | The strict type check. 6.0, because the lint rules can't read 7 yet |
| `@cloudflare/workers-types`   | What a Worker can use, for that check                               |
| `@types/node`                 | The same for the tests and tools, which run in Node                 |
| `eslint`, `typescript-eslint` | The strict lint                                                     |

Wrangler's reports to Cloudflare are off: usage in `wrangler.jsonc` (`send_metrics`), and usage,
error reports and its look-up of where you are in `local/server.ts`. Start it with `npm run dev`,
not `npx wrangler dev`, which would skip the last two.
