# Screens: the shape they move to

From the first architecture check (2026-12-24, `skills/architecture-check`, read at c26bfc53).
The coordinator's technical decision under Greg's direction to rebuild where it is really better.
What a camp sees and can do stays the same.

**The trouble.** The rules beneath the screens are in good shape. What sits between the rules and
the page has no owner: the open week, the open season and an import under way are spread over the
screens themselves. "May I do this now?" is a hand-kept list of flags in many places, and the lists
differ. Salesforce's record names and errors reach into the rules, and "someone changed this" is
recognised by its English sentence. Moving the screens file by file would carry all of that along.

**The shape.** A few deep modules in strict TypeScript, with no framework and no platform. Each
place a camp can keep its records brings its own adapter; each drawing layer only asks and draws.

| Module         | Doorway                                                                                                             | What it hides                                                                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Camp records   | `read(what)`, `save(change)`: an answer or a `Failure` (`core-shape.md`)                                            | Where records live, field names, error shapes                                                                                                        |
| Open season    | `openSeason(id)`: `state`, `change(edit)`, `onChange`                                                               | Row order, what was seen, refreshing, late answers                                                                                                   |
| Open week      | `openWeek(program, week, mode)`: `state`, `do(action)`, `onChange`                                                  | Generate, edits, locks, undo, the save queue, conflicts, checks, versions, publishing. Manual and Generated are two modes of one thing (register 72) |
| Import         | `startImport(kind, files)`: `review`, `answer(...)`, `save()`                                                       | Reading files, questions, the plan (register 83)                                                                                                     |
| Elective seats | `openRun(...)`: `state`, `onChange`, `read`, `pick`, `goTo`; `took`, `readRuns`, `closed` until the saves are in it | Runs, seats, long saves, late answers                                                                                                                |
| Camp words     | `say(thing, words)`                                                                                                 | Camp terms, days, lists, failure sentences (register 84)                                                                                             |

The Rust core sits beneath them and stays the one home of the engine's rules. Focus, dragging,
animation and the Roots pictures stay in each drawing layer. Kept as they are, but typed: the build
input, the hand-edit, lock and slot rules, history, the last-year import's flow, and seating.

**Rejected:** each screen's logic as its own TypeScript file, one for one. Quicker to start, but it
keeps two week screens, the flag lists and the page-sized doorways, and both drawing layers would
have to learn them.

**How sameness is proven.** Recorded actions and server answers are replayed through old and new,
comparing the requests sent, the state and the sentences. One set of cases runs against every
records adapter: saved, refused, changed since, no answer.

**To reopen when open season is built:** ADR 0011, choice 4 (the whole season is read again before
the next row goes). Its promise stays: rows in order, never older data. The whole read is what makes
one edit cost up to 8 calls.

## Slices

1. **On Cloudflare, one made-up camp and one week:** open it, Generate in the browser (in a
   background worker, so the page stays responsive), save it all or none, reload, and see the same week. A second
   tab's older save is refused. Needs camp records and sign-in.
2. **Hand edits:** move, lock and undo. The save queue is the hardest part, so it comes early.
   What happens beneath the drawing is built (`screens/README.md`, "`week/`"); the page doesn't draw it yet.
3. Then open season, versions and publishing, imports, elective seats, one at a time.

## Elective Seats, slice by slice

Planned 2026-12-27, from today's screen (`lwc/electiveSeats`: `electiveSeats.js` 2,087 lines,
`seats.js` 1,145, cut in slice 2 into `reading.js`, `choiceTimes.js`, `asking.js` and `board.js`). A new file, `screens/seats/open-run.ts`, opens a run. Built in slice 6: `openRun(...)` gives `state`,
`onChange` and `visit`; `read`, `pick` and `goTo` for where the person is; and `took`, `readRuns` and `closed`, by which today's page
tells it what a save or Clear did. Slice 9 put the saves beside it, in `saves.ts`, which uses those and `visit`. It hides
which run is open for a week, set and schedule, and an answer that comes after the person has gone elsewhere. The saves
hide the revision, what the core is asked, "changed since", undo and redo. No save takes several parts here. A drawing layer will see rows, sentences
and what may be done now.

