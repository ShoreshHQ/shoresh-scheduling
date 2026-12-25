# Today's screens on a plain web page

The app's own Lightning web components, unchanged, outside Salesforce: this draws `c/app` on a plain
page over the made-up camp in the tab. Nothing here goes online.

- `npm run app` (from `cloudflare/`) builds it and gives it out on this computer. It needs `npm ci` in
  the repo's own folder too, and the browser's core: `core/build-wasm.sh --features live --target-dir target/live`.
- `npm run app:test` builds it and walks it in Chrome by mouse, keyboard and touch; any console error
  fails. `PICTURES=<folder>` keeps pictures. GitHub runs it for every change to a screen.

`built/` has the open trial's own addresses, so it can go in the trial's place: `/try/` chooses a camp, with
the trial's own page, `/try/small/` and `/try/medium/` open one, and `/try/blank/` starts one from blank. Each camp's file, week and changes are its
own. `trial/wrangler.jsonc` still gives out the trial; putting this there is a step of its own.

What Salesforce would supply, and who does here:

- **Apex calls:** `door/`, one file per family of calls. `door/table.ts` says which file is whose. To
  answer a call, add it to its file. One not answered yet says "That isn't here yet.", and its name is in
  the console.
- **The camp:** `door/camp.ts` keeps it in the tab, in the store every camp uses
  (`../../screens/records/camp-in-browser.ts`), which has every rule and refusal. A visitor's camps are the size of
  real ones, about 150 and 300 campers a week for 8 weeks: a short table each (`camps/small.ts`,
  `camps/medium.ts`), with campers per bunk and the number of weeks at the top of `camps/made-up.ts`. The tests'
  camps are the trial's own, small enough to say every cell of; `camps.ts` makes their files with when their set
  times meet. The build writes both: `built/` for a visitor, and `built-for-walks/`, the same app at the same
  addresses with the tests' camps, which every walk opens unless it asks for `BUILT`. A week no one has built is laid down from setup each
  time it is opened (`door/start-week.ts`), and what has no room is said.
- **Where the tab keeps it:** `door/kept.ts` and, in the browser's IndexedDB, `door/shelf.ts`: "What the browser keeps",
  below.
- **Seasons:** `door/seasons.ts` (the camp, and a new season), `door/season-copy.ts` and `door/season-contents.ts`
  (what deleting one takes with it). An archived season takes no
  change, whoever asks: `camp.ts` refuses it.
- **Setup:** the `door/setup*.ts` files. A screen's row becomes the store's in `door/fields.ts`, both ways.
- **`lightning-*`:** `lwc/lightning/`, each held to Salesforce's reference by `test/stand-ins.test.ts`,
  which also fails when a screen uses one, or an attribute of one, that isn't made.
- **Salesforce's small modules:** `lwc/salesforce/`. Pop-up messages are shown by `page/toast.ts`.
- **The week's builder:** `core/pieces.ts`, the Rust core in a background worker (`core/core.ts`, which also
  answers whether a save leaves what is locked), in the place of
  `generatedSchedule/pieces.js`. It asks with the request the camp's own pages make
  (`screens/records/generate.ts`), and stops at anything that isn't sent yet. `../test/app-core.test.ts` holds its weeks to today's engine's.
- **A core that never answers:** a save, a seat or Roots' seats wait for it a minute in all (`forSaves`,
  `../page/core-in-background.ts`), then it is stopped, and the next question gets a fresh one.
- **Roots** shows its table at once and its elective seats when the core has counted them, or says on their card
  that they couldn't be read (`page/roots-seats.ts`, in the place of `roots/seats.js`).
- **Dragging by finger:** `page/touch-drag.ts` makes a mouse's drag events, so no screen knows. A walk drags
  either way with `test/gestures.ts`.
- **A narrow page:** the menu is closed to one row (`page/menu-row.ts`), so the screen comes first.
- **Before the app is up:** `page/index.html` is ordinary text, with its look in attributes alone, so it can be
  read whichever file never came, in high contrast too.
