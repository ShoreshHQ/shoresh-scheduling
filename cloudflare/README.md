# The Cloudflare part

A small program (a Cloudflare "Worker") that builds a camp's week with the same Rust core every
other place uses. Send it a made-up camp; it sends back the week, byte for byte what the shared
rulebook expects.

This is the first piece only. It keeps no records, has no sign-in and no screens, and runs **only on
the computer you start it on**. What comes later, and what is only true of Cloudflare:
`docs/conversion/cloudflare.md`.

## Run it

You need Node 22.19 or newer and the Rust in `core/rust-toolchain.toml`. No Cloudflare account and
no sign-in. On the shared Mac, `source ~/.profile` first.

```sh
# 1. Build the core (from core/)
cargo build -j 2 --locked --release --lib -p engine --target wasm32-unknown-unknown

# 2. Start the Worker (from cloudflare/)
npm ci
npm run dev
```

It says `Ready: POST http://127.0.0.1:8787/week`. In another window, from `cloudflare/`, build the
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

| Test                 | What it proves                                                                                                                            |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `week.test.ts`       | Every week case in the shared rulebook, through the Worker, byte for byte                                                                 |
| `requests.test.ts`   | What it refuses (not JSON, no camp, a number for an id, another call, too big), in whose words, and that it still builds right afterwards |
| `base-path.test.ts`  | It answers only inside its own part of a site                                                                                             |
| `core.test.ts`       | If the core breaks part way, a fresh one is asked once more                                                                               |
| `not-online.test.ts` | It can't go online by accident                                                                                                            |
| `strict.test.ts`     | Each strict rule catches a deliberate mistake, and no comment can switch one off                                                          |

## What is here

| Path               | What it does                                                        |
| ------------------ | ------------------------------------------------------------------- |
| `src/core.ts`      | The one doorway to the Rust core; everything else asks through it   |
| `src/worker.ts`    | The Worker: one address, `POST /week`                               |
| `src/base-path.ts` | Which addresses are the Worker's                                    |
| `local/`           | Starts it on this computer, and stops anything that would upload it |
| `bench/`           | The measuring, and the three made-up camps it uses                  |
| `wrangler.jsonc`   | The Worker's settings                                               |

`BASE_PATH` in `wrangler.jsonc` says where on its site the Worker lives: `/`, or a path such as
`/try` when something else serves the rest. Under `/try` it answers `/try/week`, never `/tryout`.

## It can't go online by accident

There is no sign-in yet, so anyone who found it could use it. Until there is one, three things each
stop that alone, and `not-online.test.ts` holds the first two:

1. Every wrangler command that would upload it (`deploy`, `versions upload`) stops before it builds
   anything: `local/only-local.ts` allows `wrangler dev` and nothing else.
2. The Worker refuses every request (503) unless it was told it runs on this computer, which only
   `local/server.ts` tells it.
3. It has no web address: `workers_dev` and `preview_urls` are off and it has no route.

The local tools also leave out any Cloudflare sign-in found in the computer's settings.

## Does it fit Cloudflare's limits?

NUMBERS

## What it depends on

Six packages, each pinned to one version, with their own `package-lock.json`. None is in the Worker
itself, which is only the files in `src/` and the core.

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
