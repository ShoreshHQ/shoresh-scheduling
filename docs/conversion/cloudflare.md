# Cloudflare part: what is only true there

Citations: see `README.md`. **Two pieces are built** (`cloudflare/`, 2026-12-24): a Worker that
builds one week with the Rust core, and sign-in with roles in front of it, on a developer's own
computer only. No camp can use it yet: it keeps no records, has no screens, and it can't be put
online. The rest of this page is the plan (P, "The shape" and step 6), not drawn from built code.

## Built: one call, build a week

`cloudflare/README.md` says how to run and check it. What is only true there:

- `POST /week` takes the core's own request (`{"call":"generate","camp":{...}}`) and gives back the
  core's own reply, unchanged. The core's other calls are refused.
- **One setting says where on its site it lives** (`BASE_PATH`: `/`, or a path such as `/try` when
  something else serves the rest). It answers only inside it: under `/try`, `/try/week` but never
  `/tryout`. Every link, asset or cookie a later piece adds stays inside it.
- **Statuses** are the ones core-shape.md section 2 gives: refused 400, changed since 409,
  unexplained 500. The 500 carries no support code: nothing keeps the detail a code would stand for
  yet (CORE-6.15).
- **The Worker's own refusals** have the core's shape (`{"failure":{"kind":"refused","problem":{"says":...}}}`):

  | `says`          | Status | When                                                                 |
  | --------------- | ------ | -------------------------------------------------------------------- |
  | `unknownCall`   | 400    | The request names a call other than `generate`                       |
  | `requestTooBig` | 413    | Over 1 MB                                                            |
  | `noSuchAddress` | 404    | Any address but the three it has, inside the base path               |
  | `wrongMethod`   | 405    | Another method than the address takes                                |
  | `notOnlineYet`  | 503    | It wasn't started on this computer (going online is Greg's decision) |

- **It stays as the proof that the core runs in workerd**, byte for byte on every week in the shared
  rulebook. A camp's week is not built here (next).

## Where the week is worked out: in the person's browser

Decided 2026-12-24. On Cloudflare the person's browser runs the core, as in Salesforce today, and the
Worker is for the records and the screens' calls. Cloudflare's free plan gives a request 10 ms of processor time, and
that doesn't fit: on GitHub's Linux machine (2026-12-24, CI run 51597749226) the benchmark's small
camp took 76 ms, the medium 114 ms and the large 958 ms, once running, and one 12-cell week 340 ms.
No size of camp is safe, so there is no size cap. Memory was never the problem: 7 MB of 128 for the
large camp. All the figures: `cloudflare/README.md`, "Does it fit Cloudflare's limits?".

## Built: sign-in and permissions

`cloudflare/README.md`, "Who gets in, and what they may do", has the roles, the settings and the
threats. What is only true there:

- **Every request** carries Cloudflare Access's signed token, checked before anything else, the
  address included: someone not signed in can't learn which addresses exist.
- **Two addresses beside `/week`:** `GET /me` (who is asking, their role, what it allows) and
  `GET /people` (the camp's list, admins only). Answers are `{"answer":...}`.
- **A change** (any POST) must send `Origin` as Shoresh's own site and `Content-Type: application/json`.
- **These refusals carry their sentence** (`words`, beside `problem`), since no screen words them yet:

  | `says`            | Status | When                                                        |
  | ----------------- | ------ | ----------------------------------------------------------- |
  | `signInNeeded`    | 403    | No token, or not a good one                                 |
  | `cantCheckSignIn` | 503    | Access's keys can't be reached                              |
  | `notSetUp`        | 503    | A sign-in setting is missing or wrong                       |
  | `notOnTheList`    | 403    | Signed in, but not a person Shoresh knows, or no known role |
  | `notAllowed`      | 403    | Their role doesn't allow it                                 |
  | `fromAnotherSite` | 403    | A change that didn't come from Shoresh's own page           |

- **Not there yet:** outside systems and the AI connector. A program's own Access sign-in (a service
  token) is refused.

## Planned

- **The camp's own free Cloudflare account.** Making it and accepting Cloudflare's terms is the
  camp's. The rehearsal uses an account that already exists; signing in to it and accepting terms
  stay Greg's, never an agent's (P, step 6).
- **Screens:** the core half of every screen (rules, words, door calls, record shape) in plain
  TypeScript, drawn by Cloudflare's own drawing layer: whichever is quickest there (maybe React),
  chosen in step 5 with a small trial (Greg, 2026-12-16; P, "Decided at the stopping point").
- **Back end:** a Worker that answers the screens' calls. The week itself is built in the browser
  (above).
- **Records:** kept in a Durable Object. The core still needs its own "two saves clash" guard;
  Salesforce's row locks don't come with it (A:250).
- **The list of people** kept with the records, for an admin to change (`cloudflare/src/people.ts`).
- **Saving and opening a camp file.**
- **The connector** reaching it through the same seam (`at`) the families use today (S:96).
- **Status on the menu:** Part, until the protocol says it is Full. A camp may pick it while it is
  Part, with what's missing listed (Greg, 2026-12-13).

Open, not covered by any step-1 report:

- How the screens' Salesforce error shape and record shape map onto a Worker's replies (the
  neutral shapes the core defines first; S:55-56).
- Whether the outside-system doors (`Incoming*`, `Outgoing*`) are offered on Cloudflare at all;
  the plan does not list them.