- **Headers:** the trial's own (`build/trial.ts`). `no-transform` is on the pages alone, so Cloudflare squeezes
  every other file; `serve.ts` does the same here.
- **Settings:** `words/` has this page's own words for About and Getting started, and `page/settings.ts`
  leaves out the terms, because today's are about the app in Salesforce. A
  step of Getting started, and what is learned, come by themselves once every call they need is answered.
  The terms come only when `page/index.html` says they are this page's and no `[BLANK]` is left in them.

`build.ts` puts those in, and also swaps three lines of Salesforce's engine, so that it writes styles the
way the page's policy allows, and one of `c/errors`, so that no support code is offered that nobody could
look up. It stops when any of them no longer reads as it did.

`licences.ts` makes `licences.txt`, and the list of parts in Settings, from what is really in the built
files, and stops the build at a notice or a library it has no licence for.

**Checking types:** from `cloudflare/`, run `npm run types`. `tsc -p .` skips part of the tests.

## Answering a family's calls

A family's answers go in its own files in `door/`. A shared one (`camp.ts`, `kept.ts`, `here.ts`) changes only for
what no family can do alone: something that must be kept in the same step as the camp, or that every family must
be held to. Versions and hand edits each had one. Say it in the PR, with who else reads it.

- **Say which season.** A camp may have several: `camp.setup(of)` and `camp.changeSetup(plan, { of })` take a season's
  id or any row's of it, and refuse one that is gone. With none, it is the season the screens open on. The camp's
  words are `camp.campWords()`. `camp.keep` refuses any row of an
  archived season's schedules, its built weeks too.
- **Change setup** with `camp.changeSetup`: it is given setup as it is when its turn comes and answers with the
  rows to change, so nothing is saved over a change it didn't see.
- **Keep rows of your family's own** with `camp.keep`, all or none, and read them back with `camp.kept`. Each kind
  is a line in `door/kept-kinds.ts` with its shape, and a row that isn't of it is refused as it is kept, so say in
  today's words first what a person can get wrong (a note too long).
- **What starts out in a camp** is in its file, `{camp, rows}`: the medium camp's campers and their choices are
  rows there (`camps/made-up.ts`), beneath whatever the tab has kept since.
