# The shared rulebook

Test cases every week engine must pass, byte for byte: a camp's setup goes in, the week it builds
comes out. Today's JavaScript engine (`force-app/main/default/lwc/engine`) passes them in CI; the
Rust engine (step 3 of the conversion plan in the wiki) will run the same
files. The cases are plain JSON with no Salesforce field names, so any language can read them.

This folder sits at the top of the repository for now. When the repository is laid out as
`core/` and one folder per platform, it moves to `core/rulebook/` unchanged.

## What is here

| Path                              | What it holds                                                                                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cases/week/<test file>.json`     | The week cases, one per line, grouped by the engine test that first built each camp                                                                        |
| `cases/steps/<test file>.json`    | The step cases: the state after each ported protocol step of each week case's build (below)                                                                |
| `cases/why/<test file>.json`      | The step 9 cases: what step 9 was given and said of each week case's finished week (below)                                                                 |
| `cases/progress.json`             | Each week case's progress points: what its Generate tells the screen as it builds (below)                                                                  |
| `cases/runs.json`                 | Whole Generates of chosen camps at chosen amounts of work: every step, point, week and count (below)                                                       |
| `cases/work.json`                 | Each week case's run work: the rule checks over its whole Generate (below)                                                                                 |
| `cases/seats/<test file>.json`    | The seat cases: the elective seat solver given an input, and the seats it answers (below)                                                                  |
| `cases/campWords/cases.json`      | The camp's words, read and saved (a rules area, below)                                                                                                     |
| `cases/locks/cases.json`          | The one lock gate, LOCK-4.13 (a rules area, below)                                                                                                         |
| `cases/learned/cases.json`        | Learned answers' rules from Apex, MEMO-2.1, 4.4, 4.5, 8.1 (a rules area, below)                                                                            |
| `cases/seatRules/cases.json`      | The pure elective seat rules: limits, elective times, seat counts, Assign's save checks (a rules area, below)                                              |
| `cases/patterns/cases.json`       | The patterns in remembered answers and what they suggest, from JS, MEMO-3.1 to 3.4, 4.1, 4.5, 5.1, 6.5, 6.9 to 6.11 (a rules area, below)                  |
| `cases/learnedScreen/cases.json`  | "What Shoresh has learned" in camp words, from JS, MEMO-6.7, 6.8, 7.2, 7.5, 7.6 (a rules area, below)                                                      |
| `cases/setTimes/cases.json`       | What setup puts in a new week and a new special day, and set times that clash (a rules area, below)                                                        |
| `cases/seatChoices/cases.json`    | Campers' choices as the camp keeps them: which time each is for, its rank then, and the seats that follow, from JS, ELECT-2.10, 2.13 (a rules area, below) |
| `js/apexCases.js`                 | Writes each rules area's cases into its Apex test (`npm run rulebook:apex`; below)                                                                         |
| `cases/cells.json`                | What a cell of the week's grid holds (lifted from `staticresources/CellExamples.json`)                                                                     |
| `cases/atCamp.json`               | Whether a group is at camp in a time block, GEN-2.6 (lifted from `staticresources/RuleExamples.json`)                                                      |
| `js/adapter.js`                   | Turns a case's neutral camp into what today's engine takes (and back, for making cases)                                                                    |
| `js/canonical.js`                 | What is compared, and how it is written out for the byte-for-byte check                                                                                    |
| `js/weeks.js`, `__tests__/`       | The runner: Jest, in CI's LWC Jest job                                                                                                                     |
| `core/engine/src/bin/rulebook.rs` | The Rust engine's runner (`core/README.md`), in CI's "Core engine on ..." jobs: every case file                                                            |
| `differential/`                   | The JavaScript engine against the Rust engine's WebAssembly on seeded random camps, and the speed guard (`differential/README.md`)                         |
| `regenerate.js`                   | `npm run rulebook:regenerate`: every derived file again, in order, in a temporary copy ("Making the cases", below)                                         |
| `harvest/`                        | How the week cases were made (below); never run by CI                                                                                                      |

## A week case

```json
{ "id": "rules-001",
  "from": ["rules.test.js › the test that built this camp", "…any other test that built the same camp"],
  "protocol": ["GEN-1.2", "WEEK-4.2"],
  "camp": { …what goes in… },
  "week": { …what must come out… } }
