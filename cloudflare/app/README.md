# Today's screens on a plain web page

The app's own Lightning web components, unchanged, outside Salesforce: this draws `c/app` on a plain
page over the made-up camp in the tab. Nothing here goes online.

- `npm run app` (from `cloudflare/`) builds it and gives it out on this computer. It needs `npm ci` in
  the repo's own folder too, and the browser's core: `core/build-wasm.sh --features live --target-dir target/live`.
- `npm run app:test` builds it and walks it in Chrome by mouse and keyboard; any console error
  fails. It needs the plain core too (`core/build-wasm.sh`): the walk of a camp's own site starts the Worker.
  `PICTURES=<folder>` keeps pictures. GitHub runs it for every change to a screen.

`built/` is laid out under `/try`: `/try/` chooses a camp, `/try/small/` and `/try/medium/` open one, and `/try/blank/` starts one from blank. Each camp's file, week and changes are its
own. `trial/wrangler.app.jsonc` is what gives it out online (`skills/put-trial-online`).

What Salesforce would supply, and who does here:

- **Apex calls:** `door/`, one file per family of calls, at its top. `door/table.ts` says which file is whose. To
  answer a call, add it to its file. What those files use is in `door/`'s folders, one per feature, and
  `door/shared/`; the elective seats' own files are still at the top. One not answered yet says "That isn't here yet.", and its name is in
  the console.
- **A person's own AI:** `ai/`, used by tests alone so far: the AI connector's addresses (`connect/`) answered over
  a camp through the same `door/`. To answer another, give it a file and a line in `ai/place.ts`, and a case
  and a refusal in `../test/ai-cases.ts`.
- **The camp:** `door/shared/camp.ts` keeps it in the tab, in the store every camp uses
  (`../../screens/records/camp-in-browser.ts`), which has every rule and refusal. A visitor's camps are the size of
  real ones, about 150 and 300 campers a week for 8 weeks: a short table each (`camps/small.ts`,
  `camps/medium.ts`), with campers per bunk and the number of weeks at the top of `camps/made-up.ts`. The tests'
  camps are the preview's own, small enough to say every cell of; `camps.ts` makes their files with when their set
  times meet. The build writes both: `built/` for a visitor, and `built-for-walks/`, the same app at the same
  addresses with the tests' camps (one of them has two programs, and is never offered or put online), which every
  walk opens unless it asks for `BUILT`. `npm run app:online` writes only a visitor's, at the root of its own address
  (`trial/built-app`); every build's files are in the folder `v/<build>/`, named for what they are. An online update's upload also holds the build live now, kept from the last upload and checked by its name (`keep-last.ts`; `skills/put-trial-online`). A week no one has built is laid down from setup each
  time it is opened (`door/shared/start-week.ts`), and what has no room is said.
