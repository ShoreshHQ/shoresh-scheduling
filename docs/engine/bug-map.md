# Bug map: the scheduling engine and the week and setup screens

Read 2026-12-30 from `origin/main` history and the tests in this checkout. No test was run.
Elective Seats and Clear are left out.

## For a camp director: the short version

- **The builder itself is well guarded.** Thousands of made-up camps are built and checked: no limit
  broken, locked and hand-changed cells kept, same inputs give the same week.
- **The screens are not.** Most fixed bugs were about what happens around a save: someone else's
  change, a slow or missing answer, switching weeks, Undo. Most of those are guarded only by the
  exact story that went wrong, so a slightly different story could slip through.
- **One gap matters most.** The two made-up-week tests for Undo and "Keep theirs / Use yours" contain
  no padlocks and no changed-by-hand cells, which is where the recent bugs were.

## How to read the test column

| Label        | Meaning                                                                       |
| ------------ | ----------------------------------------------------------------------------- |
| **RANDOM**   | Many made-up camps or weeks checked against the rule itself                   |
| **SAME-AS**  | The two copies of the builder agree on made-up camps. A bug both share passes |
| **EXAMPLES** | Only hand-written stories                                                     |

The random tests that exist in this scope (CI, the automatic checks, runs a smaller sample of some):

| Test                                                                                                                     | What it holds                                                                                |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `lwc/engine/__tests__/properties.test.js` (300 camps, 100 in CI; with locks and hand edits via `data/randomCamp.js:140`) | Hard rules, no silent blank, locked cells unchanged, same twice                              |
| `core/engine/src/week_invariants.rs` `random_weeks_keep_the_rules` (1,000 by default; `ci.yml:443` runs `cargo test`)    | The same for the Rust copy: director's cells stay, no limit broken, every Open cell says why |
| `lwc/engine/__tests__/checks.property.test.js` (2,000 weeks)                                                             | Warnings match an independently written checker                                              |
| `lwc/weekEditor/__tests__/tools.property.test.js` (3,000)                                                                | Clear/Copy meeting others' changes; Undo restores. **No locks or hand marks**                |
| `lwc/weekEditor/__tests__/conflicts.property.test.js` (3,000)                                                            | Use yours replaces only what was listed. **No locks or hand marks**                          |
| `lwc/engine/__tests__/desktopDifferential.test.js` (400, 100 in CI)                                                      | Not worse than the desktop app                                                               |
| `rulebook/differential/__tests__/{seeds-1,seeds-2,checks,patterns}.test.js`                                              | SAME-AS: JavaScript engine against Rust engine                                               |
| `cloudflare/test/by-hand-as-today.test.ts` (100 "afternoons")                                                            | SAME-AS: new web editor against the Salesforce editor                                        |

`lwc/` below means `force-app/main/default/lwc/`; `classes/` means `force-app/main/default/classes/`.
Camp symptoms are read from commit messages, not reproduced.

## 1. Fixed bugs, by kind

### A. Another person's change, lock or hand mark overwritten or taken out (CORE-6.26 to 6.32, LOCK-4.4, LOCK-4.13, LOCK-5.2)

