# Cloudflare part: what is only true there

Citations: see `README.md`. **Five pieces are built** (`cloudflare/`, 2026-12-24): a Worker that
builds one week with the Rust core; sign-in with roles in front of it; the camp's records, which
open a week and save a built one for the people the camp let in; the whole app, at the site's front;
and the open trial of a first page, one week with Generate, with made-up camps, for anyone and with no sign-in
(below). All run on a developer's own computer only. No camp can use them yet: it can't be put online. The rest of this page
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

  | `says`          | Status | When                                                                  |
  | --------------- | ------ | --------------------------------------------------------------------- |
  | `unknownCall`   | 400    | The request names a call other than `generate`                        |
  | `requestTooBig` | 413    | Over 1 MB                                                             |
  | `noSuchAddress` | 404    | Any address it doesn't have, inside the base path                     |
  | `wrongMethod`   | 405    | Another method than the address takes                                 |
  | `notOnlineYet`  | 503    | It wasn't started on this computer or put online by the deploy script |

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
- **Two addresses about people:** `GET /me` (who is asking, their role, what it allows) and
  `GET /people` (the camp's list, admins only). Answers are `{"answer":...}`.
- **A change** (any POST) must send `Origin` as Shoresh's own site and `Content-Type: application/json`.
- **These refusals carry their sentence** (`words`, beside `problem`), and a browser opening a page gets it as a plain page:

  | `says`            | Status | When                                                        |
  | ----------------- | ------ | ----------------------------------------------------------- |
  | `signInNeeded`    | 403    | No token, or not a good one                                 |
  | `cantCheckSignIn` | 503    | Access's keys can't be reached                              |
  | `signInNotSetUp`  | 503    | A sign-in setting is missing or wrong                       |
  | `notOnTheList`    | 403    | Signed in, but not a person Shoresh knows, or no known role |
  | `notAllowed`      | 403    | Their role doesn't allow it                                 |
  | `fromAnotherSite` | 403    | A change that didn't come from Shoresh's own page           |

- **The camp's list of people** is a table beside its records (step 3 of the tables), empty in a new camp.
  Only the owner setting gets in until someone is on it. Nothing changes it yet.
- **Not there yet:** outside systems and the AI connector. A program's own Access sign-in (a service
  token) is refused.

## Built: the camp's records

A screen reads and saves through one doorway, `CampRecords` (`screens/records/records.ts`, with its
own `screens/README.md`): `read` opens one program's week with that program's setup and what the
season's other programs do in it, in one request; `save` keeps a built week, a change by hand, or a Lock or Unlock, all of it or none. It lives in `screens/`, beside `core/` and
outside `cloudflare/`, because the browser, this Worker and a later Salesforce adapter all use it. In
the browser it asks `POST /records/read` and `POST /records/save`; here the camp's Durable Object
(`src/storage/camp.ts`, `src/storage/camp-week.ts`) answers.

### What was decided, and why

