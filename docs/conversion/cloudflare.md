# Cloudflare part: what is only true there

Citations: see `README.md`. **The first piece is built** (`cloudflare/`, 2026-12-24): a Worker that
builds one week with the Rust core, on a developer's own computer only. No camp can use it yet: it
keeps no records, has no sign-in and no screens, and it can't be put online. The rest of this page
is the plan (P, "The shape" and step 6), not drawn from built code.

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

  | `says`          | Status | When                                                         |
  | --------------- | ------ | ------------------------------------------------------------ |
  | `unknownCall`   | 400    | The request names a call other than `generate`               |
  | `requestTooBig` | 413    | Over 1 MB                                                    |
  | `noSuchAddress` | 404    | Any address but `/week` inside the base path                 |
  | `wrongMethod`   | 405    | Anything but POST                                            |
  | `notOnlineYet`  | 503    | It wasn't started on this computer (there is no sign-in yet) |

- **Cloudflare's free plan doesn't fit it as it stands:** the numbers and the options are in
  `cloudflare/README.md`, "Does it fit Cloudflare's limits?".

## Planned

- **The camp's own free Cloudflare account.** Making it and accepting Cloudflare's terms is the
  camp's; for the rehearsal, Greg makes the builders' account and accepts the terms, never an
  agent (P, step 6).
- **Screens:** the core half of every screen (rules, words, door calls, record shape) in plain
  TypeScript, drawn by Cloudflare's own drawing layer: whichever is quickest there (maybe React),
  chosen in step 5 with a small trial (Greg, 2026-12-16; P, "Decided at the stopping point").
- **Back end:** a Worker that answers the screens' calls, running the Rust core as WebAssembly
  (one call so far, above).
- **Records:** kept in a Durable Object. The core still needs its own "two saves clash" guard;
  Salesforce's row locks don't come with it (A:250).
- **Sign-in:** Cloudflare Access, with who may sign in chosen by the camp. Shoresh keeps no
  passwords.
- **Permissions:** the core's roles enforced by the list of allowed people.
- **Saving and opening a camp file.**
- **The connector** reaching it through the same seam (`at`) the families use today (S:96).
- **Status on the menu:** Part, until the protocol says it is Full. A camp may pick it while it is
  Part, with what's missing listed (Greg, 2026-12-13).

Open, not covered by any step-1 report:

- How the screens' Salesforce error shape and record shape map onto a Worker's replies (the
  neutral shapes the core defines first; S:55-56).
- Whether the outside-system doors (`Incoming*`, `Outgoing*`) are offered on Cloudflare at all;
  the plan does not list them.