**Where the two files really split, by what the code does**

| Today                                                                                                        | What it does                                                | Goes to                            |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | ---------------------------------- |
| `electiveSeats.js`: `loadSituation` to `afterPick`                                                           | Which week, set, schedule and run is open                   | `open-run.ts`                      |
| `followSave`, `follow`, `assign`, `finalize`, `newVersion`, `isHere`                                         | Saves, late answers                                         | `saves.ts`                         |
| `change`, `save`, `takeBack`, `goneSince`                                                                    | A seat by hand, undo                                        | `saves.ts`, over `week/history.ts` |
| Its getters (about half the file)                                                                            | What shows, what is allowed, in which words                 | `state`; the rest is drawing       |
| `download*`, `print*`; `*Clear*`                                                                             | Files and prints; the Clear panel                           | A file each                        |
| `focus*`, `fitBar`, `renderedCallback`                                                                       | Focus and fitting                                           | Stays in the drawing layer         |
| `reading.js`: `readRun`, bunk names, `slotOf`                                                                | A run's records matched up                                  | `reading.ts`                       |
| `choiceTimes.js`: `parseChoices`, `timeOfChoice`, `choicesOf`, `rankAt`; `linked.js`                         | Which time each choice is for; a linked choice per division | The core (slice 4)                 |
| `asking.js`: `engineInput`, `locksOf`, `heldOf`, `assignRequest`, `movedOf`, `planSeats`                     | What the core is asked, what is saved                       | `asking.ts`                        |
| `board.js`: `buildBoard`, `problemSections`, `splitWords`, `needsLook`, the time and rank words, `droppedOf` | The board, the counter and its sentences                    | `board.ts`                         |

**The fourteen slices, each merged alone**

1. **What became of a linked choice** (register 203, this one). The core that seats the campers says it
   (`linkedGiven`). Goes: `splitOf` and the screen's own plan of the sets.
2. **`seats.js` cut along the table's lines**, a pure move, so the online page can swap one part at a
   time (`GIVE_WAY` in `cloudflare/app/build.ts`, which fails if the old part is still in the page).
   **Done 2026-12-27.** Every function's text is as it was, but for `moveTargets`, which nothing read and is gone; each importer reads from the file that holds
   the thing, and no file only passes names on. `board.js` is what reads `given.js`, so `GIVE_WAY` now
   names `board`. The table was right in its lines; it left unnamed `slotOf`, the time words (`timeLabel`, `timeWords`), `rankWords`, `ordinal` and `droppedOf`,
   which went with the board and the reading, and `planSeats`, which asks and goes with `asking.js`. The
   connector's assigning now lists `asking`, `board`, `reading` and `dayNames` where it listed `seats`.
3. **Room in the engine** (done). The core was 1,783,300 bytes and is 1,456,264, same answers: one sort for
   every list (`core/engine/src/order.rs`). The limit followed it down, from 1,789,501 to 1,529,077, so some
   72,800 were left for the slices below; slice 4 took 48,580 of them. Goes: nothing of the screen.