| Commit      | What the camp saw                                                                                                                                                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ec7afa682` | A screen's save could silently cover a colleague's or the AI's change                                                                                                                       |
| `b9bf7460d` | Some ways of saving did not respect a padlock                                                                                                                                               |
| `9ef4010bd` | Undo dropped someone else's changed-by-hand mark after a change was reworked                                                                                                                |
| `3023df2a1` | Undo after "Use yours" did not give back someone else's lock                                                                                                                                |
| `19cbf84d0` | Web copy: Undo could invent a hand mark                                                                                                                                                     |
| `1ba7e958e` | Import Undo (web copy) removed things a person had marked off or set since                                                                                                                  |
| `8d3f8fd4c` | Web copy: two directors made the same change; the second screen said "Already done." yet kept an Undo, and its Undo (or an Undo after a Redo) took the first director's change and mark out |

Catching the kind: **RANDOM for cell contents only** (`tools.property` "keeps every promise over ... generated weeks";
`conflicts.property` "holds over ... generated weeks, edits, and other people's changes").
For locks and marks: **EXAMPLES** (`lwc/weekEditor/__tests__/handMarks.test.js` "Use Yours over a cell they
changed by hand...", `saveQueue.test.js`, `classes/GeneratedEditLocksTest.cls` `theServerKeepsWhatTheEditorsGateKeeps`,
`classes/UnseenOverwritesTest.cls` `core626...`), plus SAME-AS (`by-hand-as-today`).
The last row was missed at first because the web copy's test stand-in (`cloudflare/test/by-hand.ts`) answered
"written" where the real server wrote nothing; only a run against the real server
(`screens/records/test/by-hand-cases.ts`, run by `cloudflare/test/by-hand-records.test.ts`) showed the Redo case.

### B. A padlock or hand edit lost, or shown or counted wrongly (LOCK-1.1, LOCK-4.3, LOCK-4.5)

| Commit      | What the camp saw                                                                          |
| ----------- | ------------------------------------------------------------------------------------------ |
| `75bd832aa` | Tests added after hand edits stopped being locked (no fix in this commit)                  |
| `c9fe9defe` | A rainy day switched hand edits without naming them                                        |
| `a68834cd9` | Publishing asked about a cell cleared by hand; the Open count was off                      |
| `233076084` | A locked activity that was off this week left its place free, so a build put another there |

Catching the kind: builds keeping the cells is **RANDOM** (`properties.test.js`; `week_invariants.rs`).
Naming, counting and asking is **EXAMPLES** (`weekChecks.test.js` "only cells cleared by hand: listed to be explained...",
`generatedSchedule/__tests__/publish.test.js`, `engine/__tests__/electives.test.js` "an activity off this week in a locked
cell keeps its place when building"). Build-keeps-locks is also Apex `classes/GeneratedLocksTest.cls` (examples).

### C. Late or missing answers: a message or save lands on the wrong week, or is lost (CORE-6.25, 6.39, 6.40)

| Commit                   | What the camp saw                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| `8868c8778`              | A late answer or edit reached the wrong schedule, week, camp or season                        |
| `b13955c95`              | An edit could follow you to another week                                                      |
| `74749a374`              | Rebuild or Start Over went in under a save still under way; failures on a week left were lost |
| `704247674`              | An older read showed over a newer one                                                         |
| `1ba3092a1`              | After "Keep theirs / Use yours" the screen could read the week before the save                |
| `88a04f5d7`, `b3cf0a373` | A change that wasn't made stopped being said                                                  |
| `27fc660cd`              | Web copy: a cancelled build could lose a save                                                 |

Catching the kind: **EXAMPLES only** (`lwc/{weekEditor,manualBuild,specialSchedule}/__tests__/stayPut.test.js`,
`campSetup/__tests__/place.test.js`, `saveQueue.test.js` "CORE-6.25: on a save with no answer...",
`cloudflare/test/core-in-background.test.ts` "a build is cancelled while a save waits for the core").
No test reorders answers at random.

### D. The builder or its warnings bend or miscount a limit (GEN-2.x, 3.x, 9.12, LOCK-4.12)

| Commit      | What the camp saw                                                                         |
| ----------- | ----------------------------------------------------------------------------------------- |
| `be02b0ddc` | An activity typed into one cell ("0 times a week") was spread into other bunks' gaps      |
| `9f3f5693b` | Six bunks sharing an elective filled its field six times over; overfull places not listed |
| `ed891abb5` | A special day counted other programs twice                                                |
| `c734d4599` | Web copy: a published week stopped counting a set time whose time was later removed       |

Catching the kind: ordinary limits **RANDOM** (`properties.test.js`, `week_invariants.rs`, `checks.property`).
Max 0, electives at a place, special days: **EXAMPLES** (`engine/__tests__/rules.test.js` "never spreads an activity at
most 0 times a week...", `classes/ElectiveRunChecksTest.cls`, `electives.test.js`, `cloudflare/test/other-programs.test.ts`
"a published week still counts..."). The Rust random builds include max 0, special days, electives and other programs; the JavaScript ones have max 0 and other programs only. Neither was checked for how warnings count these.

### E. Something from setup left out without saying (CORE-6.1, CORE-3.10, SPECIAL-2.10)

| Commit                   | What the camp saw                                                                         |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| `c906fec73`, `30f0a60a8` | A fixed or recurring activity in another program's time block, or none, vanished silently |
| `0d4d6f71d`, `37a7fa8b8` | A day with no room for something did not say so when copied, published or downloaded      |
| `1c6c3f8d2`              | The Why list never showed a leader booked in two places                                   |

Catching the kind: **EXAMPLES only** (`core/engine/src/set_times/tests.rs`
`special_2_10_a_block_of_another_program_or_none_is_named_as_left_out`, `lists/__tests__/seeded.test.js` "SPECIAL-2.10...",
`classes/ScheduleGridJoinsTest.cls`, `generatedSchedule.test.js` "names what a special day it shows had no room for",
`engine/__tests__/whoLeadsIt.test.js`). "Everything in setup is either placed or said" has no random test.

### F. Undo, Restore, Rebuild and setup changes around special days, trips, short weeks (WEEK-6.6, SPECIAL-1.7, LOCK-5.3, 5.6)

| Commit                   | What the camp saw                                                    |
| ------------------------ | -------------------------------------------------------------------- |
| `404a5a8d7`, `151f679f3` | Days lost from a shortened week disappeared or could not be restored |
| `fe4d17f78`, `1bb5a1847` | "Update to match setup" overwrote a trip's or event's cells          |
| `dcbacebfe`              | Redo put back a special event deleted in setup                       |
| `b79538369`              | Tests added: a restored week is held to today's setup                |
| `c963e57a2`              | Start over changed a special day's day                               |
| `2f58130cc`              | After a Rebuild, Undo did not take it back                           |

Catching the kind: **EXAMPLES only** (`classes/SetupMatchTest.cls`
`aShortenedWeeksLostDaysAreShownThenTakenOffWithTheWeekKeptFirst`, `classes/SetupMatchOverlayTest.cls`,
`cloudflare/test/app-versions.test.ts` "come back with an activity deleted since, marked so, by Undo and by Restore").

### G. Dragging, clicking, keys and fingers (LOCK-4.14, 4.15, CORE-6.41)

| Commit      | What the camp saw                                    |
| ----------- | ---------------------------------------------------- |
| `359e64d3b` | A drop was silently lost; the week jumped on a click |
| `83c02d883` | A drop went to a place scrolled out of sight         |
| `e7131dff2` | A key changed a cell the director couldn't see       |
| `c2df64751` | A slow finger press was not a tap                    |
| `99d60f8e9` | Some drop targets did not accept a fast drop         |

Catching the kind: **EXAMPLES only** (`scheduleGrid.test.js` "a drag is answered as it comes onto a cell...",
`manualBuild/__tests__/moving.test.js`, browser walks `cloudflare/app/test/{bar-drag,drops}-walk.test.ts`).

### H. Names, capitals, sort order, ids

| Commit                   | What the camp saw                                               | Rule         | Guard                                                                                             |
| ------------------------ | --------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------- |
| `948955ec7`              | Camp words in capitals pluralised three ways (SKY)              | CORE-1.35    | EXAMPLES: rulebook `words-009`, `terms.test.js`                                                   |
| `869484af9`              | Names with unusual spaces sorted differently in the two engines | none written | EXAMPLES (`patterns/wording.rs` `spaces_rank_as_javascript_ranks_them`) + SAME-AS                 |
| `438a04954`, `827546ad9` | Two records with one id could be confused                       | GEN-1.14     | RANDOM for the Rust copy (`week_invariants.rs:409`); EXAMPLES in `rulebook/__tests__/ids.test.js` |

## 2. Rules the code relies on that have no protocol ID

PROVEN: checked on many made-up weeks. TESTED: hand-written examples. UNTESTED: no test found.
COUNTEREXAMPLE FOUND: seen breaking. "Written" elsewhere (a design record) does not count as a protocol ID. See also
`docs/conversion/unwritten-rules.md` (an existing list; its items were not re-classified here).

| Rule, in plain words                                                                                                      | Where                                               | Status                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A cell is identified by day, bunk and time block, never by its position, so a time block added meanwhile shifts nothing   | `lwc/weekEditor/conflicts.js:5`                     | PROVEN (`conflicts.property` adds blocks, checks where each save writes)                                                                                            |
| A save never cuts a two-period activity in half                                                                           | `lwc/weekEditor/moves.js:5`                         | PROVEN for Clear/Copy (`tools.property` "every placement is left whole"); TESTED for drags                                                                          |
| Edits are sent one at a time, in order, each on top of the last (ADR 0008)                                                | `lwc/weekEditor/saveQueue.js`                       | TESTED (`saveQueue.test.js` "shows every edit at once and sends them one at a time, in order")                                                                      |
| A save is retried at most twice when there is nothing new to ask                                                          | `saveQueue.js:51`                                   | TESTED (`saveQueue.test.js:277`, `:295`)                                                                                                                            |
| The screen shows the week the server sent, never its own patched copy                                                     | `saveQueue.js:391`, `weekEditor.js:118`             | UNTESTED as a rule (no test found by name)                                                                                                                          |
| "Done" messages never talk over a problem you haven't acted on                                                            | `screens/week/save-queue.ts:587`                    | UNTESTED (not searched deeply)                                                                                                                                      |
| If what was saved is unknown, Undo is withdrawn rather than guessed                                                       | `screens/week/save-queue.ts:641`                    | TESTED on the Salesforce screen (`saveQueue.test.js:184`); no web-screen test found                                                                                 |
| Undo keeps 50 steps                                                                                                       | `lwc/undo/history.js:10` (ADR 0008)                 | TESTED (`undo/__tests__/history.test.js` "...past the limit...")                                                                                                    |
| Rainy day takes cells block by block, bunk by bunk, so it always switches the same ones                                   | `lwc/weekEditor/rain.js:19`                         | TESTED (`rain.test.js` "the same day always gives the same switch")                                                                                                 |
| Dates are calendar dates; a computer's time zone never moves a day                                                        | `lwc/engine/setup.js:63`, `screens/week/days.ts:20` | UNTESTED under another time zone (no `TZ` setting found in Jest or CI)                                                                                              |
| The "option" number is a plain whole number, never "1e3" or " 2"                                                          | `lwc/engine/engine.js:729`                          | TESTED (`rules.test.js`, around line 1739)                                                                                                                          |
| The gap-filling step has a stop, so it can't freeze the browser                                                           | `lwc/engine/weekRepair.js:105`                      | UNTESTED                                                                                                                                                            |
| The web tests' pretend database answers every save as the real server does (a screen test on it proves nothing otherwise) | `cloudflare/test/by-hand.ts:2`                      | TESTED where a case is in `screens/records/test/by-hand-cases.ts`, which runs on both; COUNTEREXAMPLE FOUND 2026-12-30 (an already-done save), fixed in `8d3f8fd4c` |
| A "groups at once" of 0 is silently counted as 1 (GEN-1.5 covers only blank, and says it)                                 | `lwc/engine/setup.js:158`                           | UNTESTED in the engine; Salesforce refuses 0 (`GroupsAtOnceAtLeastOne` validation rule)                                                                             |

One COUNTEREXAMPLE FOUND among these (the stand-in, above). Known shortfalls elsewhere:

- The desktop comparison records two made-up camps where Shoresh meets fewer weekly minimums than
  the desktop did: seeds 234 and 343 (`desktopDifferential.test.js:32`). Both are past CI's first 100.
- The odd-camp library has no known failures left (`oddCamps.test.js:20`, list is empty).
- `rulebook/differential/__tests__/checks.test.js` "where the two sides answer differently" pins shapes where the two engines
  disagree on purpose (e.g. a row with more cells than time blocks).

## 3. Thinnest areas: where to hunt next

1. **Undo, Redo and "Keep theirs / Use yours" with padlocks and hand marks** (kinds A, B). Several recent
   fixes; the random tests have neither. Cheapest next step: add marks and locks to
   `tools.property` and `conflicts.property`, including Undo after Use yours. The web copy's screen tests
   should go through the real server for any save answer they depend on, not only the stand-in.
2. **Late, lost and out-of-order answers while switching week, season or camp** (kind C). A cluster of
   fixes on 2026-12-27, stories only. Next step: a random test that shuffles answers, failures and
   screen switches, checking "nothing lands elsewhere, nothing is dropped unsaid".
3. **"Placed, or said why not"** for setup items across new week, special day, copy, publish, download,
   version and import (kind E). Stories only; each fix added one more path. Next step: random setups,
   every path, account for every item.
4. **Undo, Restore and "Update to match setup" after setup changed** (deleted activity, shortened week,
   trip, event, special day) (kind F). Stories only, in Apex and the web copy separately.
5. **Counting a place or activity with electives, special days, other programs, or max 0** (kind D). Builds are randomly tested with these; warning and seat counts are mostly stories.

Dragging and keys (kind G) is also stories only, but its browser walks exercise real gestures.

## 4. Kinds of mistake stopped at their cause

Each kind gets a guard that makes it impossible or catches it before a push, proven by putting the
original mistake back. These cover every area, Elective Seats and Clear included.

| Kind                                                                                                                                                                                                                                  | Guard                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Proven by                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Other instances                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A test named in a rule's row that doesn't exist, e.g. a test class's name put between another class's method names (ELECT-5.9's row, 2026-12-30)                                                                                      | `node scripts/protocol-index.js --missing`, part of `npm run lint`, which runs before every push. The same check ran only in the Jest suite before, so it was found in review, not before the push. Its limits: a method that also exists in the wrong class passes, and a method after a `;` with no class named again isn't checked                                                                                                                                                                                                                             | A class name put back between ELECT-5.9's methods: lint fails naming both methods; restored, it passes                                                                                                                                                                                                                                                                                                                                                                                                                                | None on main                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| A message repeated in the same words is silent to a screen reader (Elective Seats' Clear, a second failed try, 2026-12-30)                                                                                                            | One part, `c/said` (CORE-6.42): `say(words)` is read every time it is called, the same words included, and a redraw changes nothing. Screens move to it one at a time; a template check refusing live regions outside it comes once every screen has moved                                                                                                                                                                                                                                                                                                        | The repeat put back (say() sets the words only): `said.test.js` fails                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Three screens had made their own way to repeat (`editableTable`, `savedMark`, `weekEditor`'s empty-then-set); `editableTable` moved first. About 15 hidden live lines and 75 visible alerts remain to check, Elective Seats' after the Clear branch                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| The cursor lost when a pressed button is disabled or taken away while its work runs, and again after it (Elective Seats' Clear pressed again to retry, 2026-12-30; disabled buttons dropped the cursor for the whole wait in the org) | One part, `c/pressed` (CORE-6.43): it runs a press only when told where the cursor goes after and where otherwise (it throws without them), keeps the button pressable and busy (`aria-disabled`, a second press ignored) so the cursor stays during the wait, places the cursor after the redraw, and leaves a cursor the person moved. Tests press with `press()` (`jest/press.js`), which focuses first (jsdom's `click()` alone never puts the cursor on the button, so the old test passed) and fails when the cursor is on nothing during or after the work | Each put back in a copy: no placing, Learned's Try again with no place, the moved cursor not kept, the left screen not checked, the cursor not required, the button disabled again, a second press not ignored (by `c/pressed` or by Learned on its line), Try again taken away while it runs, the cursor placed before the redraw, and Learned's line closed before its list was read again (Save, Undo, Try Again and the load error's Try Again each lose the cursor for the reread): `pressed.test.js` or `learned.test.js` fails | `focusAfter` is kept by hand in 17 source files besides `learned.js` (18 with `weekEditor`'s `saveQueue` test), across 11 components: `campSetup`, `choicesImport`, `editableTable`, `electiveDetails`, `electiveSeats`, `generatedSchedule`, `schedules`, `specialSchedule`, `versions`, `weekChecks`, `weekEditor`. 25 templates disable a button while work runs (each flag read). 20 by their own flag: `applyWeeks`, `campSetup`, `choicesImport`, `copySeason`, `editableTable`, `electiveDetails` (while a linked choice sends), `electiveSeats`, `electiveTime` (through `canWork`, which includes `busy`), `generatedSchedule`, `guessMark`, `importScreen`, `listImport`, `manualBuild`, `roots`, `schedules`, `setupMatch`, `specialSchedule`, `termsGate`, `versions`, `weekEditor`. 5 by a flag their page gives them: `menu` (`setupBusy`), `publishMenu` (`held`), `railPicker`, `scheduleOut` (`disabled`), `scheduleWeeks` (`held`). `specialDetails` already keeps the cursor (`aria-disabled`). Only `learned` has moved |
| A bullet put in the middle of a paragraph (ADR 0018, 2026-12-30)                                                                                                                                                                      | None: the stray sentence was joined onto a bullet's own line, so no blank line is missing and no Markdown rule sees it (markdownlint's MD032 checked and ruled out). A reader catches this one                                                                                                                                                                                                                                                                                                                                                                    |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Not searched                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

## Not checked

- No test was run; "guards" means the test exists by name, not that it would fail on a re-broken bug.
- Commits were picked from subjects and a few bodies; diffs were mostly not read. Older history
  (imports, layout, wording, accessibility fixes) is largely left out.
- Test names were seen by search; most test bodies were not read. Apex test bodies were not read.
- Which limits the random tests check for special days and electives was not verified.
- Whether each cited commit changed the product or only tests: two were found to change only tests
  and are marked so; the rest were filtered by their files, not read.
- The "UNTESTED" marks in section 2 rest on name searches, not a full read of the tests.
- Not every line of the scope's code was read for unwritten rules; comments were searched by keyword,
  so this list is a sample, not complete. Rust sources were barely searched for them.
- `screens/setup` code, `lwc/electiveEngine` (seat side) were not examined.
- GitHub open issues and the whole conversion register were not reviewed.
