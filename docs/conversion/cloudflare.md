# Cloudflare part: what is only true there

Citations: see `README.md`. **Built** (`cloudflare/`): a Worker that puts sign-in with roles in front of one
camp, keeps that camp's records and gives out the whole app; and, apart from it, the preview's choice of
made-up camps, static files for anyone with no sign-in. The Worker runs on a developer's own computer
only. No camp can use it yet. The rest of this page under "Planned" is the plan (P, "The shape" and
step 6), not drawn from built code.

## Built: the Worker's answers

`cloudflare/README.md` says how to run and check it. What is only true there:

- **One setting says where on its site it lives** (`BASE_PATH`: `/`, or a path such as `/try` when
  something else serves the rest). It answers only inside it: under `/try`, `/try/me` but never
  `/tryout`. Every link, asset or cookie a later piece adds stays inside it.
- **Statuses** are the ones core-shape.md section 2 gives: refused 400, changed since 409,
  unexplained 500. The 500 carries no support code: nothing keeps the detail a code would stand for
  yet (CORE-6.15).
- **The Worker's own refusals** have the core's shape (`{"failure":{"kind":"refused","problem":{"says":...}}}`):

  | `says`          | Status | When                                                                  |
  | --------------- | ------ | --------------------------------------------------------------------- |
  | `requestTooBig` | 413    | Over 2 MB; over 16 MB at the camp's save                              |
  | `noSuchAddress` | 404    | Any address it doesn't have, inside the base path                     |
  | `wrongMethod`   | 405    | Another method than the address takes                                 |
  | `notOnlineYet`  | 503    | It wasn't started on this computer or put online by the deploy script |
  | `dayLimit`      | 429    | The free account's allowance for the day is used up (below)           |

- **The Worker builds no week** and carries no core (next).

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
- **Addresses about people:** `GET /me` (who is asking, their role, what it allows), `GET /people` (the
  camp's list, the owner first) and, to change it, `POST /people/add` and `/people/role` (`{email, role}`)
  and `/people/remove` (`{email}`). All but `/me` are for admins only. Answers are `{"answer":...}`.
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
  Only the owner setting gets in until someone is on it. An admin changes it in Settings, People; the
  owner can't be removed or lowered. Cloudflare Access must let the person in too
  (`skills/install-cloudflare/sign-in.md`).
- **Not there yet:** outside systems and the AI connector. A program's own Access sign-in (a service
  token) is refused.

## Built: a week and a season's setup, in the browser

A screen reads and saves through one doorway, `CampRecords` (`screens/records/records.ts`, with its
own `screens/README.md`): `read` opens one program's week with that program's setup and what the
season's other programs do in it, in one request; `save` keeps a built week, a change by hand, or a Lock or
Unlock, all of it or none. A second beside it, `CampSetup` (`screens/records/setup.ts`), reads a season's
whole setup and saves a change to it. Both are answered in the browser (`in-browser.ts`,
`setup-in-memory.ts` through `camp-in-browser.ts`) and held to the same shared cases
(`screens/records/test/`).

The Worker answered the same two from tables of its own until 2027-01-01, when the whole camp's records
(below) became the one home on the server. Those tables are still made by the released table steps,
which are never edited, and nothing reads or writes them. No real camp had data in them.

**A built week saved after setup changed is refused**, and the week is built again: a build takes a
second. Salesforce's own screens check such a save cell by cell today; how they come to this doorway is
settled when that adapter is written.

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

**To settle before an AI connector reaches a store on the server:** a change that names the locks it leaves
passes the lock gate, and a store can't tell a real Undo from any other request that does so. Only the
screen's Undo and Redo send one today. LOCK-4.13 says an AI's change is refused at a lock, so its door
mustn't let it name them.

**A change to setup** is a list of rows to add, change or delete, in any order, all or none
(`setup-plan.ts`, `setup-store.ts`):

- **Made from older setup, it is refused** (`setupChangedSince`), whichever rows either change touched.
- **The same one sent again** gets the answer it got the first time. The browser's copy remembers the
  last 50 and whatever made a season, as a tab's storage is small; an older one is refused as changed
  since.
- **Text with half an emoji in it** is refused as a request that can't be read.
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
  asked, nothing is saved: the answer is `unexplained`.
- **The weeks follow a program's new days** in the same save (WEEK-2.7), or stay and why is said. If a
  week can't be saved with its new dates, nothing is.
- **A new season** comes with its program and its weeks (`new-season.ts`).
- **A week is started here** too (`startWeek`), from `start.ts`; one already started is left as it is.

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