4. **Which time a choice is for**, asked of the core. **Done 2026-12-27.** `assignSeats` and `linkedGiven`
   take the choices and linked choices as the camp keeps them (`saved`) and read them once
   (`core/engine/src/seats/saved.rs`), so what is seated and what is said are one reading. The answer that
   already comes with every run (slice 1's) also says each choice's time, how each camper ranked each
   activity at each of their times, and what a linked choice can't give: one answer a run, never a call per seat.
   Today's reading is behind one file, `electiveSeats/chosen.js`; the online page puts
   `cloudflare/app/core/chosen.ts` in its place, and the sentences are in `chosenWords.js`, which both read.
   Gone from the page: `choiceTimes.js` and `linked.js`, whole (the build fails if either comes back).
5. **The board and its sentences** in `reading.ts` and `board.ts`. **Done 2026-12-27.** `screens/seats/` holds
   `reading.ts` (a run matched up, the bunk names), `words.ts` (times and ranks), `board.ts` and `counter.ts` (its list).
   They are given what the core said, and still hold three small seat rules of today's (register 213): how many may sit in an elective comes with the run as its
   `limit`, the core's `seatLimit`, asked by the door. `cloudflare/app/seats/board.ts` puts together what they
   are given. Held to the board before it over made-up runs (`cloudflare/test/seat-boards.test.ts`,
   long on GitHub by `skills/engine-proof`) and to the rules (`seats-board-rules.test.ts`).
   Gone from the page: `reading.js`, `board.js` and `given.js`, whole.
6. **Which run is open. Done 2026-12-27.** `screens/seats/open-run.ts` holds which set, week, schedule and
   version is open, reads it, and drops every answer that comes too late; `start-at.ts` says where it starts.
   Its `state` is one of: being read, couldn't be read, open; and in that, its run: none, being read, couldn't
   be read, open. Today's part of it is behind one file, `electiveSeats/whichRun.js`; the online page puts
   `cloudflare/app/seats/which-run.ts` in its place, which gives today's page the state under the names it
   draws. The pickers' members there went with slice 7, and reading the runs after a save with slice 9. `showAnswer` and
   `loadTicket` went with slice 10, and `closeRun` and `weeks` with slice 11; `view` goes with the pop-out and the camper's panel (slice
   14), which read it last; the file goes then. Held to the screen
   before it, whole, over chosen and made-up visits (`cloudflare/test/seats-open-as-today.test.ts`, long on
   GitHub by `skills/engine-proof`) and to the rules (`seats-open-run-rules.test.ts`).
   Gone from the page: `whichRun.js` (`loadSituation` to `afterPick`), whole.
   **For slices 7 to 10:** a message now has two owners. A read that failed is `state`'s `problem`; a save that failed is
   the page's `error`, where today's page shows both and closes both. A save's problem says of itself whether it may replace what is said (`yields`,
   slice 9), so the typed page can hold the two as one when today's last message goes (slice 14).
7. **The heading and the pickers. Done 2026-12-27.** `screens/seats/heading.ts` says what stands over a run: the
   screen's name, and the week, set and schedule to choose from. `cloudflare/app/seats/heading.ts` draws it, in two
   empty places the build leaves in today's html (`CUT` in `cloudflare/app/build.ts`: what stands between two marks
   gives way, and the build stops when a mark is gone). A later slice cuts its own part the same way. It draws with the
   picker every screen has (`c/railPicker`), as the views' picker beside it is still today's, and with the bar's own
   styles, so those stay in the css until the bar is whole here. Register 207 is closed. Held to the screen before it
   by the same visits as slice 6, which now read the pickers as drawn and choose in them.
   Gone from the page: their html, `screenTitle` to `asksSchedule`, and `handleSet` to `afterPick`.
8. **The board, to look at. Done 2026-12-28.** `screens/seats/shown.ts` says what stands under the bar: each elective at
   each time, or each camper, or why there is neither. `cloudflare/app/seats/board-drawn.ts` draws it in the place the
   build cuts today's html out of (`CUT`), and `cloudflare/page/redraw.ts` draws any place again keeping the elements that
   stay, so the cursor and the scroll stay too. Today's part of it is behind one file, `electiveSeats/boardView.js`; the
   online page puts `cloudflare/app/seats/board-view.ts` in its place. A press still tells today's page (`openTime`,
   `toggleAsked`, `closeAsked`, `unlockStray`). `downloads.js`, `asked.js`, `time.js` and `electiveSeats.js` read
   `boardOf`'s own shape: today's `board.js` gives those names too now, so `cloudflare/app/seats/board.ts` reshapes
   nothing and only puts together what the board is told. It goes with the last of the four (slice 14).
   Held to what today's html draws, worked out from the html itself (`cloudflare/test/todays-html.ts`), over the visits of
   slice 6 and the runs of slice 5, in both views; to the rules (`seats-shown-rules.test.ts`); and in a browser
   (`app/test/seats-board-walk.test.ts`).
   Gone from the page: its html, `boardView.js` whole, and `sets`, `scheduleOptions` and `hasNoSets` to `noRunText`.
   The board's css doesn't leave with this slice: both screens are drawn with the one sheet, `electiveSeats.css`. It leaves
   when Salesforce's screen moves and today's files are deleted.
   A camper's panel, the padlock and the empty state are today's components still.