- **Where the tab keeps it** (the preview; a camp's own site, below, keeps none of it in the tab): `door/shared/kept.ts` and, in the browser's IndexedDB, `door/shared/shelf.ts`: "What the browser keeps",
  below.
- **Seasons:** `door/setup/seasons.ts` (the camp, and a new season), `door/setup/season-copy.ts` and `door/import/season-contents.ts`
  (what deleting one takes with it). An archived season takes no
  change, whoever asks: `camp.ts` refuses it.
- **Setup:** `door/setup.ts` and `door/setup/`. A screen's row becomes the store's in `door/shared/fields.ts`, both ways.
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
- **Dragging by finger:** `page/touch-drag.ts` makes a mouse's drag events, so no screen knows. It serves
  touch-screen laptops: `test/finger-walk.test.ts` (walks are desktop only; 768 is the narrowest).
- **The oldest browsers it needs:** Chrome or Edge 117, Firefox 125, or Safari 17.4 (`Map.groupBy` and `popover`, the
  newest things we found it uses; MDN's tables, read 2026-12-25; not tried in ones that old).
- **A narrow page:** the menu is closed to one row (`page/menu-row.ts`), so the screen comes first.
- **Before the app is up:** `page/index.html` is ordinary text, with its look in attributes alone, so it can be
  read whichever file never came, in high contrast too.
- **Headers:** the preview's own (`build/trial.ts`). `no-transform` is on the pages alone, so Cloudflare squeezes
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

**On a camp's own site** the app is one camp, at `/`, the Worker's front page (`campSite` in `build.ts`, packed
by `../build/carried.ts`), given out only after sign-in, like every file of the Worker's. `page/camp.html` and
`page/camp-start.ts` open it, `page/open-app.ts` is what they share with the preview's `page/start.ts`, and its
files are in `v/<build>/` beside it (the build swaps their address, which is
written from a preview camp's page, one folder in). No choice of camps, no made-up camp and no day limit. Its records are kept by the camp's
own object, not in the tab: `door/web-shelf.ts` reads the camp as the page opens, but for the runs' seats and choices, which it brings when
something looks at them (repo ADR 0036), and saves only the seasons,
weeks and rows that changed, made from the camp's revision, so a save over another page's is refused whole. The page
then reads the camp again and does the action again where that is safe (`door/shared/again.ts`), so the app's own
"changed since" checks decide; any other says it wasn't saved and works the next time, with no reload. Coming back
to the page asks too whether someone else saved. Since an old screen can then act on a newer camp, a delete
is held to the question it showed (`door/setup/setup-deletes.ts`) and a saved version's rename to the name it listed.
A camp put back to an earlier time is another matter: a page opened before does nothing more until it is reloaded. A save that gets no answer is sent once more, the same, which the server does once; still none,
and the camp is read again before anything else is done. A sign-in that ended keeps the save on the page, asks for a
sign-in in another tab, and then finishes it (`page/sign-in-again.ts`). About there
doesn't say the camp is made up (`words/made-up.ts`). A camp saved before whose record is missing is said to be unreadable, never shown as new.
`test/signed-in-walk.test.ts`, `test/camp-comes-back-walk.test.ts` and `test/sign-in-ends-walk.test.ts` walk it on the
Worker on this computer.
An admin has one thing more there, the People card first in Settings (`page/people.ts`), which the page puts on
the app's own Settings screen. Above it, for everyone, are the email signed in with and Sign Out
(`page/signed-in.ts`, Cloudflare Access's own `/cdn-cgi/access/logout`); the page for someone not let in has the
same link (`../page/refusal.html`). `test/own-site-walk.test.ts` walks both; only online does the address answer.

**Checking types:** from `cloudflare/`, run `npm run types`. `tsc -p .` skips part of the tests.

## Answering a family's calls

A family's answers go in its own files in `door/`. A shared one (`shared/camp.ts`, `shared/kept.ts`, `shared/here.ts`) changes only for
what no family can do alone: something that must be kept in the same step as the camp, or that every family must
be held to. Versions and hand edits each had one. Say it in the PR, with who else reads it.

- **Say which season.** A camp may have several: `camp.setup(of)` and `camp.changeSetup(plan, { of })` take a season's
  id or any row's of it, and refuse one that is gone. With none, it is the season the screens open on. The camp's
  words are `camp.campWords()`. `camp.keep` refuses any row of an
  archived season's schedules, its built weeks too.
- **Change setup** with `camp.changeSetup`: it is given setup as it is when its turn comes and answers with the
  rows to change, so nothing is saved over a change it didn't see.
- **Keep rows of your family's own** with `camp.keep`, all or none, and read them back with `camp.kept`. Each kind
  is a line in `door/shared/kept-kinds.ts` with its shape, and a row that isn't of it is refused as it is kept, so say in
  today's words first what a person can get wrong (a note too long).
- **Changing the shape of anything kept** takes a step in `door/kept-steps.ts` (`test/safe-updates.test.ts` fails
  without one; that file says how).
- **What starts out in a camp** is in its file, `{camp, rows}`: the medium camp's campers and their choices are
  rows there (`camps/made-up.ts`), beneath whatever the tab has kept since.
- **What goes with what:** a row that is nothing without another (a camper's choices without the camper) says so in
  `GOES_WITH` (`door/shared/kept-kinds.ts`), and goes when that is deleted from setup, with what goes with it in turn.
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
- **A schedule holds only its own facts** (`door/shared/schedules.ts`), and is refused with any other. What else a family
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
  `elective-core.ts`. Seats are placed by the core in the background worker (`core/place.ts`), and which time each choice is for, how it was ranked and what became of a linked choice come from it with
  every run, in one answer (`core/linked-given.ts`, over the door; read by `core/chosen.ts` in the place of `chosen.js`,
  and by `core/given.ts`). The board and its sentences are `../../screens/seats/`, given what they need by `seats/board.ts`;
  which run is open is `open-run.ts` there, under today's names by `seats/which-run.ts`;
  Assign Seats, Finalize, a new version and a seat by hand with its Undo are `asking.ts` (what is asked, what is saved),
  `by-hand.ts` (what Undo knows of a seat) and `saves.ts` there, joined to today's page by `seats/saves.ts`;
  the screen's name and pickers are `heading.ts` there, drawn by `seats/heading.ts` where the build cuts today's out (`CUT`);
  the board is `shown.ts` there, drawn by `seats/board-drawn.ts` the same way, and `seats/board-view.ts` joins it to today's page;
  the bar's views, Build (who is and isn't placed, Why), Edit and main button are `bar.ts` there, drawn by `seats/bar-drawn.ts` in two
  cut places with the menus every screen has (`c/railPop`, `c/railSub`), and `seats/bar-view.ts` (given with the board by `board-view.ts`) joins them to
  today's page, which still answers each press;
  end-of-season Clear is `clear.ts` there, drawn by `seats/clear-drawn.ts` the same way and joined by `seats/clear.ts`;
  the elective files are `files.ts`, `rosters.ts`, `camper-schedules.ts`, `full-report.ts` and `campers-file.ts` there, sent by
  `filing.ts` and joined by `seats/filing.ts`, and the rosters on paper are drawn by `seats/paper-drawn.ts` (looks in `seats/paper.css`);
  how many may sit in an elective comes with the run (`limit`, the core's). Every save of a run goes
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
- **Camp words** (`door/shared/camp-words.ts`, `door/settings.ts`): saved in the camp's setup, as any change to it, with
  the core (`campWordsSave`) saying what each word becomes and refusing in Salesforce's sentences. Every screen
  and every sentence reads them at once, and they stay across a reload.
- **Imports** (`door/imports.ts`, `door/import/`): a list a setup screen read is saved whole or not at all, with what Undo needs
  and the answers given, in one `changeSetup`. A save and its Undo each work on a `Draft` of setup
  (`setup-draft.ts`) and hand over what differs. **A new kind of row** is an entry in `import-kinds.ts` (its fields
  and links, whether a list may change it, how Undo takes it away) and a place in `LIST_ORDER`. A list's
  special days start from the regular day, as one added by hand (`special-start.ts`). Where the
  weeks go when a program's days change is decided here, saved versions counted (`import-weeks.ts`); a `Draft`
  then sends a week with the days, so the store moves none. Undo sends a row as `putBack` (`bringBack` for one it took out), so where a
  set time ended comes back with it, and a rain plan made outdoors since. Each season has a last import of its
  own; a season's copy is its first (`season-copy.ts`), and its Undo takes away all that wasn't changed. Undo keeps
  a special day a person saved the schedule of, and names what it uses ("Swim (Week 1 Friday uses it)").
- **A whole setup and last year's weeks** (`door/import/import-setup.ts`): worked out before its turn, since what a guess
  was is the core's to say, and saved only if the camp is still exactly what the review read. Each list of the
  plan is an entry in `SAVED`; a week's day with its own time blocks is a special day (`import-special-days.ts`),
  and Roots offers to set up what a week names and the season hasn't (`import-noted.ts`). Last year's weeks are
  saved versions with the origin `Imported` (`import-versions.ts`). What an import leaves of each item is kept
  with it (`left`), so a later import can tell what a person changed since (`import-standing.ts`). **Limit:** a
  value changed by hand and set back by hand counts as unchanged; Salesforce goes by when it was last saved.
  A build is held to the week imported last for its program and week (GEN-8.19; `weekInputs` in `imports.ts`), and
  says when it is emptier, or can't be compared.
  Questions left for later keep the files as read, for the last import only (`import-files.ts`).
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
- **Campers' choices** (`door/choices/`): the screen reads the sheet and asks; the door checks what it sends and
  keeps the campers, the seats they are for and their choices in one `changeSetup`, all or none. `choices-sheet.ts`
  is what the screen may send, `choices-place.ts` the set, week and schedule it is for, `choices-match.ts` which
  camper each row is (never guessed: two of one name are asked about), `choices-names.ts` the activities named, and
  `choices-merge.ts` what stays when a person changed a camper's choices by hand. A refusal says the sheet's row,
  never a camper's name. As in today's app, there is no Undo. **Difference:** when two of the season's activities
  read the same ("Arts & Crafts", "arts and crafts"), today's app refuses a choice of the first as no longer in the
  season; here it is taken.
- **What Shoresh learned** (`door/learned.ts`, `door/learned/`): the answers are rows of the kind `learned`, their history rows of
  `learnedEvents` (`learned-book.ts`, which makes both: `answerRow`, `keptAnswer`). An import that learns an
  answer keeps a `learned` row, never edits one (a different answer replaces the record, repo ADR 0021); one it
  only guessed has `guess` set to `"<record id>|<field>"` and its answer is the value it kept (`SetupGuessValues`).
  Forgotten answers stay in the rows with `inBin`, so Undo brings them back as they were. What may be changed to,
  a forgotten pattern's marker, a guess's values and the names in its question are the core's
  (`learned-core.ts` asks it), and a guess whose field is no longer what was guessed is forgotten the next time
  anything reads guesses (`learned-guesses.ts`), where Salesforce does it in the record's own trigger.

A season with more than one program opens each program's weeks with only its own bunks and time blocks. What the
others do at the same time and place is the core's answer (`screens/records/other-programs.ts`), asked each time a
week opens: Generate keeps out of it, and a change by hand or Apply to other weeks is kept and shown, as in Salesforce.

## What the browser keeps

- **What:** the camp once anything in it is changed, and the rows added, changed or deleted here. The rows the camp's
  file starts with aren't kept again. A print of that file is: when the site has another file later, what was kept
  over the old one isn't used, and the page says so once.
- **How long: a day from when it was chosen, in every browser** (Greg, 2026-12-25; `door/shared/tab.ts`, walked in
  `test/tab-walk.test.ts`), whether its tab is open, asleep or closed, and however much it is used. Then it is erased,
  and the first page says so once. A copied tab has the first one's day. A clock set back counts as no time gone by.
- **Until then** it goes on through a reload, Back and Forward, sleep, a crash and other sites. Closing the tab doesn't
  erase it, but only the browser's own "reopen closed tab", or bringing its tabs back, shows it again: a new tab, or the
  address typed again, starts at the first page with no camp.
- **How it is kept:** in the browser's IndexedDB, sealed (AES-GCM) with a key the browser makes for each camp in each
  tab, and holds only in that tab's `sessionStorage`. A new tab or another visitor can't read it.
- **A copied tab:** one page at a time holds a camp (Web Locks), from before it is read. A tab that finds its camp held
  by another takes a copy under a key of its own, so two open tabs never write to the same one. If a sleeping tab is
  copied, it wakes with what the copy changed by then, whether the copy is still open or closed.
- **As a log:** each save adds one record, all or nothing. Every record is sealed to its place, so one missing,
  repeated or moved is found as damage, and then none of it is used. A long log is folded into one record after a
  second with no save.
- **What repeats inside it isn't packed:** packing takes 16.0 million characters to 3.8, but opens them in 23 ms, not
  13, and holds the page 115 ms at each fold (2026-12-25, on a Mac). It would save only disk.
- **What stays on the disk, and how long:** the sealed records, with a random id and when the camp was chosen, up to a
  day from then. Any open page of the app deletes, each minute, every camp whose day is up. They stay longer, sealed,
  only if the app isn't opened again in that browser.
- **The key can outlast the tab:** the browser saves `sessionStorage` on the disk to bring tabs back, and may leave it
  there for a while. The app won't use it after the day, but someone who takes the whole
  browser profile could. Deleted records and keys can still be in that profile until the browser clears them from its files, which can be later.
- **Limits we accept:** a clock that was ahead when the camp was chosen, and is put right later, gives it more than a
  day. A save under way at the moment the day ends can put the sealed records back until the next minute's look. When
  the day ends with no connection, the key stays in the tab until a page of ours opens there.
- **A browser that keeps nothing** (no IndexedDB, or it refuses): the camp works in memory, and the page says once that
  a reload loses the changes. One that has no more room refuses the save in a sentence.

## Before this goes online for people to use

- **Trusted Types:** the page doesn't ask the browser for them yet (`require-trusted-types-for 'script'`).
  Salesforce's engine and `page/menu-row.ts` write HTML from fixed text, which would need a policy of its own.
- **A website of its own:** every page on one address can read what the others keep in the browser. This
  one keeps a made-up camp in the tab, so it may share an address now; one with a real camp may not.

## The preview's limit

A season holds at most 10 weeks here (`PREVIEW_WEEKS` in `door/shared/camp.ts`, checked in `saveSetup` before anything is kept), however weeks are added: one by one, saved together, filled in from the season's dates, in an import (`test/app-preview-limit.test.ts`), or by copying a season. Putting weeks back after a program's days change only moves weeks that are there (`door/setup/setup-weeks.ts`), never adds one. The refusal is "The preview holds up to 10 weeks." and nothing is made. It is the preview's setting; a camp of its own (below), the camp's records, the Worker and Salesforce have no limit.

## A camp of its own

Whoever opens a camp says how it is kept (`Keeping`, `door/shared/kept.ts`). A camp's own site opens one of its own (`page/camp-start.ts`), and so does an AI's way in (`ai/in-memory.ts`), which opens it anew for each request. Such a camp starts with no season and asks for no camp file, has no week limit, and when any of its records can't be read it refuses every call ("This camp's records can't be read, so nothing was changed.") and writes and clears nothing. The preview does as before: its file, 10 weeks, and it starts again. The tab's own shelf (`door/shared/shelf.ts`) is the preview's: it replaces what it can't decrypt, so a camp of its own needs a shelf that leaves that where it is and says `isLost`. A shelf that keeps nothing (`isForgetful`) is refused as the camp is opened. Records that hold campers, elective runs or schedules but no camp count as unreadable; a shelf that loses a camp record with no such rows beside it can't be told from a new camp here, so it has to say `isLost` itself.

## Buttons that still lead nowhere

`npm run app:open-calls` lists every call a real screen makes that the door doesn't answer; those
refuse "That isn't here yet." Run it for the list now (a count written here goes stale). Other sentences
that end a button: "Set it up" on a Generated Schedule cell ("This copy can't set that up in Generated
Schedule yet", `door/special/special-placing.ts`; Restore can bring such cells in), and fields the store has no place
for ("can't keep all of that yet", `door/shared/errors.ts`). A season with more than one program does open a Week (above;
walked in `app/test/two-programs-walk.test.ts`), but only the tests have such a camp: none is offered to a visitor.

## The engine's download and a save's minute

The engine's file and its worker's script start coming as the page opens (`core.warm()` in `app/page/open-app.ts`),
so the first build or save usually finds them on the way. A question still waits for whatever is left of
the download, inside its own time (a save's one minute): a very slow line can still run it out. Then the
question fails as it does today, and the file is fetched again at the next one.