- **What goes with what:** a row that is nothing without another (a camper's choices without the camper) says so in
  `GOES_WITH` (`door/kept-kinds.ts`), and goes when that is deleted from setup, with what goes with it in turn.
- **A save that waits for the core** (`camp.askCoreRaw`) looks at `camp.saves()` before and after, and starts again if
  anything was kept meanwhile (`door/linked-choices.ts`, `saveRun` in `door/seat-checks.ts`).
- **Asking the core:** `camp.askCore(request)` gives its answer and throws what it refused, in its words;
  `camp.askCoreRaw(text)` gives the reply as it came, for a family that reads a refusal itself.
- **Along with a save of setup:** `camp.alongSetup(name, fn)` is asked for every save of setup, whoever makes it, and
  answers the rows to keep in the same step (what Shoresh learned forgets guesses there). What changes beside setup
  (a linked choice) asks `camp.alongside(save)` itself.
- **A schedule** is a row of the kind `schedules`, found by `ofSchedule(id)`.
- **What goes together is kept in one step:** `changeSetup` and `camp.records.save` both take `beside`, your own
  rows, kept with it or not at all. What the tab can't keep is refused whole, in plain words.
- **An answer waits until it is written.** The door does that for every call (`camp.whole`), so a family keeps with
  `camp.keep` and returns. When the browser can't write it, that call, and any other that read or kept on top of it,
  is refused, and the camp is again as it was last written.
- **A schedule holds only its own facts** (`door/schedules.ts`), and is refused with any other. What else a family
  knows of one (when a version was saved, who published it) is a row of that family's own kind under the
  schedule's id: all kept under it goes when its season, program or week is deleted.
- **The generated week isn't a kept schedule.** It lives in `camp.records`, which `GeneratedScheduleController.saveWeek`
  saves it to; `schedules()` and `ofSchedule(draftOf(program, week))` give it with the others.
  What a build newly places is held to setup as it is in the save's own turn (`built-by-setup.ts`).
- **Publishing and versions** (`versions.ts`, over `version-rows.ts`, `publish.ts`, `restore.ts` and
  `open-schedule.ts`). What replaces a week keeps it as a version first: ask `newSchedule` for its rows and keep them
  in the same save, `camp.keep`, or `camp.records.save(week, rows)` for the generated one. What was ever published
  has a `publishedAt` in `listed(camp)`, and keeps its week and program from being deleted (`setup-deletes.ts`); with
  none, `camp.changeSetup` takes away every row under the id of a schedule whose week or program goes. A week that has special days has them carried into a published copy (`publish.ts`).
- **Manual Build's week** is a kept schedule, opened by `openManualDraft` (`manual-draft.ts`) and started blank or
  as another week by `manual-start.ts`, over `copy-week.ts` and `week-rules.ts` (why something can't go in a week).
- **Changes made by hand** are `hand-edits.ts` on both screens. The generated week's go through `camp.records`, whose
  rules decide them, locks included. To put whole days in its place use `camp.records.replace`, which is given the
  week as it is when its turn comes and refuses it all when that isn't the week that was seen.
- **Setup and a week, cell by cell,** is `setup-match.ts`, over `match-day.ts` (one day's changes), `match-carry.ts`
  (what still fits), `match-dots.ts` (why not) and `match-cells.ts`. One week repeated on others is `week-apply.ts`,
  over `apply-plan.ts` and `copy-week.ts`. A line said to be fine is `week-accepts.ts`; a build forgets it.
- **Electives** (`door/elective*.ts`, `door/linked-choices.ts`): the rules of seats are the core's, asked in
  `elective-core.ts`. Seats are placed by the core in the background worker (`core/place.ts`, put in the place of
  `lwc/electiveSeats/place.js`). Every save of a run goes
  through `saveRun` (`door/seat-checks.ts`), which checks its revision and moves it on. A made-up camp's seats
  wait for its week to be built: until its schedule is there, a run isn't shown and keeps nothing from being
  deleted.
  Finalize keeps a version of the schedule (`elective-finish.ts`), which a final run is shown from and its
  downloads are made of. It counts what other programs do at the same place then
  (`other-programs.ts`). Publish and Unpublish take a week's runs with the published schedule (`published-runs.ts`), and Clear
  removes only what the picture it was asked from showed (`elective-clear.ts`). A day a special day replaces is read from
  the special day's own schedule, as Salesforce does (ELECT-4.8; `withSpecialDays` in `elective-run.ts`): its own time
  blocks (named as its own, `special-b1`, so none can read as a regular block of the same id, ELECT-6.4) are the set's times, the regular cells under it are not, and one with no schedule yet holds no time. On such a
  day only its own schedule counts at a place: no other program's regular day is, as Salesforce does (ELECT-5.13).
- **Special days** also need `core/request.ts` and `../../screens/records/generate.ts` to send them to the core;
  `setup-saves.ts` (their rows), `start-week.ts` (a week no one
  has built), `setup-deletes.ts` and `setup-in-use.ts` (what they use, and what goes with them), and
  `setup-merge.ts` (what happens at a merged location).
- **Refuse what you can't keep:** `refuseTheRest` names what you do keep, so anything else a screen sends is
  refused, never dropped.
- **Give your part** of the three answers made of several families' facts (`seasonSetup`, `weekInputs`,
  `roots`) under `parts`. Two families giving the same fact stops the call.
- **The rows** a small camp becomes are stated in `../test/app-rows.test.ts`: add yours there.
- **Camp words** (`door/camp-words.ts`, `door/settings.ts`): saved in the camp's setup, as any change to it, with
  the core (`campWordsSave`) saying what each word becomes and refusing in Salesforce's sentences. Every screen
  and every sentence reads them at once, and they stay across a reload.
- **Imports** (`door/import*.ts`): a list a setup screen read is saved whole or not at all, with what Undo needs
  and the answers given, in one `changeSetup`. A save and its Undo each work on a `Draft` of setup
  (`setup-draft.ts`) and hand over what differs. **A new kind of row** is an entry in `import-kinds.ts` (its fields
  and links, whether a list may change it, how Undo takes it away) and a place in `LIST_ORDER`; a kind this page
  has no rows for yet (`NOT_KEPT_YET`: special days and events) refuses the list, naming each. Where the
  weeks go when a program's days change is decided here, saved versions counted (`import-weeks.ts`); a `Draft`
  then sends a week with the days, so the store moves none. Undo sends a row as `putBack` (`bringBack` for one it took out), so where a
  set time ended comes back with it, and a rain plan made outdoors since. Each season has a last import of its
  own; a season's copy is its first (`season-copy.ts`), and its Undo takes away all that wasn't changed.
- **A whole setup and last year's weeks** (`door/import-setup.ts`): worked out before its turn, since what a guess
  was is the core's to say, and saved only if the camp is still exactly what the review read. Each list of the
  plan is an entry in `SAVED`; `NOT_KEPT_LISTS` are the ones this page has no rows for yet. Last year's weeks are
  saved versions with the origin `Imported` (`import-versions.ts`). What an import leaves of each item is kept
  with it (`left`), so a later import can tell what a person changed since (`import-standing.ts`). **Limit:** a
  value changed by hand and set back by hand counts as unchanged; Salesforce goes by when it was last saved.
  Questions left for later keep the files as read, for the last import only (`import-files.ts`).
  **Not yet, so last year's import isn't offered to visitors:** a build isn't compared with the imported week, so
  one emptier than last year's doesn't say so (`weekInputs` in `door/imports.ts` hands over none); and Roots
  doesn't offer to set up the special days, events and trips that last year's weeks name.
- **Files**: an Excel file is read in a worker of its own (`page/file-worker.ts`, today's `workbookFile` in it),
  one at a time, so nothing in one can hold the page up. One that takes over 30 seconds is given up and the person
  told (`page/read-workbook.ts`): the slowest honest file, a million cells in 8 MB, took 2.4 seconds, and 8 on a
  slowed computer. SheetJS never gets the file itself. Each part of an .xlsx is unpacked by the browser, no further
  than the zip says of it, its checksum compared, and SheetJS gets a plain zip of what came out
  (`page/file-bytes.ts`). It gets only the workbook out of an old .xls (`page/old-excel.ts`). Parts that share
  bytes are a broken file. A tab dies with a worker that runs out of memory, so files are limited to 100 MB
  unpacked and 5,000 parts, and SheetJS to what it may make (`page/held-sheetjs.ts`): it gets each part as it asks
  for it, and every time that is counted, against 5,000,000 tags (a million plain cells have 2,100,000), with the
  cells a link is on and the letters of number formats counted in: a million cells in a long date or money format
  are too many, 300,000 are not. What it read may be 2,000,000 cells, 200,000
  merged ones and 100,000,000 letters over all sheets, for the page to take over. A file that isn't Excel's or a
  .csv is refused, saying to save it as Excel; so is an .xlsb, which today's app opens when it is named .xlsx.
  **Limit:** a file made to use up memory in a way not counted here still takes down its own tab, that of the
  person who chose it, with nothing saved. `build.ts` puts this into `c/importEngine`. Unpacking
  takes Chrome or Edge 103, Firefox 113 or Safari 16.4 (MDN); an older browser says so, and still reads a .csv.
  **Not tried:** an .xls that Excel itself saved; those tested are SheetJS's and our own.
- **What Shoresh learned** (`door/learned*.ts`): the answers are rows of the kind `learned`, their history rows of
  `learnedEvents` (`learned-book.ts`, which makes both: `answerRow`, `keptAnswer`). An import that learns an
  answer keeps a `learned` row, never edits one (a different answer replaces the record, repo ADR 0021); one it
  only guessed has `guess` set to `"<record id>|<field>"` and its answer is the value it kept (`SetupGuessValues`).
  Forgotten answers stay in the rows with `inBin`, so Undo brings them back as they were. What may be changed to,
  a forgotten pattern's marker, a guess's values and the names in its question are the core's
  (`learned-core.ts` asks it), and a guess whose field is no longer what was guessed is forgotten the next time
  anything reads guesses (`learned-guesses.ts`), where Salesforce does it in the record's own trigger.

A season with more than one program opens in setup, but not its weeks: the store can't read the places another
program fills yet, and would double-book them.

## What the browser keeps

- **What:** the camp once anything in it is changed, and the rows added, changed or deleted here. The rows the camp's
  file starts with aren't kept again. A print of that file is: when the site has another file later, what was kept
  over the old one isn't used, and the page says so once.
- **How long: as long as its tab, and a day at most** (Greg, 2026-12-25; `door/tab.ts`, walked in
  `test/tab-walk.test.ts` and `tab-minute-walk.test.ts`). It goes on through a reload, Back and Forward, other tabs, another window and the first
  page. A day after a camp was chosen it is erased at the next save, opening or look, and the first page says so once.
  A copied tab has the first one's day. A clock set back counts as no time gone by.
- **Closed or asleep, in Chrome and Edge:** a tab notes the time every 10 seconds and as its page is left. One that
  comes back over a minute after its last note gives up its key before anything is read, and goes to the first page,
  unless the browser says it had only put the tab to sleep (`document.wasDiscarded`). Back within the minute, a closed
  tab, a restored session or a crash goes on. A tab that spent over a minute on another site starts over, unless the
  browser still has the page as it was left; so does one whose reload had no connection for that long.
- **In Safari and Firefox a closed tab that is opened again within the day can bring its camp back.** They never say
  that a tab was only asleep ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Document/wasDiscarded)), and shut
  down background tabs, on phones often. The work is kept there until the day after the camp was chosen (Greg, 2026-12-25).
  The page goes by whether the browser can say so, never by its name.
- **How it is kept:** in the browser's IndexedDB, sealed (AES-GCM) with a key the browser makes for each camp in each
  tab, and holds only in that tab's `sessionStorage`. A new tab or another visitor can't read it. A copied tab gets a key and a
  copy of its own. So does any page that can't prove it is still the first tab, as after sleep, a crash or another
  site: a copy of a sleeping tab looks the same. The earlier record is then left to go with its day.
- **As a log:** each save adds one record, all or nothing. Every record is sealed to its place, so one missing,
  repeated or moved is found as damage, and then none of it is used. A long log is folded into one record after a
  second with no save.
- **What repeats inside it isn't packed:** packing takes 16.0 million characters to 3.8, but opens them in 23 ms, not
  13, and holds the page 115 ms at each fold (2026-12-25, on a Mac). It would save only disk.
- **What stays on the disk:** the sealed records, with a random id and when they were last written. In Chrome and Edge
  any open page of the app deletes those of a tab closed while in front within three minutes or so. All others stay up
  to a day after their last save: a tab closed from another one, or with the whole browser, can't be told from one put
  to sleep, one that slept or crashed may come back, and Safari and Firefox say neither. All stay longer, sealed, if
  the app isn't opened there again.
- **A copied tab ends only what is its own:** a camp it came with and hasn't opened stays the first tab's. When a
  camp's day is up, every other in that tab whose day is up goes with it; one within its day stays.
- **The key can outlast the tab:** the browser saves `sessionStorage` on the disk to bring tabs back, and may leave it
  there for a while. The app won't use it after the minute (in Safari and Firefox, the day), but someone who takes the whole
  browser profile could. Deleted records and keys can still be in that profile until the browser clears them from its files, which can be later.
- **A browser that keeps nothing** (no IndexedDB, or it refuses): the camp works in memory, and the page says once that
  a reload loses the changes. One that has no more room refuses the save in a sentence.

## Before this goes online for people to use

- **Trusted Types:** the page doesn't ask the browser for them yet (`require-trusted-types-for 'script'`).
  Salesforce's engine and `page/menu-row.ts` write HTML from fixed text, which would need a policy of its own.
- **A website of its own:** every page on one address can read what the others keep in the browser. This
  one keeps a made-up camp in the tab, so it may share an address now; one with a real camp may not.
