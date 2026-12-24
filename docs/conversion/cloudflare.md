# Cloudflare part: what is only true there

Citations: see `README.md`. **Two pieces are built** (`cloudflare/`, 2026-12-24): a Worker
that builds one week with the Rust core, and the camp's records, which open a week and save a built
one. Both run on a developer's own computer only. No camp can use them yet: there is no sign-in and no
screens, and it can't be put online. The rest of this page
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
  | `noSuchAddress` | 404    | Any address but its own (this one and the two below)         |
  | `wrongMethod`   | 405    | Anything but POST                                            |
  | `notOnlineYet`  | 503    | It wasn't started on this computer (there is no sign-in yet) |

- **Cloudflare's free plan doesn't fit it as it stands:** the numbers and the options are in
  `cloudflare/README.md`, "Does it fit Cloudflare's limits?".

## Built: the camp's records

A screen reads and saves through one doorway, `CampRecords` (`screens/records/records.ts`, with its
own `screens/README.md`): `read` opens one program's week with all of its season's setup, in one
request; `save` keeps a built week, all of it or none. It lives in `screens/`, beside `core/` and
outside `cloudflare/`, because the browser, this Worker and a later Salesforce adapter all use it. In
the browser it asks `POST /records/read` and `POST /records/save`; here the camp's Durable Object
(`src/camp.ts`, `src/camp-week.ts`) answers.

### What was decided, and why