9. **Assign, Finalize, New version. Done 2026-12-28.** `screens/seats/asking.ts` says what the core is asked of a run,
   what its answer is saved as, and who was moved out of something closed. `saves.ts` there sends each save for the run
   that was open, and says how it ended: where the person has gone since, whether it can be told that it wasn't done,
   and whether Assign Again is offered. Today's part of it is behind one file, `electiveSeats/saves.js`; the online page
   puts `cloudflare/app/seats/saves.ts` in its place. Following a save that goes on in the background isn't there: it is
   Salesforce's way round its limits, and the camp here saves a run at once (its answers' `save` is always null).
   Held to the screen before it by the visits of slice 6, which now assign too, the engine's answer one more request
   answered in any order; to today's `asking.js` over the made-up runs of slice 5; and to the rules
   (`seats-asking-rules.test.ts`, `seats-saves-rules.test.ts`).
   Gone from the page: `followOpened`, `followSave`, `sayStopped` and `assign` to `refreshRuns` (`saves.js`, whole),
   `asking.js` and `place.js`, whole. `follow` went with Clear, the last to use it (slice 11).
10. **A seat by hand, locks, undo. Done 2026-12-28.** `screens/seats/by-hand.ts` says what Undo knows of a seat, and what
    in setup keeps it from going back. `saves.ts` there sends the change, and Undo or Redo of it, and says which change
    each would take. The list of changes is the week's own (`screens/week/history.ts`), which takes any step now.
    Today's part of it moved into `electiveSeats/saves.js`, so the online page's one `saves.ts` stands in for it too.
    Held to the screen before it by the visits, which now lock, move, undo and redo while setup changes under them
    (an elective closed or no longer offered, a camper withdrawn); to today's `takeBack.js` over the made-up runs, for
    every elective with and without each linked choice; and to the rules (`seats-by-hand-rules.test.ts`).
    Gone from the page: `change`, `save` and `historyStands` to `goneSince`, and `takeBack.js`, whole. The keys
    (`handleUndoKey` to `undoByKey`), `handleLock`, `handleMove` and `unlockStray` stay in `electiveSeats.js`: they are what is
    pressed, and go when the typed page draws the bar and the pop-out.
11. **Clear. Done 2026-12-28.** `screens/seats/clear.ts` says what a Clear of the season, or of one week, takes and
    leaves, and why it can't be pressed; and sends it once, with what was drawn. Left while it is sent, the seats screen
    says how it ended (ELECT-5.12). `cloudflare/app/seats/clear-drawn.ts` draws the panel's bar and body where the build cuts
    today's out (`CUT`). Today's part of it is behind one file, `electiveSeats/clearing.js`; the online page puts
    `cloudflare/app/seats/clear.ts` in its place. Following a Clear in the background isn't there, as with slice 9's saves.
    Held to the screen before it by the visits, in which the camp now really clears: one week or all of it, drawn since
    changed, its answer lost once it was done, and left while it is sent; to the rules (`seats-clear-rules.test.ts`); and in
    a browser (`app/test/electives-walk.test.ts`, `clear-season-walk.test.ts`).
    Gone from the page: its html, `clearing.js` and `clear.js`, whole.
12. **Files and rosters. Done 2026-12-28.** `screens/seats/files.ts` reads a final run for its files (`readFiles`: the heading, offering and
    bunk names, the order), `file-kinds.ts` names the four files and the Download menu, and `rosters.ts`, `camper-schedules.ts`,
    `full-report.ts` and `campers-file.ts` make each file's sheets; `filing.ts` offers nothing for a draft, reads the run once
    for its files, makes the one asked for, and says how it ended (ELECT-5.12). `cloudflare/app/seats/paper-drawn.ts` draws the
    rosters on paper where the build cuts today's out (`CUT`, mark `paper`), looks in `seats/paper.css`; the page prints once
    it is drawn, as today's does. Today's part of it is behind one file, `electiveSeats/filing.js`; the online page puts
    `cloudflare/app/seats/filing.ts` in its place. `downloads.js` and `rosterPrint` stay for Salesforce and the connector
    (API-1.88). Held to today's files over made-up final runs (`seats-files-as-today.test.ts`: cell for cell, file names
    and paper), to the rules (`seats-files-rules.test.ts`), and in a browser (`app/test/electives-walk.test.ts`, which prints).
    A fault found on the way: a file answered after another week was opened was said unnamed and moved the cursor; fixed on
    both screens (`downloadsMeanwhile.test.js`).
    Sheet names are told apart after Excel's refused characters are gone ("Arts/Crafts", "Arts Crafts"), a file being made is
    said for a screen reader, the camp's own word for a camper heads the Campers file where Import choices reads it back (else
    the plain one) and names the schedules sheet, and the Campers file's message says how many it left out for unreadable
    choices; each fixed on both screens, failing test first. `paper.css` is held to `rosterPrint.css` by `paper-css.test.ts`.
    Gone from the page: `downloads.js`, and `c-roster-print`.
