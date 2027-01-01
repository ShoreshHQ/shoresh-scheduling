# 0035. The shape of the codebase: what each folder promises, and what checks it

Date: 2026-12-30. Status: proposed (Greg asked for the direction, from two pictures; the layout,
the numbers and the estimates here are the helper's).

## Context

Greg wants a newcomer, person or agent, to learn from a folder's or file's name what lives there and
which rules hold, wants much less code, and wants it much faster where speed is felt. Nothing a camp
sees may change on the way. No earlier record sets a folder layout: `cloudflare/src` is 25 files side
by side, `cloudflare/app/door` 125, `connect` 31, `scripts` about 60.

### Where we start (measured at `2128b33f`, 2026-12-30)

Lines of every tracked file (`git ls-files`), sorted into code, tests, and data or words by path and
kind. Three things blur it: tests written inside Rust files count as code; `.claude` holds a vetted
copy of Salesforce's skills, not ours; generated files are not set apart.

| Area                                                   |        Code |       Tests |
| ------------------------------------------------------ | ----------: | ----------: |
| Salesforce screens (`lwc`, with the JavaScript engine) |     118,712 |     139,181 |
| Salesforce classes (Apex)                              |      83,145 |      93,198 |
| Online app (`cloudflare`)                              |      42,848 |      79,264 |
| Rust core (`core`)                                     |      41,984 |       2,023 |
| Checks and tools (`scripts`)                           |      33,247 |      12,602 |
| Typed online screens (`screens`)                       |      16,056 |       5,930 |
| Connector (`connect`)                                  |      11,189 |      17,001 |
| Shared rule cases (`rulebook`)                         |      10,681 |       2,325 |
| Everything else                                        |      13,791 |       3,900 |
| **Whole**                                              | **371,653** | **355,424** |

- **Largest code files:** `scripts/a11y-browser-check.mjs` 8,389; `weekEditor.js` 3,322;
  `campSetup.js` 2,992; `connect/capabilities.js` 2,909; `editableTable.js` 2,469.
- **Unused:** next to nothing. A search for exported names and files that nothing else mentions found
  no dead file of any size.
- **Copied:** blocks of ten or more identical lines come to about 2,600 lines of code (under 1%) and
  3,800 of tests (about 1%).

| Wait                                                          |                         Time | From                                                         |
| ------------------------------------------------------------- | ---------------------------: | ------------------------------------------------------------ |
| Building a week, large camp (840 cells): first, then again    |               590 ms, 450 ms | `npm run measure` (in `cloudflare/`), GitHub's Linux machine |
| The same, small camp (60 cells)                               |                100 ms, 42 ms | same                                                         |
| Pressing Generate to the week on screen and saved, large camp |                       572 ms | `cloudflare/bench/page.ts`, a real browser                   |
| The same on a computer about a quarter as fast                |                     2,129 ms | same                                                         |
| One page answer from the online app                           |                    2 to 3 ms | `npm run measure`                                            |
| The main checks on a pull request                             |                 about 13 min | one run on `main`                                            |
| The Mac checks                                                | about 37 min, 9 of them work | same: the rest waits for a Mac                               |
| The Salesforce org job                                        |                 about 71 min | same                                                         |

Each is one run, so differences of a tenth mean nothing. Opening the app was not measured.

## Decision

1. **A name may promise only what a check enforces.** A folder's promise is written once, beside the
   check that keeps it, and the check is shown to fail on a planted mistake before the folder is
   merged. A promise nobody checks is left out of the name and out of the README.
2. **A folder is grouped by what its files do and change together for**, not by kind of file.
   Imports between folders go one way, with no circle. One file at the top wires them together.
3. **A suffix such as `.hot` needs its own check.** None is adopted now. The one place it could earn
   its keep is the week search in the core, if a test counted what it allocates.
4. **Moves are commits of their own**, with no other edit than the paths, so a review reads them as
   moves. Each move compares, before and after, the files that types, lint, tests, the
   old-name and wording checks, the coverage floors and the CI path filters each cover.
5. **A repeated mistake is fixed where it can't come back.** In order of preference: a type the
   compiler refuses, one shared piece of code every caller uses, a lint rule, a test. A rule written
   only in prose is the last resort. The comparison with an outside workflow
   (`docs/codebase-shape-workflow.md`) applies this to our own costliest mistakes.
6. **The map.** The state column says what is true today.

| Area                  | Folders                                                                                                                                                                                                   | What each promises                                                                                                                                                                                                                                                                                                                                                   | Kept by                                                                                                                                                                    | State                             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `cloudflare/src`      | `requests`, `access`, `storage`, `page`, `core`; `worker`, `settings`, `log` at the top                                                                                                                   | Kept by a check: `access` decides who gets in and knows nothing of requests; the Worker loads no engine; imports go one way; `page` leaves `src` only for the built page, `core` not at all. Only `storage` touches a camp's database (`scripts/__tests__/product-imports.test.js`)                                                                                  | Lint rules by folder, each with a planted mistake in `cloudflare/test/strict.test.ts`                                                                                      | enforced                          |
| `cloudflare/app/door` | `import`, `setup`, `week`, `special`, `choices`, `learned`, `published`, and `shared`; at the top `door.ts`, `table.ts`, the file for each family of calls, and elective seats' own files (not moved yet) | A folder uses its own files, `shared`, and of the others only the files its rule names (as the lists stand, the feature folders import one way, with no circle). `shared` uses no other folder, but for `shared/kept-kinds.ts`, the list of every kind of row a tab keeps. Some folders name `elective-run.ts` or `elective-uses.ts` at the top. The top has no rule | Lint rules by folder, refused and let through in `cloudflare/test/strict.test.ts`                                                                                          | enforced, electives not moved     |
| `connect`             | `tools` (what an AI may do), `files` (reading and writing files), `salesforce` (talking to the org), `ways-in` (command line, connector, script)                                                          | Only `salesforce` starts the Salesforce program (today only `sfProcess.js` does, and `client.js` uses it through `runSf`); `tools` knows no way in                                                                                                                                                                                                                   | Lint rules by folder, and `build.test.js` for what ships                                                                                                                   | planned                           |
| `scripts`             | `checks`, `ci`, `org`, `samples`                                                                                                                                                                          | Only `org` reaches a Salesforce org; `checks` only read                                                                                                                                                                                                                                                                                                              | A test over the scripts' imports and the programs they start                                                                                                               | planned                           |
| `core/engine/src`     | `week`, `seats`, `setup`, `learned`, `door`                                                                                                                                                               | Rules never read a clock, a random source or a file; only `door` knows the outside                                                                                                                                                                                                                                                                                   | Rust visibility (`pub(super)`) and new `disallowed-methods` entries in `core/clippy.toml` (not enforced today: they list only slice sorts, and no check refuses the clock) | on paper: being changed elsewhere |
| `screens`             | As now, stacked: `setup`, then `records`, then `week`, then `seats`                                                                                                                                       | A folder uses only those below it: `setup` uses no other screen, `records` only `setup`, `week` no `seats`. One listed exception: `screens/setup/season.ts` and `screens/setup/setup.ts` read `screens/records/shape.ts` and `screens/records/records.ts` (a circle), removed when `screens/records` is free to change                                               | Lint rules by folder in `cloudflare/eslint.config.mjs`, each refused and let through in `cloudflare/test/strict.test.ts`                                                   | enforced, one exception listed    |
| `rulebook`            | As now                                                                                                                                                                                                    | Cases are data: no code decides a rule there                                                                                                                                                                                                                                                                                                                         | A test on what `cases` holds                                                                                                                                               | on paper: being changed elsewhere |
| Salesforce `lwc`      | Flat, as Salesforce requires                                                                                                                                                                              | The kind is carried by the name and listed in one file                                                                                                                                                                                                                                                                                                               | A test that every folder is listed                                                                                                                                         | on paper                          |

7. **Stretch targets.** They are aims, never a reason to weaken a check, drop a test's cover or lose
   behaviour.

| Aim                                  |              Today | Honest estimate                                                                                                                                                                                                                                                                    |
| ------------------------------------ | -----------------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Half the code                        |      371,653 lines | Tidying gives **1 to 2%**. The rest is the same product written twice: the JavaScript engine beside the Rust core, and the Salesforce screens and classes beside the online ones. Half is reachable only by retiring one of each pair, which is Greg's decision about the product. |
| Half the tests                       |      355,424 lines | **About 1%** by sharing repeated set-up. More only as each parallel version retires, since its tests go with it.                                                                                                                                                                   |
| Building a week 100 times faster     | 590 ms, large camp | **2 to 5 times** is a guess until the search is profiled. 100 times would be 6 ms, and no one could feel the last part: under 100 ms already reads as at once.                                                                                                                     |
| Pull request checks 100 times faster |             13 min | **2 times** by splitting the slowest jobs, and more for a change that touches one area once folders say what a change can reach.                                                                                                                                                   |
| The Salesforce job 100 times faster  |             71 min | **Little** while it deploys everything and runs each test class in turn. It ends only if the Salesforce version does.                                                                                                                                                              |

8. **Retirements wait for their trigger, in this order.** Each removes a copy kept only while the
   move to one engine and one set of screens is unfinished. None starts before its trigger is met,
   and the random comparison of the JavaScript against the Rust (`rulebook/differential`) stays
   until the last JavaScript engine goes, so the two can't drift apart unseen.

| Order | What goes                                                                                          | Trigger                                                                                                                                   | First, before deleting                                                                                     |
| ----: | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
|     1 | The JavaScript week engine, seat solver and learned-screen words (about 9,500 lines)               | The Rust core runs inside Salesforce's screens, proved in the test org, and its door answers everything the screens ask                   | One small WebAssembly call shown to load in a Lightning screen; the door gains the calls it lacks          |
|     2 | Their Jest suites, the desktop copy and the harvest tooling (up to about 25,000 lines)             | Step 1 done                                                                                                                               | Every claim those tests hold, and no rulebook case or Rust test does, gets a Rust test                     |
|     3 | The tests holding the new screens to today's Salesforce screens (`as-today`, about 2,100 lines)    | Today's Salesforce screens are retired                                                                                                    | Every rule only these tests hold gets a test drawn from the protocol                                       |
|     4 | The Worker's first page and the tests that hold only it (about 1,650 code, up to 1,300 test lines) | **Done (2027-01-01):** the Worker serves the app; the trial's one-week page went with the trial, and its choice of camps is the preview's | The app's walks and the sign-in, who-may and kept-camp tests hold what `page.test.ts` held, lost reply too |

9. **Where types already hold three costly rules, and where they don't.** For the online week
   screen's saves (`screens/records/records.ts`, `screens/week/open-week.ts`):
   - every save carries what its person saw (CORE-6.26): each kind of the week's `Change` spreads
     `ofWeek`, which requires `seen`, so a week save without it doesn't compile. Not so for setup
     (`SetupChange.seen` may be null) or for starting a week (`WeekToStart` has none);
   - every save answers `Answer<T>`, done or one of the closed list of `Failure`s in
     `screens/records/failure.ts`. That makes "no answer" impossible to forget, but does not by
     itself stop a wrong "wasn't saved": the type says which kinds exist, not that each is used
     rightly (CORE-6.25);
   - a late answer can't land on another week (CORE-6.39) because `openWeek` is made for one week
     and never switches. That is the screen's structure, not a type.

   The seats screen (`screens/seats`) has none of these: its saves resolve or reject a view, carry a
   bare revision number or nothing, and word failures through the Salesforce screens' `c/errors`. Its types come
   once it is free to change. Every incident behind these rules happened there or in the Salesforce
   screens' JavaScript. The Salesforce JavaScript is not type-checked, and is not made so now: the move
   to one engine and one set of screens comes first, and point 8 retires those screens or their engine.
   **Trigger:** if one of these rules costs a round again in the Salesforce JavaScript, the one place
   every such save or answer passes through there (`c/errors` for saves, the screen's own place check
   for late answers) is type-checked then, with a planted mistake it refuses.

10. **What the product takes in, checked.** The Salesforce screens use only what Salesforce gives and
    their own files; the connector, the Rust engine outside its tests, and the online app's browser
    bundles take in no test, script, rulebook case, stand-in for this computer or build tool. (The
    Worker is held by `cloudflare/test/uploaded.test.ts` and its lint rules; the preview's choice page
    and the core's worker by `pageScript`'s allowlist in `cloudflare/build/page.ts`.) Not checked: an import
    whose path is built at run time (a template string, `path.join`). Kept by
    `scripts/__tests__/product-imports.test.js` and `TESTS_AND_TOOLS` in `cloudflare/app/build.ts`,
    each shown refusing a planted mistake. The rulebook reads the JavaScript engines on purpose (it
    was harvested from them, point 8), so that direction is not refused.

## Consequences

- One area moves per pull request, `cloudflare/src` first because it is small and has the strictest
  checks. Areas marked "on paper" wait until the session changing them is done.
- Paths in older records and in the wiki go stale when files move. Living documents are fixed in the
  move; a dated record keeps the path it was written with.
- Open branches that edit a moved file must merge `main` in; `git` follows a pure move by itself.
- The largest saving is not an engineering choice. It is listed here so that Greg can weigh it, not
  decided here.