| Question                                       | Decision                                                          | Why                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One object for a camp, or one for each season? | **One for the camp**                                              | Each camp has its own Cloudflare account, so there is nothing to spread out. Copying a season, the camp's words and its people cross seasons; one object can do those all or none, is brought up to date once, and is one file to back up. A large camp's season with one week takes about 130 KB of the free plan's 1 GB |
| Tables or stored documents?                    | **Tables for setup; one row a day for a week's grid**             | Setup records point at each other, so the database itself refuses a link to nothing, a value out of range or a link into another season. A day's grid is always read and written whole, and as one row a save writes 6 rows, not 840                                                                                      |
| What is indexed?                               | **Nothing but the keys** (and the season's name, so no two match) | Every key starts with the season, so reading a season touches only its own rows. Each further index is another row written on every save, and the free plan counts them                                                                                                                                                   |
| How does a save know something changed?        | **A revision on the season's setup and one on each week**         | Both are in the opaque `seen` a read gives and a save hands back. A save from an older week is `weekChangedSince`; from older setup, `setupChangedSince`. A save of setup gives its season a new revision in the same transaction, and one of a camp word gives every season one                                          |
| The same save twice?                           | **Answered as saved, with nothing written**                       | After "no answer" nobody can tell whether it was saved (API-1.126), so sending it again must be safe. Someone else having made the same change is no refusal either (CORE-6.26). It is answered with its own `seen`, so the screen reads the week again: a lock may have been put on it since (LOCK-4.4)                  |

**A built week saved after setup changed is refused**, whichever place keeps the records, and the week is built
again: a build takes a second, and the whole check doesn't have to run on the Worker. Salesforce's
own screens check such a save cell by cell today; how they come to this doorway is settled when that
adapter is written.

**A change by hand is judged cell by cell** (`screens/records/edited.ts`). It sends what its cells held
and which were locked when the person made it, and what they hold after:

- Those cells are still like that: it is made, whatever else changed in the week or in setup. If
  something did, the answer's `seen` is the sender's own old one, so the screen reads the week again.
- One of them isn't: `cellChangedSince`, naming the cell. The screen asks "keep theirs or use yours".
- They already hold what it leaves: saved, nothing written, so sending it again after no answer is safe.
- A cell that stays locked is refused by the core's lock gate (LOCK-4.13). Only Undo and Redo pass a
  lock, as they put back the locks of their own step (LOCK-5.2).

A Lock or Unlock is about everything in its day or group, so one from an older week is refused. One
that waited behind other saves while someone else's change was read is as old, though it would go out
with the newest `seen`: the screen doesn't send it, and says so (`screens/week/save-queue.ts`).

**To settle before an AI connector reaches this store:** a change that names the locks it leaves passes
the lock gate, and the store can't tell a real Undo from any other request that does so. Only the screen's
Undo and Redo send one today. LOCK-4.13 says an AI's change is refused at a lock, so its door mustn't
let it name them.

### A season's setup

A second doorway beside it, `CampSetup` (`screens/records/setup.ts`), reads a season's whole setup and
saves a change to it: every kind of record, the season with its programs and weeks, and the camp's
words. What a save does is written once (`setup-plan.ts`, `setup-store.ts`), and each place brings only
where its rows are kept: here `src/storage/camp-setup.ts`, in the browser `setup-in-memory.ts` (opened through
`camp-in-browser.ts`, which answers the camp's weeks from the same place). Both are held
to the same cases (`screens/records/test/setup-cases.ts`).

- **A change is a list of rows** to add, change or delete, in any order, all or none.
- **Made from older setup, it is refused** (`setupChangedSince`), whichever rows either change touched.
- **The same one sent again** gets the answer it got the first time, however much has changed since: each
  save is kept with a short name for its text (`setupSave`, step 6), and who made it and when. The
  browser's copy remembers the last 50 and whatever made a season, as a tab's storage is small; an older
  one is refused as changed since.
- **Text with half an emoji in it** is refused as a request that can't be read, in both places: the
  tables would change it unsaid.
- **What goes with a deleted record** goes in the same save: a division's groups, an activity's
  eligibilities, off times and leaders, week-off marks, a week's or program's schedules. What setup still
  uses is refused (`inUse`), saying what uses it.
- **A group or an activity a built week has may be deleted**, as today: the week keeps its row and its
  name. `uses` says how many schedules it is in, so a screen can ask first (decision 15).
- **Every rule of `screens/setup` is asked** of what the save leaves, in today's order and words
  (`setup-refusals.ts`). A second week-off mark is left out, and where a fixed or recurring activity
  ends is worked out and kept, as today. So is a second row for the same division or group in who
  something is for.
- **Two fixed or recurring activities that can't both happen are refused**, whichever side the change
  comes from (`setup-clash.ts`). The core finds the clash (`setTimeClash`), asked last, about the whole
  season as the save would leave it, and only when the change could make one. If the core can't be
  asked, nothing is saved: the answer is `unexplained`, in the camp's store and in the tab.
- **The weeks follow a program's new days** in the same save (WEEK-2.7), or stay and why is said. If a
  week can't be saved with its new dates, nothing is.
- **A new season** comes with its program and its weeks (`new-season.ts`).
- **A week is started here** too (`startWeek`), from `start.ts`; one already started is left as it is.

Rows are written a kind at a time, each from one JSON text, so a season's worth is a few statements and
never meets SQLite's limit on values. Each statement leaves every link whole.

What today's app refuses or keeps and this doesn't yet is in the register (184).

### When the tables change

`src/storage/migrations.ts` holds numbered steps. The object runs whichever it hasn't had, in order, before
its first request, so a camp that updates a year late goes through every step it missed.

- A step and its number are written together or not at all: cut off, it runs again; done, never twice.
- A released step is never edited (`migrations.test.ts` holds each to what it made); the next change is a new step.
- **There is no going back over a step.** The version before refuses the camp's tables once a step it
  doesn't know has run. A bad update is fixed by going forward, with a new version, so a camp takes a
  backup before it updates. No step takes away anything a camp typed.
- A step that fails is put back whole and tried again at the next request.
- It never rewrites every row of a camp, which could pass the free plan's 100,000 rows a day. A
  day carries its `format`, so an old one is read as it is and written the new way at its next save.
- Tables made by a newer Shoresh are refused (`savedByNewerVersion`), untouched, never guessed at.

### Backup, export and restore

What Cloudflare gives (read 2026-12-24; none of it can be tried on this computer):

- **Going back:** an object can be put back to any moment of the last 30 days
  ([storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)). It goes
  back in place, the whole camp at once, and code has to ask for it: "Putting a camp back", below.
- **A copy:** `cf durable-objects export` downloads an object as an SQLite file
  ([limits](https://developers.cloudflare.com/durable-objects/platform/limits/)). It needs someone
  signed in to the account with edit rights, so it is for a rescue, not for a camp director.

Neither is a camp's own backup. **"Save and open a camp file" still has to be built**, and needs:
every table read into one file with its step number; opening one into an empty object, stepping it up
if it is older and refusing it if it is newer; and a new revision on everything, so no open screen
saves over it.

#### Putting a camp back

`POST /camp/go-back` (`src/requests/go-back.ts`, `src/storage/go-back.ts`). There is no screen yet, so nothing shows what will be
taken back. So it is **off unless the Worker's `GO_BACK` setting is `on`**, and then answers **only the
owner named in the settings**, not other admins. Everything done since the chosen time is taken back.

- **The People list goes back too.** Anyone removed since then can get in again, and anyone added since
  then can't. Read the list afterwards and take off again whoever had left. The owner always gets in.
- It opens none of the camp's records first, so it works when they are newer than the code or can't be
  read, which is when a bad update has to be taken back.
- A page opened before it does nothing more: it asks to be reloaded.

1. Turn `GO_BACK` on in the Worker's settings. The owner opens Shoresh, signed in, and agrees on the
   time (say "yesterday at 2 in the afternoon"). Turn it off again afterwards.
2. In the browser's console on that page, with the time written with its zone (`Z`, or such as `-04:00`):

   ```js
   await (
     await fetch(new URL("/camp/go-back", location.origin), {
       method: "POST",
       headers: { "content-type": "application/json" },
       body: JSON.stringify({ to: "2026-07-06T14:00:00-04:00" })
     })
   ).json();
   ```

   A Shoresh that lives under a base path has it before `/camp/go-back`.

3. The answer, `{"answer":{"reverse":{"undo":"…"},"words":"…"}}`, says in `words` what was undone and
   holds how to take it back: sending `{"undo":"…"}` to the same address puts back what was just taken
   away, within the same 30 days.
4. A page opened before is refused at its next save, and has to read the camp again.

One at a time: a second request made while one is under way is refused. One that died lets the next
through after two minutes. A save or a read that arrives while the camp is going back fails, and has to be
sent again.

**If an answer is lost,** send `{"list": true}`. Before anything is restored, Shoresh keeps the way back in
a second object, `way-back`, which no restore of the camp touches, and changes nothing if it can't. The
list is newest first, each with when it was asked for (`at`), its `undo`, and `done`. A request Cloudflare
refused is not listed. `done: false` means Shoresh never learned whether the camp went back: open it and
look. **After a request that was sent twice, take the older entry**: the newer one leads back only to where
the first had already put the camp. The list agrees with the upkeep design
(`docs/conversion/ai-install.md`, section 6, on `design/ai-install`), whose note lives there too.

What Cloudflare says, and what it means here:

- The time must be within the last 30 days, and the bookmark it gives is for "approximately" that
  time ([storage API, point in time recovery](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#pitr-point-in-time-recovery-api)).
- The restore happens when the object next starts
  ([storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#pitr-point-in-time-recovery-api)).
  That page names no way to cancel one that has been asked for, and waiting for a later start would take
  back everything saved until then. So the camp's object asks for it and restarts itself (`ctx.abort()`,
  [abort](https://developers.cloudflare.com/durable-objects/api/state/#abort)) in one step, letting nothing
  else reach it in between
  ([blockConcurrencyWhile](https://developers.cloudflare.com/durable-objects/api/state/#blockconcurrencywhile)).
  That call never returns, so the object first notes in `way-back` what happened; the Worker reads it there
  and asks again with a new stub
  ([a broken stub](https://developers.cloudflare.com/durable-objects/best-practices/error-handling/)).
  Only then does it give everything new revisions: written any earlier, they would go back too.
- No page can save over a restored camp with something it saw later, whether or not that second call gets
  through: weeks and seasons have revisions never repeated, and the whole camp's revision is at least the
  time of its save. The new revisions add one thing: a save the restore took back, sent again because its
  reply was lost, isn't done again.
- "The PITR API is not supported in local development" (the same storage API page). The tests use a
  stand-in (`local/history.ts`), so **that the camp really goes back is unproven until the online
  rehearsal does it once**, and reverses it.

### What Generate reads, and where it is kept

`screens/records/generate.ts` turns an opened week into the core's `generate` request and the answer
into a save (`records.test.ts`, which also lists the cases left out):

- **Every rulebook week case that records can hold is stored and opened the same.** `records.test.ts`
  tries each one; any it can't hold are listed there by id, with why. A new case that fits needs no
  edit anywhere. A new one that doesn't fit fails the test until it is listed.
- **Of those, every one that setup lets be built is built, saved and opened again the same.** The ones
  setup stops are listed in the test by id.
- **Most are built to the rulebook's own week.** The others are compared only with a fresh full build by
  the same core: every "Fill Open cells" case (which isn't kept yet), found from the case itself, and
  the cases that ask for an option in a way records can't hold (0, and "2" as text), listed by id.
- Only two cases have an elective set in them, so electives are the least proven part.

The cases records can't hold are listed in the test, with why: what isn't kept yet (what another
program published, imported weeks, special days), and setup no camp can have, or a deleted group's row (which
`setup-store.test.ts` has a case of).

What the core's doorway doesn't offer, found on the way (nothing in `core/` was changed):

- **Starting a week** (its days, time blocks, groups and set times): Salesforce's `BlankWeek` does it.
  `screens/records/start.ts` does it for a program's week that holds no fixed or recurring activity (at a
  time block, not off that week), elective set or special day, and refuses one that does, saying so
  in the camp's words. The core now places those too (`startWeek`, `core/engine/src/set_times/`), and
  setup's records now hold when each one meets, but the records' start doesn't ask the core yet, so it
  still refuses them. Until it does, a week with set times has to be put in already started, as the
  made-up camp is.
- **The camp's first day and how many days it runs** (WEEK-1.2). This rule is not in the Rust core,
  which is told the answer: the screens have it in `c/importEngine` (`text.js`) and Apex has its own.
  `campDays` is a third copy, checked by its own cases.
- **The notes kept with a week** (why a cell is Open) come from a second call, `writeWhy`, so the
  browser makes two.

**A season's other programs** (PROG-4.3): what they do in the week is one question to the core
(`otherProgramsUse`, asked by `screens/records/other-programs.ts`), and every place that opens a week
asks it: from another program's published week, or, until there is one, from setup's own times. A season of one
program never asks. This Worker keeps nothing published yet, so here the others always count by setup's times; the
browser's tab has both. All 43 rulebook cases with other programs give the rulebook's week
(`cloudflare/test/other-programs.test.ts`).

**Before a camp uses it:** building a week again replaces the one that was there. Salesforce keeps
"Before Rebuild" first; versions are a later piece and must come before this is used for real.

### What a save of a built week checks

The browser built the week, so the Worker checks what the browser could get wrong or make up:
that it is made from the camp's latest copy; that it is this week's days, groups and time blocks;
that every activity is set up; that locked cells stay (the core's own lock gate, LOCK-4.13); that
set times, electives, special events and trips stay, by the same name, with none added; and that the
notes are about this week's cells, for a reason the core gives. An activity's name is always setup's.
When several are wrong, the first is said, in one order wherever the week is kept: each day's cells, then
the notes, then what must stay, day by day (`builtRows` and `staysIn` in `week-checks.ts`).

A version put back (`restoredWeek`) is held to all of this but one: an activity deleted from setup since
comes back with it. A build or a change by hand still can't place one. The Worker keeps no versions yet, so
it can't see that such a save really is one; when it does, it must read the version itself, not be sent it.
A season's copy (`do: "copy"`) is taken at its word too, that its rain plans were so in the season it is
of: the Worker must check that season itself before anyone else can call it.

It doesn't check the scheduling rules again (times per week, places full, at camp, closures): the core
built it from that same setup. The core can (`writeWhy`), and "What it costs" says what that takes.

### How a change is sent

`screens/records/sent.ts` writes a change and reads it back, and nothing else knows the form. A built or
restored week says each activity once, however many days have it; a change by hand says each cell's
activity and each time block once. So 60 groups with 10 time blocks for 56 days, 60 activities, are
117 KB built (374 KB before) and 756 KB when every cell is changed by hand in one step (about 4.6 MB
before). An ordinary change is a few hundred bytes. What is kept and what a read answers are as before.

The most a request may be is 2 MB, counted as it arrives (`MOST_BYTES`, `cloudflare/src/requests/records-door.ts`).
Cloudflare allows 100 MB on its free plan, 8 MB for a stored row and 128 MB of memory (read 2026-12-25).

### What it costs

Free limits, read 2026-12-24
([objects](https://developers.cloudflare.com/durable-objects/platform/limits/),
[prices](https://developers.cloudflare.com/durable-objects/platform/pricing/),
[Workers](https://developers.cloudflare.com/workers/platform/limits/)): 10 ms of processor time a
request, 100,000 requests a day, 5 million rows read and 100,000 written a day, 1 GB an object. The objects' page
says 30 seconds a request, and also "the same" limits as any Worker; this is held to 10 ms.

Measured by `npm run measure` on GitHub's Linux machine (2026-12-24, CI run 51644566433), all at the
one address and in the one object a camp has, asked by the last of 20 people on the camp's list. Of each
time, about 2.9 ms is the asking, the sign-in, the list and the answering. **Reading the list is a trip
of its own to the object: about 0.7 ms** and a row for each person (not counted below). It was kept
because it is the simplest and fits; one trip for both would put the check of who may do what in two places. GitHub's
machines differ: a slower one the same day, before sign-in (run 51615362991), took 7.0 to 9.6 ms for
the large camp's three, so there the last of them would now pass 10. A half locked week costs a save the most, since each row goes through the core's
lock gate. Asking it only about rows that changed was tried and not kept: over two runs each way the
large camp's half locked save took 3.6 and 3.8 ms before, 4.0 and 4.0 after (on a Mac).

| Camp   | Cells | Open: rows read | Open: KB back | Open: ms | Save: rows read / written | Save: KB sent | Save: ms | Save, half locked: ms |
| ------ | ----- | --------------- | ------------- | -------- | ------------------------- | ------------- | -------- | --------------------- |
| Small  | 60    | 32              | 5             | 4.7      | 15 / 4                    | 0.7           | 4.2      | 5.3                   |
| Medium | 330   | 59              | 11            | 5.3      | 24 / 6                    | 1.7           | 5.0      | 6.7                   |
| Large  | 840   | 87              | 16            | 6.0      | 31 / 6                    | 3.0           | 5.3      | 9.2                   |

What is sent is as measured on 2026-12-25, since a save says each activity once (GitHub's run 51871852442); the rest is the older run's.

- **A second program adds about 1 ms to opening a week, more on a slow machine.** On GitHub's machine (2026-12-25,
  CI run 51867264279), with one more program that has one swim at a shared place: 6.0, 5.7 and 7.0 ms (small,
  medium, large) against 5.0, 5.0 and 5.7 without it, and 70, 120 and 176 rows read instead of 32, 59 and 87. It
  comes on top of the slower machine's times above, where a large camp is already near 10. More programs, or more
  shared times, were not measured. A season of one program asks nothing more.
- **A change by hand or a lock costs no more than saving a built week.** Measured on a Mac only so far
  (2026-12-25; `npm run measure` prints GitHub's figures on every run). Large camp, half locked in brackets: a built
  week 3.1 ms (4.2), one cell changed in every group of a day, or its Undo, 3.6 (4.0), a Lock or Unlock of
  a group's week 2.7 (2.9). They write 2 rows for a change in one day, and up to 6 for a lock.
- **Saving setup fits, with the clash check in it.** Measured on a Mac only so far (2026-12-25, a season of ten
  weeks, asked by the owner, whom no list is read for). Large camp with 28 fixed and recurring activities:
  3.3 ms for a save the core isn't asked about (an activity renamed), 3.8 to 4.0 when it checks the whole
  season for a clash. Small and medium: 3.1 to 3.3 with the check.
- **Rows and requests are nowhere near a limit:** 1,000 opens and 1,000 saves of the large camp in a day use 2% of the rows read and 6% of those written.
- **Past a day's row limit, the camp stops until midnight UTC.** Cloudflare may then fail anything asked
  of the camp's object, and one that is asleep can't start at all, so no week can be opened or saved
  until 00:00 UTC, late afternoon or evening in North America.
- **Time fits, but the large camp is close to 10 ms**, more so on the first request after a pause: that
  and the request that put the camp to sleep took 8 to 17 ms together. Going over now and then is let
  through. Cloudflare's own machines were not measured; a trial on a free account would settle it.
- **Checking every rule again on the Worker doesn't fit:** the core's `writeWhy` alone takes 1.3, 4.6
  and 9.7 ms (small, medium, large; in Node on the same machine), on top of the save.

**A bigger week costs more time, nearly all of it in the camp's own object** (`bench/long-week.ts`, on a Mac,
2026-12-25; GitHub's figures come with every run). "In front" is the Worker: sign-in, taking the request in and
handing it over. The rest is the camp's Durable Object:

| Groups | Time blocks | Days | Built: KB sent | Built: ms, all / in front | Every cell by hand: KB sent | Every cell by hand: ms, all / in front |
| ------ | ----------- | ---- | -------------- | ------------------------- | --------------------------- | -------------------------------------- |
| 22     | 8           | 5    | 9              | 3.3 / 3.6                 | 30                          | 6.6 / 3.5                              |
| 60     | 10          | 5    | 15             | 5.3 / 3.8                 | 75                          | 12 / 3.8                               |
| 60     | 10          | 14   | 33             | 6.0 / 3.8                 | 195                         | 29 / 4.4                               |
| 22     | 8           | 56   | 47             | 9.2 / 3.8                 | 258                         | 48 / 4.7                               |
| 60     | 10          | 56   | 117            | 15.3 / 3.8                | 756                         | 96 / 6.3                               |

"All" and "in front" are from two runs, so the smallest can cross. A change by hand reads and writes each
day once (`hand-edit-work.test.ts` counts it); before that the last line took 1,376 ms.

**Which limit holds each part** (read 2026-12-25):

- **The Worker in front: 10 ms** on the free plan
  ([Workers limits, CPU time](https://developers.cloudflare.com/workers/platform/limits/#cpu-time)). All of the above fit.
  Passed now and then it is let through ("some built-in flexibility"); passed "consistently", the request is
  stopped with error 1102.
- **The camp's object: 30 seconds**, by the table for objects like ours, which names no other figure for the free plan
  ([Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)); the Workers page also
  says to move heavy work to an object. Passed, there is "a heightened chance" that the object is stopped and started
  again. The same page's questions say objects have "the same" limits as any Worker, so it isn't plain that a free
  account gets the 30 seconds. **A trial on a free account settles it; until then, count on 10 ms.**

The public preview keeps its camp in the browser and asks no Worker for any of this, so no limit here touches it.

### Its refusals

In the core's shape, as above. Read and save, 400 unless it says otherwise:

| `says`                                             | When                                                                                                                                           |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `requestNotJson`, `requestMissing`, `unknownField` | It can't be read; `field` says where                                                                                                           |
| `requestTooBig` (413)                              | Over 2 MB, more than twice the biggest change we could make up; 400 when its days, or what they would keep, come to over 6 MB once written out |
| `savedByNewerVersion`, field `format`              | A built or restored week or a change by hand written another way: the page is older or newer, and says to reload                               |
| `noSuchWeek`                                       | The season, program or week isn't there                                                                                                        |
| `weekNotStarted`                                   | Above; read only                                                                                                                               |
| `notThisWeek`                                      | Its days, groups, time blocks or notes aren't the week's, or an item is in no cell                                                             |
| `notSetUp`, `cellLocked`, `staysWhereItIs`         | The activity setup no longer has, or the day, group and time block of what was moved, renamed or taken away                                    |
| `weekChangedSince`, `setupChangedSince` (409)      | Someone changed it since it was opened                                                                                                         |
| `cellByHand`                                       | A build would change a cell a person changed by hand: only a page from before builds kept those sends one                                      |
| `notBuiltYet`                                      | A change by hand or a lock on a week nobody has built yet                                                                                      |
| `cellChangedSince` (409)                           | A cell a change by hand touches, or its lock, isn't as the person saw it                                                                       |
| `savedByNewerVersion`                              | A newer Shoresh kept it                                                                                                                        |

And of a season's setup, with the row's `kind` and `id`:

| `says`                                         | When                                                                                            |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `noSuchSeason`, `noSuchRow`, `alreadyThere`    | It isn't there, or a new row's id is taken                                                      |
| `sameRowTwice`, `anotherSeason`, `seasonAlone` | One row twice in a change; another season's row; a season deleted along with anything else      |
| `linkToNothing`                                | It points at what isn't there; `link` says which field                                          |
| `holdsNoGroup`                                 | A holding division sent with no group for it to hold                                            |
| `inUse`                                        | Still used, by the row in `by` and `row`                                                        |
| `cantMove`, `heldAlone`                        | It can't move to another parent; a group in no division is held alone                           |
| `notAllowed`, `noSuchTerm`                     | A record's own rule, in today's sentence (`words`); a camp word for a term Shoresh doesn't have |
| `cantStartWeek`                                | The week can't be started, in today's sentence (`words`)                                        |
| `setupChangedSince` (409)                      | Someone changed the season's setup, or a camp word, since it was read                           |

A Worker that can't reach its records answers 502 with nothing, which the browser reads as no answer.

**Who may:** `/records/read`, `/setup/read` and `/setup/uses` need `seeCamp`; `/records/save`,
`/setup/save` and `/setup/start-week` need `changeCamp`, as routes in
`src/requests/requests.ts` like every other address, so nothing reaches the camp's object before the sign-in, the
person and their role are checked. The Worker tells the object who is saving, from the checked sign-in;
nothing in the request can. Only the saver's email is kept.

## Built: the whole camp's records

The object can keep everything a camp has, not only setup and one built week (docs/adr/0036). Nothing
in the app uses it yet: a week saved through `/records/` and one saved here are two separate homes until
they are made one, so no real camp may use it before then.

- `POST /camp/read` (`seeCamp`) answers the camp's revision, the camp itself (its words, seasons' setup,
  weeks) and every family's rows, each in the order first kept; one deleted and saved again (an Undo)
  comes last. It is streamed from the object to the Worker, so a camp past 32 MiB still opens.
- `POST /camp/save` (`changeCamp`) takes what changed, the revision it was made from and the save's own
  id. All or none. A revision is the time of its save, never one the camp has had; it is not a count of
  saves. Another revision than the camp's is refused (`campChangedSince`); the same id again is answered again
  and done once, for the last 50 saves, and after that refused as changed since. The sign-in says who saved.
  A seat or choice must name its own run as its bundle, and is deleted only from the bundle it is in.
- The tables are `keptCamp`, `keptSeason`, `keptWeek` and `keptRow` (`src/storage/kept-camp.ts`). Seats and
  campers' choices are stored a run at a time, so a 600-camper camp's Assign of 3,000 seats writes a few
  rows. No stored row passes 1.5 MB; a request is still at most 2 MB, which that Assign comes close to.

## Built: the whole app behind sign-in

The Worker gives out the whole app (`cloudflare/app`) at `/`, on one camp of its own that starts
empty: no choice of camps, no made-up camp and no day limit. Its one page and every file it asks for are
answered by `src/requests/requests.ts` after the same sign-in and role checks as any address. Its records
are kept by the camp's own object (`app/door/web-shelf.ts`), so they are there in another tab, browser or
day. What it is made of: `cloudflare/app/README.md`, "On a camp's own site".

## Built: the first page, one week

The open trial's page (below); the Worker no longer gives it out, as the app took its place at `/`
(screens-shape.md, slice 1). `screens/README.md`, "`week/`", says what decides what it shows.

- **The look is today's:** the grid, rail, checks and progress bar use the Salesforce screens' own
  style files and tokens, read when the page is built, so the two can't drift apart.
- **The words are today's:** `as-today.test.ts` runs today's own code beside the new for every rulebook
  week records can hold.
- **Drawn with no framework:** plain TypeScript. One read-only screen doesn't need one; the choice for
  editing screens is still open (below).
- **The page's copy of the core** is built with the `live` feature (`core/README.md`, "WebAssembly"), so
  it can say how far a Generate is while it runs. Cancel ends its background worker.
- **What isn't there yet:** Generate again (Rebuild keeps the old week as a version, so it comes with
  versions), drawing changes by hand and locks (what they do is built and tested), the Group and Activity views, choosing another week.
- **What setup changed since** is said with the checks, in "Update to match setup"'s words
  (`screens/week/setup-changed.ts`; protocol 9.9). Not said yet: a fixed or recurring activity, or an
  elective set, that setup moved or added, as camp records don't hold when those meet. It comes with
  setup's own records. The core takes this over when it gets "Update to match setup" (`core.md`).

## Built: the open trial

The first page with made-up camps, for anyone: no sign-in, no account, nothing of anyone's
kept anywhere but their own browser tab. It is a build of its own (`cloudflare/build/trial.ts`,
`npm run trial:build`), not the real page switched into another mode, and runs on this computer only
until Greg has it put online. `cloudflare/README.md`, "The open trial", says how to run it.

- **Only static files:** the page, its scripts, the core's WebAssembly and the made-up camps, given out
  as they are. None of our Worker code, no Durable Object, no records address, no cookie and no request
  to another site (true of our page; with the hosting site's own network-error reporting on, the
  visitor's browser may itself report connection failures to Cloudflare). It lives under a path (`/try` for now; `npm run trial:build -- /other` for another)
  and links nothing outside it. `/try` opens on a choice of camp; each camp has an address of its own
  (`/try/<camp>/`), so a reload stays there.
- **The records are the browser's own:** `screens/records/in-browser.ts` answers the same questions as
  the camp's store (what a save answers, the revision handed back, "changed since", a change by hand, a
  Lock) and passes all the same shared tests (`screens/records/test/`). A built week is kept in the tab (`sessionStorage`)
  through a reload, and is gone when the tab closes. Where the browser keeps nothing or is full, it
  still works and forgets on a reload. A set time and a locked cell stay where they are, as in the camp's
  store: it asks the page's own core, in the background, which cell a lock holds (LOCK-4.13). If the core
  can't be asked, nothing is saved and the page says it can't tell.
- **The headers are the real page's** (`_headers`, `cloudflare/src/page/policy.ts`): the strict policy
  (no inline script, nothing loaded or asked from another site), `nosniff`, no framing, a referrer
  policy. At the bottom of every page it says "This is a preview", and nothing more. Each page, and
  only a page, also has `cache-control: public, max-age=0, must-revalidate, no-transform` (one rule per page), so Cloudflare adds no script
  to it; on every file it would stop the core being compressed. `test/trial-page.test.ts` reads the
  headers of each kind of file as really served.
- **It looks like the app:** the choice is today's blank state (`emptyState`) on today's dot field
  (`dotField/field.js`, `dotField.css`, `emptyState.css`, `emptyState.html`), read from `force-app` at
  build, not copied; only the pointer and drawing listener is rewritten for a page without LWC
  (`page/dot-field.ts`). Each camp is a raised card as in Roots. All colours, spaces, shadows and sizes
  are the tokens' (`test/trial-build.test.ts` fails on a literal in `trial/trial.css`). A week not yet
  built, and one being read or built, is that same blank state, in the shared page, so a real camp's
  page has it too, and nothing moves between them.
- **A file that doesn't come** (the camp's data, the core): the page says Shoresh didn't answer and
  offers Reload; it never waits for ever (30 seconds for the camp's file, 60 for the core) and never
  says to sign in, since there is none (`HAS_SIGN_IN` in `where.ts`).
- **The core's file names no one's computer:** it is built with `core/build-wasm.sh`, which writes the
  builder's folders as `/core`, `/cargo` and `/rustc`; the page's and the trial's builds refuse one that doesn't, and
  a test reads every published file for `/Users/` and `/home/`.
- **The camps are plain data files** (`cloudflare/trial/camps/*.json`, a week as camp records hold
  it), separate from the code: a file put in is offered, a file taken out is not, and a replacement set
  needs no code change. `test/trial-camps.test.ts` holds whatever is there to the records, to the
  engine (the Rust core and today's JavaScript engine build the same week from each, byte for byte, as
  `as-today.test.ts` also checks their grid and checks) and to every kind of setup the records hold.
  The choice shows each camp's true numbers, counted from the file.
- **What it costs (measured on this computer, 2026-12-24):** 20 files, 2.0 MB in all (745 KB if each is
  compressed), most of it the core's WebAssembly (1.66 MB). A camp's own data is 11 KB (Small) and
  26 KB (Medium). Generate takes about 60 ms for Small and 80 ms for Medium (the press to the grid
  drawn), in Chrome, three runs each.
- **What in the made-up camps changes the week, and what is only there:** a test
  (`trial-camps.test.ts`, "each piece of setup that can change the week does, taken out") takes out,
  one at a time, and sees the week change for each: every off time; every week exception on an
  ordinary activity, group or place; the place of each fixed or recurring activity (Lunch, Rest Time,
  Cabin Clean-Up); and, for each place with no limit, gives it one. That is all it covers. Present
  only, tested to change nothing: the off exceptions on a fixed or recurring activity (Flag Raising,
  Cabin Visit), which only decide what a blank week places, and this page doesn't run a blank week;
  the limit of Nature Center, which another exception closes anyway; and "Lunch is no longer set up
  here", which the real screens show after setup changes, and this page never shows, since its setup
  never changes. Another test holds that no cell is left open.
- **Not in the made-up camps, because records can't hold it yet:** special days and
  imported weeks. They are left out, not faked; they come when the records hold them. Each has one program.
- **The settings for uploading it later** are a file of their own (`cloudflare/trial/wrangler.jsonc`):
  static files only, no web address of its own (`workers_dev` and `preview_urls` stay off), no routes,
  no `main`, bindings, `vars` or observability, no account, domain, address or secret (the repository
  is public). It may be put online by Greg's decision. The real Worker's settings keep their guard
  against every upload but the one `skills/install-cloudflare/deploy-camp.sh` makes, and
  `test/trial-build.test.ts` holds that the guard is there and the trial's exact list of settings. Names in it and in the page's storage key carry no old
  name.
- **Going online, when Greg decides** has one home, the skill `skills/put-trial-online/SKILL.md`, in
  working order: look first without changing anything, prepare, set, check straight after, take it down
  fast. No host or account is written in it or here. The points that matter most: exactly two routes,
  `<host>/try` and `<host>/try/*`, never `/try*` (which would take `/tryouts` from the other site);
  the real app never on this hostname, not even to rehearse; only a core built with
  `core/build-wasm.sh`; Bot Fight Mode and Network Error Logging are whole-site settings and Greg's call.
- **What is separate, and proven:** the trial's scripts hold none of the real records' web code or
  sign-in, and the real page holds none of the trial's records (`test/trial-build.test.ts`; the build
  itself refuses a file that is not on each one's list).

## Before a real camp uses it

Gates, not advice: until each is true, no real camp's data goes in.

- **A hostname of its own** (`camp.example`, or a name under it that nothing else uses). Never a path
  on a domain shared with another site: any page on the same hostname can read what this one can, and
  act as the person signed in. `BASE_PATH` is for the open trial's made-up camps only, never for the real
  app, not even to rehearse it.
- **Always Use HTTPS is on** for it (Cloudflare dashboard, the domain, **SSL/TLS**, **Edge
  Certificates**), so nothing is ever asked for or answered in the open.
- **HSTS is on once the hostname is its own**, so a browser never tries without it. Not sooner: it
  would bind every other page on a shared hostname too.
- **A week brought over from Salesforce goes through the same join as an import** (INGEST-4.20), since
  an old week there can hold one time block or group twice. From then on, and from the first import here,
  a Restore must list what had no room (`noRoomSaid` in `cloudflare/app/door/published/restore.ts` answers none).
- **Which limit a free account's object has is measured** ("What it costs"): 10 ms of processor time a request, or
  30 seconds. Cloudflare's pages say both. At 10 ms the largest weeks, and one hand edit of every cell, don't fit.

## Planned

- **The camp's own free Cloudflare account.** Making it and accepting Cloudflare's terms is the
  camp's. The rehearsal uses an account that already exists; signing in to it and accepting terms
  stay Greg's, never an agent's (P, step 6).
- **Screens:** the core half of every screen (rules, words, door calls, record shape) in plain
  TypeScript, drawn by Cloudflare's own drawing layer: whichever is quickest there (maybe React),
  chosen in step 5 with a small trial (Greg, 2026-12-16; P, "Decided at the stopping point").
- **Back end:** a Worker that answers the screens' calls. The week itself is built in the browser
  (above).
- **The open preview's screens** say so when the tab couldn't keep a save: `setup-in-memory.ts` still
  answers saved, and the camp then lasts only until the page is reloaded.
- **The rest of the records:** setup's screens, versions, publishing, imports
  and special days, through the same doorway.
- **Changing the list of people:** a screen and an address for an admin. The list is kept already.
- **Saving and opening a camp file.**
- **The connector** reaching it through the same seam (`at`) the families use today (S:96).
- **Status on the menu:** Part, until the protocol says it is Full. A camp may pick it while it is
  Part, with what's missing listed (Greg, 2026-12-13).

Open, not covered by any step-1 report:

- How the screens' Salesforce error shape and record shape map onto a Worker's replies (the
  neutral shapes the core defines first; S:55-56).
- Whether the outside-system doors (`Incoming*`, `Outgoing*`) are offered on Cloudflare at all;
  the plan does not list them.