Neither is a camp's own backup. **Save Camp File** (Settings, admins alone) is: the whole camp in one
`.camp` file with its form number, campers' names and all, without the list of people
(`cloudflare/app/door/camp-file.ts`). Only an admin has the button, which asks again who is signed in when
pressed, and that is the whole rule for saving:
a scheduler's page already loads the whole camp to work with, so the server can't refuse that read without
breaking scheduling. **Open Camp File**
(the same card, refused by the server to anyone but an admin) puts one in place of all the camp keeps, brought up if its form is older,
refused if newer, cut off or changed; the camp is saved to a file first. Pages open on it ask to be
reloaded, as after "Putting a camp back".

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
4. A page opened before is refused at its next save, and has to read the camp again. So is an AI's change to
   a week it read before.
5. Put back to before its first save, the camp is empty, as when it was first opened.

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
  Only then is the camp given a new revision and mark: written any earlier, they would go back too. That
  waits for no later call: each time the camp's object starts, before its first read or save, it compares
  the newest way back in `way-back` with the one it is marked for. While `way-back` can't be read, the camp
  gives no answer.
- No page can save over a restored camp with something it saw later, whether or not that second call gets
  through: the camp's revision is at least the time of its save. The new revision adds one thing: a save the restore took back, sent again because its
  reply was lost, isn't done again.
- "The PITR API is not supported in local development" (the same storage API page). The tests use a
  stand-in (`local/history.ts`), so **that the camp really goes back is unproven until the online
  rehearsal does it once**, and reverses it.

### What Generate reads, and where it is kept

`screens/records/generate.ts` turns an opened week into the core's `generate` request and the answer
into a save (`rulebook-in-tab.test.ts`, which also lists the cases left out):

- **Every rulebook week case that records can hold is kept and opened the same.**
  `rulebook-in-tab.test.ts` tries each one; any it can't hold are listed there by id, with why. A new case
  that fits needs no edit anywhere. A new one that doesn't fit fails the test until it is listed.
- **Of those, every one that setup lets be built is built, saved and opened again the same.** The ones
  setup stops are listed in the test by id.
- **Most are built to the rulebook's own week.** The others are compared only with a fresh full build by
  the same core: every "Fill Open cells" case (which isn't kept yet), found from the case itself, and
  the cases that ask for an option in a way records can't hold (0, and "2" as text), listed by id.
- Only two cases have an elective set in them, so electives are the least proven part.

The cases records can't hold are listed in the test, with why: what isn't kept yet (imported weeks,
special days), and setup no camp can have, or a deleted group's row (which `setup-store.test.ts` has a
case of).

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
program never asks. All 43 rulebook cases with other programs give the rulebook's week
(`cloudflare/test/other-programs.test.ts`).

**Before a camp uses it:** building a week again replaces the one that was there. Salesforce keeps
"Before Rebuild" first; versions are a later piece and must come before this is used for real.

### What a save of a built week checks