| Question                                       | Decision                                                          | Why                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One object for a camp, or one for each season? | **One for the camp**                                              | Each camp has its own Cloudflare account, so there is nothing to spread out. Copying a season, the camp's words and its people cross seasons; one object can do those all or none, is brought up to date once, and is one file to back up. A large camp's season with one week takes about 130 KB of the free plan's 1 GB |
| Tables or stored documents?                    | **Tables for setup; one row a day for a week's grid**             | Setup records point at each other, so the database itself refuses a link to nothing, a value out of range or a link into another season. A day's grid is always read and written whole, and as one row a save writes 6 rows, not 840                                                                                      |
| What is indexed?                               | **Nothing but the keys** (and the season's name, so no two match) | Every key starts with the season, so reading a season touches only its own rows. Each further index is another row written on every save, and the free plan counts them                                                                                                                                                   |
| How does a save know something changed?        | **A revision on the season's setup and one on each week**         | Both are in the opaque `seen` a read gives and a save hands back. A save from an older week is `weekChangedSince`; from older setup, `setupChangedSince`. Whatever changes setup must give its season a new revision in the same transaction                                                                              |
| The same save twice?                           | **Answered as saved, with nothing written**                       | After "no answer" nobody can tell whether it was saved (API-1.126), so sending it again must be safe. Someone else having made the same change is no refusal either (CORE-6.26)                                                                                                                                           |

**Stricter than Salesforce in one place.** There, a save after setup changed is checked cell by cell
against the new setup; here it is refused and the week is built again. A build takes a second and
the whole check doesn't have to run on the Worker. The first hand edit will want the finer answer.

### When the tables change

`src/migrations.ts` holds numbered steps. The object runs whichever it hasn't had, in order, before
its first request, so a camp that updates a year late goes through every step it missed.

- A step and its number are written together or not at all: cut off, it runs again; done, never twice.
- A released step is never edited (`migrations.test.ts` holds each to what it made); the next change is a new step.
- A step adds and never takes away what the version before still reads, so the last version can be put back.
- It never rewrites every row of a camp, which could pass the free plan's 100,000 rows a day. A
  day carries its `format`, so an old one is read as it is and written the new way at its next save.
- Tables made by a newer Shoresh are refused (`savedByNewerVersion`), untouched, never guessed at.

### Backup, export and restore

What Cloudflare gives (read 2026-12-24; none of it can be tried on this computer):

- **Going back:** an object can be put back to any moment of the last 30 days
  ([storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)). It goes
  back in place, the whole camp at once, and code has to ask for it: no screen does yet.
- **A copy:** `cf durable-objects export` downloads an object as an SQLite file
  ([limits](https://developers.cloudflare.com/durable-objects/platform/limits/)). It needs someone
  signed in to the account with edit rights, so it is for a rescue, not for a camp director.

Neither is a camp's own backup. **"Save and open a camp file" still has to be built**, and needs:
every table read into one file with its step number; opening one into an empty object, stepping it up
if it is older and refusing it if it is newer; and a new revision on everything, so no open screen
saves over it.

### What Generate reads, and where it is kept

`screens/records/generate.ts` turns an opened week into the core's `generate` request and the answer
into a save. Each of the 353 rulebook week cases that camp records can hold is saved, opened, built to the
rulebook's own week, saved again and opened again the same (`records.test.ts`). The other 81 are listed there,
with why: 61 need what isn't kept yet (other programs 43, imported weeks 13, special days 5) and 20
hold setup no camp can have, or a deleted group's row.

What the core's doorway doesn't offer, found on the way (nothing in `core/` was changed):

- **Starting a week** (its days, time blocks, groups and set times): only Salesforce does it. Until
  the core does, a week has to be put in already started, as the made-up camp is.
- **The camp's first day and how many days it runs**, which `generate` is told: worked out again in
  `campDays`, a small copy of `c/importEngine` (WEEK-1.2).
- **Other programs' places** in the same week. A season with a second program is refused
  (`otherProgramsNotReadYet`): built without them, two groups could be sent to one place unsaid.
- **The notes kept with a week** (why a cell is Open) come from a second call, `writeWhy`, so the
  browser makes two.

**Before a camp uses it:** building a week again replaces the one that was there. Salesforce keeps
"Before Rebuild" first; versions are a later piece and must come before this is used for real.

### What a save checks

The browser built the week, so the Worker checks what the browser could get wrong or make up:
that it is made from the camp's latest copy; that it is this week's days, groups and time blocks;
that every activity is set up; that locked cells stay (the core's own lock gate, LOCK-4.13); and that
set times, electives, special events and trips stay. An activity's name is always setup's.

It doesn't check the scheduling rules again (times per week, places full, at camp, closures): the core
built it from that same setup. The core can (`writeWhy`), and "What it costs" says what that takes.

### What it costs

Free limits, read 2026-12-24
([objects](https://developers.cloudflare.com/durable-objects/platform/limits/),
[prices](https://developers.cloudflare.com/durable-objects/platform/pricing/),
[Workers](https://developers.cloudflare.com/workers/platform/limits/)): 10 ms of processor time a
request, 100,000 requests a day, 5 million rows read and 100,000 written a day, 1 GB an object. The objects' page
says 30 seconds a request, and also "the same" limits as any Worker; this is held to 10 ms.

The numbers: `npm run measure`, in `cloudflare/`.

### Its refusals

In the core's shape, as above. Read and save, 400 unless it says otherwise:

| `says`                                             | When                                               |
| -------------------------------------------------- | -------------------------------------------------- |
| `requestNotJson`, `requestMissing`, `unknownField` | It can't be read; `field` says where               |
| `requestTooBig` (413)                              | Over 512 KB, about 100 times the large camp's save |
| `noSuchWeek`                                       | The season, program or week isn't there            |
| `weekNotStarted`, `otherProgramsNotReadYet`        | Above; read only                                   |
| `notThisWeek`                                      | Its days, groups or time blocks aren't the week's  |
| `notSetUp`, `cellLocked`, `staysWhereItIs`         | The activity, or the day, group and time block     |
| `weekChangedSince`, `setupChangedSince` (409)      | Someone changed it since it was opened             |
| `savedByNewerVersion`                              | A newer Shoresh kept it                            |

A Worker that can't reach its records answers 502 with nothing, which the browser reads as no answer.

**Sign-in** hands the signed-in person over in one place, `WHO` in `src/worker.ts` (`src/who.ts`);
it is a made-up scheduler until then. Reading and saving have an address each, so each can ask for
its own right. Only the saver's email is kept.

## Planned

- **The camp's own free Cloudflare account.** Making it and accepting Cloudflare's terms is the
  camp's; for the rehearsal, Greg makes the builders' account and accepts the terms, never an
  agent (P, step 6).
- **Screens:** the core half of every screen (rules, words, door calls, record shape) in plain
  TypeScript, drawn by Cloudflare's own drawing layer: whichever is quickest there (maybe React),
  chosen in step 5 with a small trial (Greg, 2026-12-16; P, "Decided at the stopping point").
- **Back end:** a Worker that answers the screens' calls, running the Rust core as WebAssembly
  (one call so far, above).
- **The rest of the records:** setup editing, hand edits, versions, publishing, imports, other
  programs and special days, through the same doorway.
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