13. **The bar and who is and isn't placed. Done 2026-12-28.** `screens/seats/bar.ts` says what stands on the bar after where it is:
    how to look at the run, Build with the lists of who isn't placed (and who Assign moved) and its Why, Edit, and the one
    main button with the run's state and its versions: in words, and with what may be pressed now, for a draft, final
    seats, an old version, a run with no time to seat at, an archived season and a save under way (ELECT-4.9, 5.5,
    5.16, WEEK-1.10). `cloudflare/app/seats/bar-drawn.ts` draws it in the two places the build cuts today's html out of
    (`CUT`: `bar`, between where it is and what it says, and `main`, the green button's part), with the menus every screen
    has (`c/railPop`, `c/railSub`: their keys, Escape and closing are theirs); `bar-view.ts` joins it to today's page, which
    still answers each press (`handleBuildMenu`, `handleFinalizeMenu`, `showView`, `openTime`, `handleUndo`, ...). The
    Download menu's look and opening are here, what its rows do is slice 12's: the bar reads `downloadRows` and says which
    row was chosen to `handleFinalizeMenu`. `board-view.ts` now gives the board and the bar together, the one file that
    stands for `boardView.js`. Held to the screen before it by the visits of slice 6, which now also pick the views, the
    rows of Build and of the main button's menu, the people in the lists, Undo and Redo, over drafts not yet seated, with
    no time to seat at, changed since, final, archived, and counting a save; to the rules (`seats-bar-rules.test.ts`); and
    in a browser (`app/test/bar-walk.test.ts`, `electives-walk.test.ts`).
    Gone from the page: the bar's html (views, Build, Edit and the main button), whole.
    `SeatTerm` gained "Activity", the word of "By Activity".
14. **The elective pop-out, a camper's panel, and the last joining files.** What today's page still draws online: the
    elective opened over the board with its moves and locks, and what a camper asked for. Goes: `time.js`, `asked.js`,
    `electiveSeats.js` and its html, and with them what only joins the typed files to it (`which-run.ts`,
    `board-view.ts`, `board.ts`, `saves.ts` and `clear.ts` in `cloudflare/app/seats/`): the last of the old screen online.
    The presses the bar still sends to today's page (slice 13) become the typed page's own then.

"Goes" means out of the online app. Salesforce's screen and the connector keep today's files, held to
the same cases, until they move; then the files are deleted.

**How sameness is proven.** Slices 1, 3 and 4: the shared cases (`rulebook/cases/seats`, `seatChoices`) and thousands of
random camps through today's JavaScript and the core, byte for byte. Slices 5 and 8: made-up runs through the old board and
the new, every field and sentence, and all it draws. The others: recorded runs through
old and new, comparing the requests, the state and every sentence; and the walk of the online app's
screens (`skills/walk-the-screens`), with pictures, for each slice that draws.

**What stays in the core**, and is asked, never written again: who gets which seat, seats left and
limits, the elective times, linked seats, what changed since, a change by hand, clashes with other
places, what Clear takes, and the camp's words (the door's `assignSeats`, `linkedGiven`, `seatLimit`,
`electiveTimes`, `seatCounts`, `linkedSeats`, `seatsSeen`, `seatDifference`, `seatChange`, `othersAt`,
`placeClashes`, `clearEarlier`, `linkedChoiceEdit`, `campWords`). `screens/seats` holds only the three of register 213,
until the core answers them.