The browser built the week, so the store checks what the browser could get wrong or make up:
that it is made from the camp's latest copy; that it is this week's days, groups and time blocks;
that every activity is set up; that locked cells stay (the core's own lock gate, LOCK-4.13); that
set times, electives, special events and trips stay, by the same name, with none added; and that the
notes are about this week's cells, for a reason the core gives. An activity's name is always setup's.
When several are wrong, the first is said, in one order wherever the week is kept: each day's cells, then
the notes, then what must stay, day by day (`builtRows` and `staysIn` in `week-checks.ts`).

A version put back (`restoredWeek`) is held to all of this but one: an activity deleted from setup since
comes back with it. A build or a change by hand still can't place one. This store keeps no versions, so
it can't see that such a save really is one; one on the server must read the version itself, not be sent it.
A season's copy (`do: "copy"`) is taken at its word too, that its rain plans were so in the season it is
of: a store on the server must check that season itself before anyone else can call it.

It doesn't check the scheduling rules again (times per week, places full, at camp, closures): the core
built it from that same setup.

### What it costs

Free limits, read 2026-12-24
([objects](https://developers.cloudflare.com/durable-objects/platform/limits/),
[prices](https://developers.cloudflare.com/durable-objects/platform/pricing/),
[Workers](https://developers.cloudflare.com/workers/platform/limits/)): 10 ms of processor time a
request, 100,000 requests a day, 5 million rows read and 100,000 written a day, 1 GB an object. The objects' page
says 30 seconds a request, and also "the same" limits as any Worker; this is held to 10 ms.

- **Rows written are held by tests**: a large Assign (`kept-camp.test.ts`), and for a 616-camper, 8-week camp
  Import, Assign, Finalize and Clear (`big-camp.test.ts`). A camper is a row each, so the first Import of a
  summer writes about 630 rows; the others write under 15.
- **What a large camp costs** is measured by `npm run camp:measure` (`bench/kept-camp.ts`), and how long a
  person waits for it by `npm run camp:speed` (docs/adr/0036 has the numbers). On one Mac, 2027-01-01: a summer
  saved whole is 9.9 MB, saved in 0.23 to 0.38 s. The page opens one summer with 0.7 MB in one reply, and five
  with 3.3 MB, without the runs' seats; a week's run is 1.2 MB more. The object's own code unpacks and saves a
  16 MB request and reads five summers with its heap held to 120 MB; before saves came packed it ran out at 88
  MB (`bench/object-memory.ts`). workerd here holds to no row limit (it stored 8.5 MB) and no memory limit, so
  neither is confirmed.
- **Processor time for reading and saving the whole camp has not been measured.** A trial on a free
  account would settle it, and which limit its object has.
- **Past a day's row limit, the camp stops until midnight UTC.** Cloudflare may then fail anything asked
  of the camp's object, and one that is asleep can't start at all. The page then says the time it works
  again. Cloudflare documents no error for this: the Worker knows it by the words reported of it
  (`src/log.ts`), and by code 1027 once the day's requests are used up. Both are still to be seen online.

The public preview keeps its camp in the browser and asks no Worker for any of this, so no limit here touches it.

### What a read or a save of a week refuses

In the core's shape, as above:

| `says`                                             | When                                                                                            |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `requestNotJson`, `requestMissing`, `unknownField` | It can't be read; `field` says where                                                            |
| `savedByNewerVersion`, field `format`              | A built or restored week or a change by hand written another way: the page is older or newer    |
| `noSuchWeek`                                       | The season, program or week isn't there                                                         |
| `weekNotStarted`                                   | Above; read only                                                                                |
| `notThisWeek`                                      | Its days, groups, time blocks or notes aren't the week's, or an item is in no cell              |
| `notSetUp`, `cellLocked`, `staysWhereItIs`         | The activity setup no longer has, or the day, group and time block of what was moved or renamed |
| `weekChangedSince`, `setupChangedSince`            | Someone changed it since it was opened                                                          |
| `cellByHand`                                       | A build would change a cell a person changed by hand                                            |
| `notBuiltYet`                                      | A change by hand or a lock on a week nobody has built yet                                       |
| `cellChangedSince`                                 | A cell a change by hand touches, or its lock, isn't as the person saw it                        |
| `savedByNewerVersion`                              | A newer Shoresh kept it                                                                         |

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
| `setupChangedSince`                            | Someone changed the season's setup, or a camp word, since it was read                           |

## Built: the whole camp's records

The one home of a camp's records on the server: everything the camp has (docs/adr/0036), in the camp's
own object, one object for a camp.

- A camp too big for one reply is read in pieces of about 4 MB, each from one query. A reply that isn't the
  last says where the next starts and at which revision; saved meanwhile, and the page reads from the start.
- `POST /camp/read` (`seeCamp`) answers `{"same":true}` to a page that holds the camp as it is now
  (`held`: its revision and put-back mark); else the camp's revision, the camp itself (its words, seasons' setup,
  weeks) and every family's rows, each in the order first kept; one deleted and saved again (an Undo)
  comes last. Each reply is streamed from the object to the Worker, never read whole there.
  Asked with `apart`, as the page asks, it leaves out the runs' seats and choices and names those runs; asked
  for a `run` at a revision, it gives that run's. A page from before asks without, and is given all of it.
- `POST /camp/save` (`changeCamp`) takes what changed, the revision it was made from and the save's own
  id, as JSON or that JSON packed with gzip (known by its first bytes). All or none. A revision is the time of its save, never one the camp has had; it is not a count of
  saves. Another revision than the camp's is refused (`campChangedSince`); the same id again is answered again
  and done once, for the last 50 saves, and after that refused as changed since. The sign-in says who saved.
  A seat or choice must name its own run as its bundle, and is deleted only from the bundle it is in.
- `POST /camp/open` (`useCampFile`, admins) takes a camp file in parts, each shaped as a save and at
  most `MOST_SAVE_BYTES`. Nothing changes until the last; then the camp is all of the file or, on any no,
  as it was. Refused if anyone saved since the revision it names.
- The tables are `keptCamp`, `keptSeason`, `keptWeek` and `keptRow` (`src/storage/kept-camp.ts`). Seats and
  campers' choices are stored a run at a time, so a 600-camper camp's Assign of 3,000 seats writes a few
  rows. No stored row passes 1.5 MB, under the 8 MB Cloudflare says it stores (2 MB before). A save is at
  most 16 MB (`MOST_SAVE_BYTES`), a read request 2 MB (`MOST_BYTES`, `src/requests/records-door.ts`),
  counted as it arrives; the page measures a save first and says in words what is too big. A 616-camper,
  8-week camp is about 10 MB in one save.
- **Who may:** `seeCamp` to read and `changeCamp` to save, as routes in `src/requests/requests.ts` like
  every other address, so nothing reaches the camp's object before the sign-in, the person and their role
  are checked. The Worker tells the object who is saving, from the checked sign-in; only the saver's email is
  kept. A Worker that can't reach its records answers 502 with nothing, which the browser reads as no answer.

## Built: the whole app behind sign-in

The Worker gives out the whole app (`cloudflare/app`) at `/`, on one camp of its own that starts
empty: no choice of camps, no made-up camp and no day limit. Its one page and every file it asks for are
answered by `src/requests/requests.ts` after the same sign-in and role checks as any address. Its records
are kept by the camp's own object (`app/door/web-shelf.ts`), so they are there in another tab, browser or
day. What it is made of: `cloudflare/app/README.md`, "On a camp's own site".

## Built: the preview's choice of camp

The preview's first page offers made-up camps, for anyone: no sign-in, no account, nothing of anyone's
kept anywhere but their own browser. It is built with the app (`cloudflare/app/build.ts`, from
`cloudflare/build/trial.ts`) and given out as static files (`skills/put-trial-online`).

- **Only static files:** no Worker code of ours, no Durable Object, no records address, no cookie and no
  request to another site (true of our page; with the hosting site's own network-error reporting on, the
  visitor's browser may itself report connection failures to Cloudflare).
- **The headers** (`_headers`, `cloudflare/src/page/policy.ts`) are the real page's: the strict policy
  (no inline script, nothing loaded or asked from another site), `nosniff`, no framing, a referrer
  policy.
- **It looks like the app:** the choice is today's blank state (`emptyState`) on today's dot field
  (`dotField/field.js`, `dotField.css`, `emptyState.css`, `emptyState.html`), read from `force-app` at
  build, not copied. All colours, spaces, shadows and sizes are the tokens' (`test/choice-build.test.ts`
  fails on a literal in `trial/trial.css`). `test/choice-page.test.ts` walks it in Chrome.
- **The core's file names no one's computer:** it is built with `core/build-wasm.sh`, which writes the
  builder's folders as `/core`, `/cargo` and `/rustc`, and the build refuses one that doesn't.
- **The camps are plain data files** (`cloudflare/trial/camps/*.json`, a week as camp records hold
  it), separate from the code. `test/trial-camps.test.ts` holds whatever is there to the records, to the
  engine (the Rust core and today's JavaScript engine build the same week from each, byte for byte) and
  to every kind of setup the records hold. The choice shows each camp's true numbers, counted from the
  file.

## Before a real camp uses it

Gates, not advice: until each is true, no real camp's data goes in.

- **A hostname of its own** (`camp.example`, or a name under it that nothing else uses). Never a path
  on a domain shared with another site: any page on the same hostname can read what this one can, and
  act as the person signed in. `BASE_PATH` is for made-up camps only, never for a real camp's app,
  not even to rehearse it.
- **Always Use HTTPS is on** for it (Cloudflare dashboard, the domain, **SSL/TLS**, **Edge
  Certificates**), so nothing is ever asked for or answered in the open.
- **HSTS is on once the hostname is its own**, so a browser never tries without it. Not sooner: it
  would bind every other page on a shared hostname too.
- **A week brought over from Salesforce goes through the same join as an import** (INGEST-4.20), since
  an old week there can hold one time block or group twice. From then on, and from the first import here,
  a Restore must list what had no room (`noRoomSaid` in `cloudflare/app/door/published/restore.ts` answers none).
- **Which limit a free account's object has is measured** ("What it costs"): 10 ms of processor time a request, or
  30 seconds. Cloudflare's pages say both.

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
- **The connector** reaching it through the same seam (`at`) the families use today (S:96).
- **Status on the menu:** Part, until the protocol says it is Full. A camp may pick it while it is
  Part, with what's missing listed (Greg, 2026-12-13).

Open, not covered by any step-1 report:

- How the screens' Salesforce error shape and record shape map onto a Worker's replies (the
  neutral shapes the core defines first; S:55-56).
- Whether the outside-system doors (`Incoming*`, `Outgoing*`) are offered on Cloudflare at all;
  the plan does not list them.