```

**`camp`**, what goes in:

- `programId`, `weekId`, `option` (Try another's number), `mode` (`full` or `fillOpen`),
  and when present `firstDay`, `replacedDates`, `shortWeek`, `imported`, `importedName`.
- `days`: the week's grid, as Manual Build has it. Each day is
  `{ dateValue, blocks: [{ id, name, startTime, endTime, … }], groups: [{ id, name }], items: [{ kind, id, name }], rows }`.
  A row is one group's cells, comma-separated: `""` Open, `"3"` item 3 starts here, `"^"` the
  item before it carries on.
- The season's setup, as records in their own words: `groups`, `timeBlocks`, `activities` (with
  `offTimes` and `leaders` inside), `eligibilities`, `locations`, `fixedActivities`,
  `recurringActivities`, `weekExceptions`, `electiveOfferings`, `programs`. A record's field is
  named as the setup screen names it, first letter small: `division`, `timesPerWeekMin`,
  `groupsAtOnce`, `noGroupLimit`, `sortOrder`. A field pointing at another record holds that
  record's `id`, or the record itself when the engine reads its name too (`staffMember`).
- `locks`, `otherPrograms`: already plain (`{ date, groupId, blockId }` and so on).
- `campWords`: the camp's own words for Shoresh's terms, as the camp set them, when not standard.
- `dayNaming`: `{ numbered, firstDay }` in a season that numbers its days (WEEK-1.7), as a screen
  sets it for its season before it builds (`c/dayNames` setDayNaming; `js/adapter.js` inSeason);
  left out, days are named.

**`week`**, what must come out: everything the engine answers (`ok`, `days`, `flags`,
`openCells`, `moved`, `stillNeeded`, `stillNeededBy`, `spread`, `spreadBy`, `cells`, `floor`,
`setupNotes`, `setupBlank`, `overlapping`, `leading`, `walks`, or `{ ok: false, error }`), except
`ruleChecks`. That one counts the work the build did, a measure of the engine's own insides, not
something a camp sees. But a port must still count work the same way the engine does: the
work limit's effect is compared, and in 8 cases a cell is left Open because the work ran out
(`openCells`, why `budget`), so a port counting differently would run out elsewhere.

**The run's work** is compared on its own: `cases/work.json` holds, for each week case by id, the
`ruleChecks` today's engine counts over the whole Generate (every build, and the floor's seeding;
null where setup stops the build at step 1). Both runners check it beside the week. `npm run
rulebook:work` makes it again from the week cases (`harvest/makeWork.js`).

**`protocol`**: the protocol statements the case pins. They come from `docs/engine/protocol.md`,
whose Test column names the test that built the camp, and from any statement ID in the test's own
name. A case citing none still pins its whole week; it came from a test the protocol doesn't name.

## A step case

`cases/steps/<file>.json` holds, for each week case of `cases/week/<file>.json` (same id), the
state its build is in after each protocol step, in the order the steps ran, so an engine can be
held to the week one step at a time (`docs/engine/protocol.md`, "The files, by step"):

```json
{ "id": "rules-001", "steps": [
  { "step": "1", "state": { …what step 1 read, or { "ok": false, "says": "noDays" }… } },
  { "step": "2", "build": 1, "state": { …the build's ledgers… } }, … ] }
```

- **Step `1`** (GEN-1.x): the model a build works from: the activities as read and as built
  (settings order, GEN-9.10), groups, who each activity is for, places, locks, elective places with
  each group's session there, other programs, the days with each cell as `grid.js` names it, the
  settings taken as 1, and the replaced days. A setup that can't be built says why as a code
  (`noneRunning`, `noneSetUp`, `noDays`, `everyDaySpecial`, `badOption`), never in words: wording
  is step 9's.
- **Steps `2`, `3`, `4-6`, `8.1-8.8`, `7`, `8.10-8.18`**, in the order they run, each with `build`
  (1 for the first; a second build without the repair's leniency, GEN-8.4, or from the imported
  week, GEN-8.21, counts on): the ledgers of `weekState.js` as they stood at that step, in the
  engine's own order, and the work counted so far (`ruleChecks`, `looksUsed`: a port counts work
  the same way). Step 2 adds the cells to fill and those left alone; step 3 the early-week days
  and the tie-break draws as their count, the first and last three, and a 64-bit FNV-1a over them
  all (thousands of draws in a big camp); the search adds the Open cells and its moves.
- **Step `8.19-8.23`**: the floor, as the week's `floor`, its `reason` a code (`frame`, `emptier`)
  instead of the sentence.

Only the steps ported to Rust are kept: today every step, 1 to 3, 4-6, 8.1-8.8, 7, 8.10-8.18 and the floor (8.19-8.23), the default of `npm run
rulebook:steps` (`RULEBOOK_STEPS` names others). The PR that ports a later step adds it to the default, makes the cases and commits them, full state per step.

Maps and sets are lists in the order the engine holds them (`[[key, value], …]`), since that order
is part of the build. `js/steps.js` writes them from the hooks the engine offers a watcher
(`generateWeekSteps`' `watch.stepDone`; with none, it does nothing, so the week cases are
unchanged). The engine hands the watcher its live state, so `js/steps.js` copies each state the
moment it is reported (`__tests__/stepsCopied.test.js`). Make the step cases again whenever the
week cases are made; CI checks both.

## A progress case

`cases/progress.json` holds, for each week case (same id), what its Generate tells the screen as
it builds (`docs/engine/protocol.md`, "What the build is doing now", and GEN-8.22's halves of the
bar): at each pause of `generateWeekSteps`, a point `[at, now]`, how far the bar is (0 to 1) and
`watch.now` then (a code and ids; inside a build, also the day's `date` and `toDate`).

```json
{ "id": "rules-001", "count": 13, "first": [ …3 points… ], "last": [ …3 points… ],
  "digest": "…", "points": [ …every point, only for the cases in js/progress.js FULL… ] }
```

`digest` is a 64-bit FNV-1a over all the points written canonically. Six cases keep every point
(one build, the stricter second build, the build from the imported week, a trade, a move between
days, a repair's shift); the rest keep the count, the ends and the digest. `npm run
rulebook:progress` makes the file from the week cases (`harvest/makeProgress.js`); CI checks it
(`__tests__/progress-*.test.js`, and the Rust runner through the door's `progress`).

## A run case

`cases/runs.json` holds camps chosen for the weeks they lead to, each built at a few amounts of work
(`docs/engine/protocol.md`, GEN-8.8), so a Generate that runs short is held to its answers as closely
as one that finishes. Every step's whole state is kept, as a step case keeps it; the progress points
are kept as most progress cases keep them.

```json
{ "id": "runs-001", "from": ["…where the camp comes from…"], "protocol": ["GEN-8.8", …],
  "camp": { … },
  "runs": [ { "work": 1834, "steps": [ … ], "progress": { … }, "week": { … }, "ruleChecks": 1834 } ] }
```

To add one, add its line with only each run's `work` and run `npm run rulebook:runs`
(`harvest/makeRuns.js`), which answers every run again. CI checks the file in both engines
(`__tests__/runs.test.js` and the Rust runner).

A case may hold a camp the core refuses instead, with what its door says of it in place of `runs`:
`"refused": { "says": "idTwice", "field": "groups" }` (GEN-1.14). Only the Rust runner checks those:
the JavaScript engine is given only what Salesforce's own records say, and doesn't ask. Eight cases
that once pinned the week of such a camp are kept this way (2026-12-25); beside them, `runs-026` to
`runs-033` are the same camps with each id and date its own, at work that reaches the same steps.
`runs-034`, `runs-038` and `runs-039` reach what no other case does (a chain that can't lift a
placement with a held cell, one that lifts two placements at once, and a last tie-break refused
because something could then go in an Open cell); `runs-035` to `runs-037` once caught a mistake
as random camps.

## A step 9 case

`cases/why/<file>.json` holds, for each week case of `cases/week/<file>.json` (same id), protocol
step 9, write the why (`docs/engine/protocol.md`, step 9), on the week that build kept:

```json
{ "id": "rules-001", "why": { "given": { "locked": [ … ], "floor": { … } }, "state": { … } } }
```

- **What step 9 reads**: the camp, the week case's finished `week` (its days, less the days a
  special day replaces; its Open cells with their codes; the blank settings), `given.locked`, the
  placements the build kept as the director's (so a weekly-limit dot skips them, GEN-9.2), and
  `given.floor`, what step 8's floor found with its reason as a code: what the week alone doesn't
  say.
- **`state`**, what it says: `checks.js` checkWeek's answer (its dots as the week's `flags`, one
  per cell; `wholeFlags`; `overlapping`, `leading`, `walks`; still needed and spread, as lines and
  as data; `cells`; which targets the camp set; `activityIds`; `lowered`), each Open cell's reason
  (`openReasons`), `setupNotes`, the floor's `floorReason`, the week's `measure` (`measure.js`,
  with each running activity as the screens list it) and the `notes` kept with the saved week with
  what they say read back for the Why list (`why`, `notes.js` whyOf).
- `why` is null where setup stops the build at step 1.
- Reading notes kept on a saved week (`notes.js` readNotes, GEN-10.15: damaged or of another
  version) is not here: a build never makes such notes, so it stays with the screens.

`npm run rulebook:why` makes them from the week cases (`harvest/makeWhy.js`, through the same
step watcher as the step cases); CI checks them (`__tests__/why-*.test.js`).

## A rules case

Rules that live in Apex today, not in the engine (the conversion plan's step 4: camp words, locks,
learned answers, then elective seats and the other areas in `docs/conversion/core.md`, section 3), get a folder
each, `cases/<area>/cases.json`:

```json
{
  "area": "locks",
  "cases": [
    {
      "id": "lock-006",
      "name": "Makes a locked placement longer",
      "protocol": ["LOCK-4.13"],
      "ask": {
        "call": "lockGate",
        "was": ["", "A:a1", ""],
        "now": ["", "A:a1", "^A:a1"],
        "locked": ["", "1", ""]
      },
      "reply": { "answer": { "kept": 1 } }
    }
  ]
}
```

- **`ask`** is a request to the core's door exactly as a part sends it; **`reply`** is the whole
  reply, an answer or a failure (`{"failure":{"kind":"refused","problem":{...}}}`, kinds and
  problems as `docs/conversion/core-shape.md` gives them: data, no words).
- **`says`**, on a case that refuses: the sentence a person sees today, as Apex words it. Rust
  doesn't say it yet (the wording step isn't ported); the Apex test holds Apex to it.
- The cases are made from today's behaviour, which is Apex's: where the protocol says otherwise,
  the case keeps what Apex does and `docs/conversion/register.md` lists the difference.
- **Three runners pass every case.** The Rust runner (`core/engine/src/bin/rulebook.rs`, `RULES`)
  and the WebAssembly check (`scripts/engine-wasm-check.mjs`) send each `ask` through the door
  and compare the reply byte for byte. An Apex test (`<Area>CasesTest`, with `RulebookCases`)
  passes the same cases through today's Apex, in the test org's run. Apex can't read a file,
  and a static resource would be installed with the app, so the test holds the cases as text,
  one string per case, between two marker lines: `npm run rulebook:apex` writes them from the
  case file, and `__tests__/apexCases.test.js` fails when they differ. Nothing a camp installs
  changes but test code. An area whose rules are JavaScript today (`patterns`, `learnedScreen`, `seatChoices`) has no Apex test:
  a Jest test passes its cases through today's JavaScript instead (`__tests__/patterns.test.js`,
  `__tests__/learnedScreen.test.js`).
- **A new area** (the rest of elective seats next): its folder and cases, its door calls, its folder in the
  Rust runner's `RULES` and the WebAssembly check's list, an Apex test with the two marker lines,
  and its row in `js/apexCases.js` `AREAS` (an area split over several tests names each test's
  `calls`, or the calls it `skip`s; `__tests__/apexCases.test.js` checks each call is held once). Prove each case can fail: break the rule it guards
  and see it fail in every runner.
- **Size.** A test parses only the cases of the call it checks (a case's text names its call)
  and sets up its records before `Test.startTest()`, so the code under test gets its own
  limits. A test method checks about 25 save cases at most (4 queries each; a camp-words save
  test holds 20 per method, and fails if the cases outgrow its methods). Above about 100 KB of cases in an area, split them into several written test classes,
  one per slice (by call, or by case number), each between its own marker lines.

| Area            | Cases | Door calls                                                                                                                                                             | Apex test                                                                                                                                                                                                                                                                              | Apex today                                                                                                                                                                                                                                                                                               |
| --------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `campWords`     | 30    | `campWords`, `englishWords`, `campWordsSave`                                                                                                                           | `CampWordsCasesTest`                                                                                                                                                                                                                                                                   | `CampLabels`, `CampWordRules`, `CampWordsSeen`, `CampWordRecords.changesOf`                                                                                                                                                                                                                              |
| `locks`         | 17    | `lockGate`                                                                                                                                                             | `LockGateCasesTest`                                                                                                                                                                                                                                                                    | `LockGate.firstKept`                                                                                                                                                                                                                                                                                     |
| `learned`       | 95    | `learnedAllows`, `forgetPattern`, `answerKey`, `answersRemember`, `guessOf`, `guessOften`, `guessWho`, `guessTarget`, `guessPeriods`, `keyPart`                        | `LearnedCasesTest`, `GuessOfCasesTest` (guessOf)                                                                                                                                                                                                                                       | `LearnedChoices.allows`, `LearnedAnswers.forgetPattern`, `ImportAnswers.keyOf` and `rememberEach`, `SetupGuessValues`                                                                                                                                                                                    |
| `seatRules`     | 119   | `seatLimit`, `electiveTimes`, `seatCounts`, `linkedSeats`, `seatsSeen`, `seatDifference`, `seatChange`, `othersAt`, `placeClashes`, `clearEarlier`, `linkedChoiceEdit` | `ElectiveSeatRulesCasesTest` (with `ElectiveSeatRulesCases`, `ElectiveSeatCountsCases`, `ElectiveSeatSaveCases`, `RulebookIds`); `ElectiveSeatReadCasesTest` (the last five, with `ElectiveSeatReadCases`, `ElectivePlaceCases`, `ElectiveClearEarlierCases`, `LinkedChoiceEditCases`) | `ElectiveSeatCounts`, `ElectiveSeatTally.freeSeats`, `ElectiveTimes` (with `offer`), `ElectiveOpenness`, `ElectiveLinkedSeats`, `ElectiveSeatDifference`, `AssignSeatsChange`, `ElectivePlaceOthers`, `ElectivePlaceClashes`, `ElectiveClearEarlier`, `LinkedChoiceChecks`, `LinkedChoiceDivisionChecks` |
| `patterns`      | 288   | `patternTemplates`, `patterns`, `patternSuggestions`, `builtInSuggestion`, `autoAnswers`, `withLearning`, `whose`, `fromAnswers`, `staleAuto`, `autoAppliedIn`         | none: JS (`__tests__/patterns.test.js`, through `js/patternCalls.js`; made by `npm run rulebook:patterns`)                                                                                                                                                                             | none: the screens' `c/patterns` (with `campWords.js`), `c/terms` listed and shortDate, and `c/importEngine` names.js                                                                                                                                                                                     |
| `learnedScreen` | 325   | `learnedDescribe`, `learnedRow`, `learnedPatternRows`, `learnedBuiltIn`, `learnedMatches`, `learnedIsAnswer`, `learnedHistory`                                         | none: JS (`__tests__/learnedScreen.test.js`, through `js/learnedScreenCalls.js`; made by `npm run rulebook:learnedScreen`, which also writes the core's `headings.rs`)                                                                                                                 | none: the screens' `c/learned` (kinds.js, view.js, builtIn.js, history.js), with `c/lists` headings and `c/terms`                                                                                                                                                                                        |
| `setTimes`      | 47    | `startWeek`, `startSpecialDay`, `setTimeClash`                                                                                                                         | none yet (register 175; made by `npm run rulebook:setTimes`, which `__tests__/setTimes.test.js` holds it to). The clash cases are `RuleExamples.json`'s, passed by `SetTimeClashExamplesTest` and importEngine's `ruleExamples.test.js`                                                | `BlankWeek`, `BlankDay`, `SetTimePlan`, `ElectiveSetPlacing`, `SpecialDaySeed`, `SpecialDayStart`, `SetTimeClashes`                                                                                                                                                                                      |
| `seatChoices`   | 74    | `assignSeats`, `linkedGiven`, asked with `saved`                                                                                                                       | none: JS (`__tests__/seatChoices.test.js`, through `js/seatChoiceCalls.js`)                                                                                                                                                                                                            |

`seatRules` cases name records by short ids; its Apex test makes up Ids for them in the order of
the case's ids, so every sort comes out the same, and writes the answer back in the case's ids.
A time with no division is keyed "null", as Apex writes it, so a case's division ids sort
before "null" (`d1`), as the made-up Ids do. Where it ties with a division's time on day, block
and division order, it goes after it, never ordered by an id's text (register 111). Ids reach the core in one form: the part hands over every id as it writes it (Salesforce: 18
characters), since the core matches ids by their exact text where Apex would also find a
15-character id's record (register 110). The rules Apex reads records for (Assign's preview, the
double-booked places, Clear's earlier schedules, a linked choice's gesture) are held by their own
test, `ElectiveSeatReadCasesTest`: each rule's pure part is given what its reads would give, in
memory (register 116). The rules that still need the run's records (Assign's over-the-seats
refusal, a seat's offered-then check, the fingerprint's hash, the words for a day that can't be
read) stay in Apex for now.

`setTimes` cases carry `from`: the Apex test whose camp and answer the case is, or "Read from" and
the Apex that was read where no test holds it. Today's Apex passes the clash cases as the shared
examples they are made from; the others are not run against it yet (register 175).

## A seat case

`cases/seats/<file>.json` holds the elective seat solver's cases (`c/electiveEngine` assignSeats,
ADR 0016): which camper sits in which offering at each elective time. The solver lives in
JavaScript, not Apex, so its cases are held as the week cases are, by its own Jest runner and the
Rust door, rather than as a rules area below (the pure Apex seat rules are one, `seatRules`).

```json
{ "id": "ported-001", "from": ["ported.test.js › the test that ran it"],
  "input": { "campers": [ … ], "times": [ … ], "offerings": [ … ], "choices": [ … ],
             "attendance": { … }, "locks": [ … ], "linkedChoices": [ … ], "linkedChoiceTimes": [ … ] },
  "seats": { "ok": true, "seats": [ … ], "dropped": [ … ] } }
```

A made-up case with linked choices also holds `linkedGiven`: what the engine says became of them,
ids and no words (ELECT-6.9; `electiveEngine.js` linkedGiven, the door's `linkedGiven`).

`input` is assignSeats's own input, already neutral (its shape is in `electiveEngine.js`); `seats`
is its whole answer. Every id in `input` is text: the Rust door refuses a number, true or false where
an id goes (`idNotText`), as GEN-1.13 holds the week engine to, and a camper, time, offering, lock or
linked choice without its ids (`requestMissing`).

`harvest/makeSeats.js` makes `cases/seats/<test file>.json` from a harvest of the elective engine's
tests ("Making the cases", below).

CI checks them in the LWC Jest job (`__tests__/seats.test.js`) and through the Rust door's
`assignSeats` and `linkedGiven` (`core/engine/src/bin/rulebook.rs`). Make them again only when the solver's behaviour
is meant to change.

## What is compared, byte for byte

Both sides are written as JSON with every object's keys sorted (by character code) and no spaces,
and the two strings must be equal (`js/canonical.js`). Sorting the keys means an engine doesn't
have to produce them in JavaScript's order; everything else, including the order of every list
and every word of every sentence, must match.

## Ids and ties

Every record has a short made-up id (`g1`, `swim`, `b0`, `a0001`), with one exception below. Ids
reach the week in two ways, and a port must match both:

- **Order.** The engine breaks ties by a record's sort order, then by its id compared character
  by character, never by locale (GEN-1.1). Compare ids by UTF-16 code unit (byte order for these
  ASCII ids).
- **Tie-break draws.** Each free cell's tie keys are drawn from a stream seeded by the text
  `programId|weekId|option|date|groupId|blockId` (FNV-1a hash, then mulberry32: `random.js`,
  `weekOptions.js` drawTieKeys). Renaming an id can therefore change the week, so the ids in a
  case are part of its input, never to be renamed.

- **Text.** Every id is text (or null where there is none): a record's `id`, the ids a request
  names (`groupId`, `blockId`, ...) and a link to another record (`location`, `activity`, ...).
  The Rust door refuses anything else (`idNotText`, GEN-1.13), so a number id can never be read
  one way by JavaScript (1 is not "1") and another by Rust; `__tests__/ids.test.js` holds the
  cases to it.

The adapter passes ids through unchanged and keeps every list in the order the case gives it.

**The exception:** an elective set's id is 15 characters (`a0000000000001E`). Today's JS engine
tells a set placed on the grid from one only noted by name by the Salesforce record-id shape
(`checks.js` PLACED_ELECTIVE: 15 or 18 letters and digits). The Rust engine takes "placed" as data
instead: a day's item marked `placed: true` (register 64). The case keeps the shape, and the Rust
runner (`core/engine/src/bin/rulebook.rs` with_placed) marks exactly the items the shape test
matches before asking, standing in for a platform's records.

Some engine tests write ids the Salesforce way (`a0A000000000050AAA`). Making the cases renames
them (`harvest/make.js` renamedIds), in their own order. 11 of those 15 cases build the same
week with the new ids; the 4 from `swap.test.js` build a different one, because the ids seed the
draws, so their week is the one the renamed camp builds.

## The adapter for today's engine

`js/adapter.js` `engineInput(camp)` gives a field its Salesforce name (`division` becomes
`Division__c`, with the package's prefix when there is one; `offTimes` becomes
`OffTimes__r`; a record held in a field gives both `StaffMember__c` and `StaffMember__r`), and
builds the camp's words from `campWords`. Nothing else changes.

## Making the cases

The cases are a picture of the engine as it stands (the characterization tests of
`working-with-legacy-code`): they were not written by hand, and are never edited by hand.
`npm run rulebook:regenerate` makes every derived file again in the right order, in a temporary
copy, and shows what would change; `-- --write` then writes exactly that (the recipe is
`skills/change-a-scheduling-rule`). What its steps do:

1. `harvest` runs the engine's own tests (all but `performance.test.js`, whose camps are too big to
   keep) with a stand-in engine that writes down the first week each test builds, and every week
   built as a test file loads.
2. `make` adds the seeded camps: the desktop comparison's 100 shared camps CI builds plus 234 and
   343 (the two known to fall short of the desktop), and the property test's first 20 random camps
   plus 775. Camps 166 and 93 (`repairCamps.js`) come from `ported.test.js`. It turns each into
   the neutral shape, builds it again from that shape alone, and keeps it only if the week is the
   same; the same camp twice is one case citing both tests. Record ids some tests write the
   Salesforce way (`a0A000000000050AAA`) become short ones (`a0001`), numbered in their own order so
   ties break the same way. Four weeks built while a test steered the engine through a test hook
   are left out (listed in `make.js`). Then it writes `cases/week/`.
3. `synthetic` writes `cases/week/synthetic.json`: made-up camps (`harvest/makeSynthetic.js`) for
   paths no engine test's camp reaches: a short week whose minimums the camp lowered, a season
   that numbers its days, and so many Open cells that the notes kept with the week are trimmed.
4. `steps`, `why`, `progress`, `work` and `runs` are made from the week cases; `patterns`,
   `learnedScreen` (also `headings.rs`), `learned`, `letters` (`letters.rs`, which follows the Node's Unicode version and is never written), `setTimes`, `seatChoices` and `seats`
   (its own harvest of the elective engine's tests, `harvest/seatsSpy.js`) stand alone; `apex` writes
   the rules areas' cases into their Apex tests. Each is `npm run rulebook:<name>`; run one alone
   only to debug it (the week's `make` and the seats need `RULEBOOK_HARVEST_OUT` to be an empty
   folder each, which the command makes).

`cases/seats/synthetic.json` is always written: made-up camps for paths no test reaches (an
offering matched by its own id, a rank of 0, sets sharing a period, a choice listed twice, a
linked choice with no key or name, a rank of 1500, a camper in no bunk given one division's copy) and 60 random camps of up to 80 campers
(`randomElectiveCamp`, seeds 1001-1060). Each case must give the answer recorded from its JSON
alone, or the make fails.

Make them again only when the engine's behaviour is meant to change, and say which cases changed
and why in the pull request.
