# The core in Rust

The part of Shoresh kept once for every place a camp keeps its records (the conversion plan's
"The folders"; `docs/conversion/core.md`). The plan draws it as `core/` inside a top folder named for the product; the repository
itself is that top folder, so here it is `core/`. Today it holds the week engine and the first rules
area, elective seats. How it is to be written is Greg's convention
(`docs/conversion/convention.md`, 2026-12-21): typed core, parse once, split by what the code does and simpler as it moves, proven identical to
the old engine.

| Path                                                                                                  | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rust-toolchain.toml`                                                                                 | The one Rust every machine builds with (1.100.1, with the WebAssembly target)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `Cargo.toml`                                                                                          | The workspace and its lints: no `unsafe` (one exception, below), no `unwrap`, `expect`, `panic!` or indexing outside tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `engine/src/door.rs`                                                                                  | The one door: a request in JSON, an answer or a failure back (`docs/conversion/core-shape.md`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `engine/src/cell.rs`, `at_camp.rs`                                                                    | What is ported so far: what a grid cell holds, and whether a group is at camp (GEN-2.6)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `engine/src/setup.rs`, `check_inputs.rs`, `read.rs`                                                   | Protocol step 1, read and check setup (`setup.js`, `checkInputs.js`, step 1 of `engine.js`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `engine/src/random.rs`, `grid.rs`, `week_rules.rs`, `kept.rs`, `sameness.rs`, `week_state/`           | What later steps stand on: the seeded draws, a row's cells, the rules by name, what a build keeps, settings order (GEN-9.10) and the build's ledgers (`week_state/`, typed; see "Handoff")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `engine/src/week_fixed.rs`, `week_options/`                                                           | Protocol step 2, lay down what's fixed (`weekFixed.js`): each kept item is read once into an `Item`; and step 3, each cell's options (`weekOptions.js`); `week_options/` is typed and split by job, see "Handoff"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `engine/src/week_place/`                                                                              | Protocol steps 4-6, place by priority, then top up (`weekPlace.js`); typed and split by job, see "Handoff"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `engine/src/week_repair/`                                                                             | Protocol step 8, part 1 (8.1-8.8): the desktop's three repairs and their work budgets (`weekRepair.js`); typed and split by job, see "Handoff"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `engine/src/week_never_blank.rs`                                                                      | Protocol step 7, never blank (`weekNeverBlank.js`); typed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `engine/src/checks/`, `words.rs`, `terms.rs`, `measure.rs`, `notes.rs`, `why.rs`                      | Protocol step 9, write the why: the finished week checked, said in the camp's words, measured, and its notes (`checks.js`, `words.js`, `measure.js`, `notes.js`). The checks are typed and split by what each part does (convention points 1, 10); see "Handoff"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `engine/src/week_search/`                                                                             | Protocol step 8, part 2 (8.10-8.18): the exact search a day at a time, and why each cell still Open is Open (`weekSearch.js`); typed and split by job, see "Handoff"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `engine/src/week_run.rs`, `week_floor/`, `week_written.rs`                                            | Step 8's floor (8.19-8.23, `weekFloor.js`): a Generate's run of builds and the work they share, the builds weighed against each other and the imported week, and any build written out as a week (`engine.js` writeDays); `week_ties.rs`, the last tie-breaks on the week kept (8.33-8.34, `weekTies.js`); typed and split by job, see "Handoff"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `engine/src/week_across/`                                                                             | Protocol step 8, moves between days and the last resort (8.24-8.32), run from the search (`weekAcross.js`); typed and split by job, see "Handoff"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `engine/src/week.rs`                                                                                  | A whole Generate (`engine.js` generateWeek): step 1, every build, the floor and step 9, answered as the week cases hold it, with the run's rule checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `engine/src/progress.rs`                                                                              | What the build tells the screen at each pause: the bar and what it is doing now (`progress.js`, `engine.js` generateWeekSteps)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `engine/src/camp_words.rs`, `lock_gate.rs`, `learned.rs`, `sha256.rs`, `seat_rules/`, `seat_saves.rs` | Rules areas ported from Apex (step 4): the camp's words read and saved (`CampLabels`, `CampWordRules`, `CampWordsSeen`), the one lock gate (`LockGate`, LOCK-4.13), and learned answers' rules (`LearnedChoices`, `LearnedAnswers.forgetPattern`, `ImportAnswers.keyOf` and `rememberEach`, `SetupGuessValues`; MEMO-2.1, 4.4, 4.5, 8.1) with the SHA-256 Apex keys them by; `seat_rules/`: the pure elective seat rules (`ElectiveSeatCounts`, `ElectiveSeatTally.freeSeats`, `ElectiveTimes`, `ElectiveOpenness`; ELECT-4.1, 4.4, 4.10, 4.11, 5.14); `seat_saves.rs`: Assign seats' save checks (`ElectiveLinkedSeats`, `ElectiveSeatDifference` with `Seen`; ELECT-4.12, CORE-6.22); `seat_rules/`: the seat rules Apex reads records for, from what it read (`AssignSeatsChange`, `ElectivePlaceOthers`, `ElectivePlaceClashes`, `ElectiveClearEarlier`, `LinkedChoiceChecks` with `LinkedChoiceDivisionChecks`; API-1.106, ELECT-5.13, 5.15, 2.12, 4.12) |
| `engine/src/seats/`, `min_cost.rs`                                                                    | A rules area ported from JavaScript (step 4): elective seats, who sits in which offering at each elective time, with its min-cost matching (`electiveEngine.js` assignSeats, `minCostAssign.js`); typed and split by job, see "Handoff"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `engine/src/patterns/`, `letters.rs`                                                                  | The patterns in a camp's remembered answers (step 4, from JavaScript: `c/patterns` templatesOf, patternsOf, with `c/importEngine` similarity; MEMO-3.1 to 3.4, 4.1, 4.5) and what they suggest on an import's questions (suggestionsFor, builtInSuggestion, autoAnswersFor, withLearning, whose, fromAnswers; MEMO-3.3, 5.1, 6.5, 6.9 to 6.11), with JavaScript's letters and numbers (`\p{L}`, `\p{N}`) and a camp word's accent folds as tables                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `engine/src/learned_screen/`, `headings.rs`                                                           | "What Shoresh has learned" in camp words (step 4, from JavaScript: `c/learned` kinds.js describe, view.js, builtIn.js, history.js historyLines; MEMO-6.7, 6.8, 7.2, 7.5, 7.6), with the list screens' column headings as a table written from `c/lists`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `engine/src/set_times/`                                                                               | A rules area ported from Apex (step 4): what setup puts in a new week and a new special day (fixed activities, recurring activities, elective sets with a time) and the first set times that can't both happen (`BlankWeek`, `SpecialDaySeed`, `SetTimeClashes`; CORE-3.5 to 3.7, CLOSE-4.1 to 4.4, ELECT-7.1 to 7.5, SPECIAL-2.1); typed, see its `mod.rs`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `engine/src/js.rs`                                                                                    | What the port keeps of JavaScript's own rules: truthy values, `String(value)`, text by code unit, a `Map`'s order                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `engine/src/canonical.rs`                                                                             | JSON written exactly as JavaScript writes it, keys sorted: the bytes the rulebook compares                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `engine/src/order.rs`                                                                                 | Every list put in order: one sort for them all, where Rust's own is compiled again for each and was a fifth of the WebAssembly                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `engine/src/steps.rs`, `bin/rulebook.rs`                                                              | What a Generate went through, written down as the cases hold it, and the shared rulebook (`rulebook/`) run against this engine                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `engine/src/wasm.rs`                                                                                  | The WebAssembly exports                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

## Ported so far

| Rulebook file    | Status                                                                                                                                                                                                                       |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cells.json`     | Ported: all pass                                                                                                                                                                                                             |
| `atCamp.json`    | Ported: all pass                                                                                                                                                                                                             |
| `week/*.json`    | Ported: all pass, each with its run's rule checks (`work.json`)                                                                                                                                                              |
| `steps/*.json`   | Every step ported: step 1, steps 2, 3, 4-6, 8.1-8.8, 7 and 8.10-8.18 of every build a Generate makes (the first, the strict one, GEN-8.4, and the one from the imported week, GEN-8.21), and the floor (8.19-8.23): all pass |
| `seats/*.json`   | Ported: all pass, the elective seat solver through the door's `assignSeats` and `linkedGiven`                                                                                                                                |
| `progress.json`  | Ported: all pass, each Generate's points told to the screen                                                                                                                                                                  |
| `runs.json`      | Ported: all pass, whole Generates at chosen amounts of work                                                                                                                                                                  |
| `why/*.json`     | Step 9 ported: all pass                                                                                                                                                                                                      |
| `campWords/`     | Rules area from Apex: all pass (door calls `campWords`, `englishWords`, `campWordsSave`)                                                                                                                                     |
| `seatRules/`     | Rules area from Apex: all pass (door calls `seatLimit`, `electiveTimes`, `seatCounts`, `linkedSeats`, `seatsSeen`, `seatDifference`, `seatChange`, `othersAt`, `placeClashes`, `clearEarlier`, `linkedChoiceEdit`)           |
| `locks/`         | Rules area from Apex: all pass (door call `lockGate`)                                                                                                                                                                        |
| `learned/`       | Rules area from Apex: all pass (door calls `learnedAllows`, `forgetPattern`, `answerKey`, `answersRemember`, `guessOf`, `guessOften`, `guessWho`, `guessTarget`, `guessPeriods`, `keyPart`)                                  |
| `patterns/`      | Rules area from JavaScript: all pass (door calls `patternTemplates`, `patterns`, `patternSuggestions`, `builtInSuggestion`, `autoAnswers`, `withLearning`, `whose`, `fromAnswers`, `staleAuto`, `autoAppliedIn`)             |
| `learnedScreen/` | Rules area from JavaScript: all pass (door calls `learnedDescribe`, `learnedRow`, `learnedPatternRows`, `learnedBuiltIn`, `learnedMatches`, `learnedIsAnswer`, `learnedHistory`)                                             |
| `setTimes/`      | Rules area from Apex: all pass (door calls `startWeek`, `startSpecialDay`, `setTimeClash`); some of them not yet run against today's Apex (register 175)                                                                     |
| `seatChoices/`   | Rules area from JavaScript: all pass (door calls `assignSeats` and `linkedGiven`, asked with `saved`)                                                                                                                        |

Every protocol step is ported: every step case in `steps/` and `why/` passes.
One door call, `steps`, answers every step of a camp's Generate from one run (step 1, each
build's steps 2 to 8.10-8.18, the floor), and `writeWhy` answers step 9; a ported step is listed in
`rulebook/ported-steps.json` and the runner's `STEP_CALLS`. One door call, `generate`, runs a
whole Generate and answers what `generateWeek` answers: every week case passes byte for byte,
and the run's rule checks match `work.json`. Every id a call takes arrives as text, or the
request is refused (`idNotText`, GEN-1.13). A third, `progress`, answers what that Generate tells the screen as it builds, pause by pause:
the bar's share for each step, GEN-8.22's halves, and what the build is doing now
(`progress.rs`); every progress case passes.

## Known differences from JavaScript

This section describes today's reading of requests. The convention (`docs/conversion/convention.md`, points 1 and 2)
moves the engine to typed values, step by step, with answers unchanged; `js.rs` and `serde_json` here are
transitional (point 6: no shipped serde unless measured).

The door's `assignSeats` reads its input more strictly than `electiveEngine.js`, which takes
whatever it is given: an id that isn't text (`idNotText`), a camper, time, offering, lock or linked
choice without its ids, a text field (`key`, `name`, `date`, `rankKind`) or a number field
(`seats`, `minimum`, `rank`, `blockOrder`, `divisionOrder`) holding anything but its kind or null,
or a list of records (`campers`, `times`, ...) holding anything but records (`requestMissing`) is
refused. JavaScript
would tell a missing id from a null one and read text where a number goes; no screen sends either.

Reading a request's JSON (serde_json with `float_roundtrip`), two kinds of number read
differently from JavaScript's `JSON.parse`. Neither reaches a real camp:

- A whole number above 2^53 stays exact here; JavaScript rounds it to the nearest double. A
  setup never holds one.
- A number too big for a double (`1e400`) is refused here; JavaScript reads it as Infinity. A camp
  file written by `JSON.stringify` never holds one (it writes Infinity as null).

## WebAssembly

Plain `wasm32-unknown-unknown`, no wasm-bindgen. The `.wasm` file imports nothing, so a
Salesforce screen (a static resource of type `application/wasm`, fetched by one doorway
component) and a Cloudflare Worker both start it with `WebAssembly.instantiate(bytes, {})`, with
no generated JavaScript to ship, keep in step, or load as a module under Lightning Web Security.
Text crosses as UTF-8 in the module's memory: `input(len)` gives where to write a request,
`answer(len)` answers it and gives the answer's length, `output()` gives where the answer is
(`scripts/engine-wasm-check.mjs` does exactly this, with the cell and at-camp cases, every rules
area's case, every seat case, and one whole week case, a Generate that builds again from the imported week). Every failure is an answer
(`{"failure":{"kind":"refused",...}}`), never a trap. Still, a doorway component must not trust an
instance after a trap (the build aborts on a panic, which leaves the instance broken) or after
`input()` gives 0 (no room): it starts a fresh instance from the same bytes and asks once more,
as `scripts/engine-wasm-check.mjs` does and tests. The only `unsafe` is the `no_mangle` on these
three exports (it is unsafe only because two exports of one name would clash).

**`--features live`** builds the copy a browser page uses. It answers the same, byte for byte, and also
says how a Generate is going while it runs, through two imports the page gives it: `screen.at(part)`,
which gives back whether to say what it is doing too, and `screen.now(ptr, len)`, that line as JSON. Only
the page uses it (`cloudflare/page/live-core.ts`); every other place keeps the copy that imports nothing.

## Running it

CI runs everything (`docs/ci-setup.md`, "The Rust core on macOS, Windows and Linux"). On the
shared Mac, `source ~/.profile` first, and every cargo build with `-j 2`:

```sh
cd core
cargo fmt --check
cargo clippy -j 2 --all-targets -- -D warnings
cargo test -j 2
cargo run -j 2 -p engine --bin rulebook
cargo build -j 2 --release --lib -p engine --target wasm32-unknown-unknown
node ../scripts/engine-wasm-check.mjs target/wasm32-unknown-unknown/release/engine.wasm
```

A `.wasm` that is published (the open trial, `cloudflare/README.md`) is built with `./build-wasm.sh` instead of
the `cargo build` line above: the same build, with the builder's own folders written as `/core`, `/cargo` and
`/rustc`, so the file names no one's computer. The trial's build refuses a core that does.

The long proofs (the rules every week keeps, on thousands of fresh seeds, and deliberate mistakes
that the tests must catch) need not queue for the Mac: `gh workflow run engine-proof.yml` runs them in
parallel on GitHub's Linux runners (`scripts/engine-proof.sh`, `skills/engine-proof/SKILL.md`).

## Handoff

For a new engineer or agent. The rules for how the core is written are in
`docs/conversion/convention.md`.

**Architecture.** Platform input → adapter (reads values the old JavaScript way) → parse once into
typed values → typed engine → typed results and domain errors → output adapter. The engine holds no
platform code; screens reach it through one doorway module; the Rust is compiled to plain
WebAssembly (see "WebAssembly" above). The passes follow `docs/engine/protocol.md`.

**Contracts.** The one shape for records, failures and wording: `docs/conversion/core-shape.md`.
The shared rulebook (`rulebook/`, `rulebook/README.md`): every engine must pass it byte for byte.
The door's calls and refusal codes: `core-shape.md` section 2 and `engine/src/door.rs`.

**Checks and how to run each** (from `core/`, `source ~/.profile` first on the shared Mac, every
cargo build with `-j 2`; CI runs all of them, `docs/ci-setup.md`):

| Check                                          | Command                                          |
| ---------------------------------------------- | ------------------------------------------------ |
| Format                                         | `cargo fmt --check`                              |
| Lints (no unwrap, expect, panic, indexing)     | `cargo clippy -j 2 --all-targets -- -D warnings` |
| Unit tests                                     | `cargo test -j 2`                                |
| Rulebook                                       | `cargo run -j 2 -p engine --bin rulebook`        |
| WebAssembly build and check                    | the two last commands under "Running it"         |
| Repo lint (before every push)                  | `npm run lint`                                   |
| TypeScript on the screens (convention point 8) | not yet in place; arrives with its own change    |

| Checks, the core's own random weeks and invariants (convention point 5) | `cargo test -j 2 -p engine --lib checks::` (`DIFF_SEEDS=30000` and `--release` for a long run) |
| Checks benchmark (point 7) | `cargo test -j 2 --release -p engine --test checks_bench -- --ignored --nocapture` |
| Patterns, the core's own random asks and invariants (convention point 5) | `cargo test -j 2 -p engine --lib patterns::` (`DIFF_SEEDS=30000` and `--release` for a long run) |
| Patterns benchmark (point 7) | `cargo test -j 2 --release -p engine --test patterns_bench -- --ignored --nocapture` |
| Seat rules differential, old against typed | `cargo test -j 2 -p engine --lib seat_rules::` (`DIFF_SEEDS=30000`, `DIFF_FROM` for the first seed) |
| Seat rules benchmark | `cargo test -j 2 --release -p engine --test seat_rules_bench -- --ignored --nocapture` |
| Elective seats, random camps and invariants | `cargo test -j 2 -p engine --lib seats::` (`DIFF_SEEDS`, 20,000 by default; `DIFF_FROM`) |
| Elective seats benchmark | `cargo test -j 2 --release -p engine --test seats_bench -- --ignored --nocapture` |
| Campers' choices differential, JavaScript against the WebAssembly | `npx sfdx-lwc-jest -- --config jest.differential.config.js --maxWorkers=2 seatChoices` (`DIFF_CHOICES_SEEDS`, 3,000 by default; `DIFF_CHOICES_FROM`; build the WebAssembly first) |
| Learned screen, the core's own random requests and invariants | `cargo test -j 2 -p engine --lib learned_screen::` (`DIFF_SEEDS`, `DIFF_FROM`) |
| Learned screen differential, JavaScript against the WebAssembly | `npx sfdx-lwc-jest -- --config jest.differential.config.js --maxWorkers=2 learned-screen` (`DIFF_LEARNED_SEEDS`, 5,000 by default; `DIFF_LEARNED_FROM`; build the WebAssembly first) |
| Learned screen benchmark | `cargo test -j 2 --release -p engine --test learned_bench -- --ignored --nocapture` |
| Set times differential, the core against a reading of today's Apex | `cargo test -j 2 -p engine --lib set_times::` (`DIFF_SEEDS`, 4,000 by default; `DIFF_FROM`) |
| Set times benchmark | `cargo test -j 2 --release -p engine --test set_times_bench -- --ignored --nocapture` |
| Week builder on random camps, held to the rules | `cargo test -j 2 -p engine --lib week_invariants` (`DIFF_SEEDS`, `DIFF_FROM`; `DIFF_FULL=1` with `--release` adds the largest recorded weeks) |
| Engine differential and benchmark, JavaScript against Rust | `npm run test:engine:differential` (`rulebook/differential/README.md`) |

**Typed areas so far.** Each typed migration step kept the old code under `#[cfg(test)]` and asserted
old == new until the typed code had stood on its own. Where that is done (the learned screen, the
patterns, the elective seats and the week checks) the old copy is gone. What holds each area up now:
the recorded cases, today's JavaScript asked the same random requests as the typed code through
`rulebook/differential/` (learned screen: `learned-screen.test.js`; patterns: `patterns.test.js`, every
call; seats: `seats.test.js`; the week checks: `checks.test.js`, `writeWhy` against `checks.js` checkWeek on
the same arbitrary week), and the typed code's own random requests and checks that must always hold
(learned screen: `requests.rs`; patterns: `random.rs`; seats: `random.rs`; checks: `random.rs`). Set
times and seat rules keep their old Rust: their judge is Apex, which Jest can't run.

The week checks (protocol step 9, `engine/src/checks/`) were the first typed area. The edge reads once:
`day.rs` reads a day of the week (times in minutes as `Time`, the weekday, groups, items, each
group's cells), and `model.rs` reads the camp's model (`CheckModel::new`, which `why.rs`
`check_model` calls: the activities as `Act`, places from `check_inputs.rs` `places_by_id`,
divisions as `Division`, who is away, cells locked empty, other programs). Past the edge the
raw values are kept only where an answer writes them back (a date, a block's or group's id, an
activity's id). Then:

| File                                   | What it does                                                                                                          |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `placements.rs`                        | The week's placements (their kind a `Kind`) and the cells its filled count counts                                     |
| `context.rs`                           | Each placement's facts and each time block's occupants by place, worked out once (`Ctx`, `Mark`)                      |
| `limits.rs`                            | Rules a placement breaks on its own: weekly limit, once a day, who it is set up for, When it runs                     |
| `sharing.rs`                           | Rules a block shares: groups at once, one division, what a place fits, places crowded by electives                    |
| `busy.rs`                              | A group in two blocks whose times overlap                                                                             |
| `lines.rs`, `still.rs`, `day_words.rs` | The lines that aren't dots, what is still to place, how a day is said                                                 |
| `mod.rs`                               | `check_week`: the rules in give-way order, folded into each placement's dots, and everything found, typed (`Checked`) |
| `output.rs`                            | `Checked` written as JSON: the one place its lines, dots and counts get their names in an answer                      |
| `random.rs`                            | Tests only: seeded random weeks and the invariants of every answer (the old copy is gone: register row 210)           |

The results stay typed to that edge. The floor and a second build (`week_floor/`, `week_run.rs`)
and the measure (`measure.rs`) read `Checked`'s fields, a rule is a `Rule` (declared in the order
rules give way) and a week's notes are `Notes` (`notes.rs`); each is written as JSON once, last, so
a misspelled or missing field doesn't compile. The names in the JSON are held by the rulebook.

The checks raise no errors: a day that can't be read says so (`problem`) and is skipped, so
there is no error order to keep (convention point 3).

The patterns in a camp's remembered answers and what they suggest on an import's questions (`engine/src/patterns/`, MEMO-3 to 7, INGEST-3.10) (PRs #797, #802). The edge reads once. `requests.rs` reads each door ask (`fromAnswers`' supporters included), field by field in the old order, and refuses at the first wrong field. `answers.rs` reads each remembered row into `Answer`: question, text answer, saved time in integer milliseconds, imported, explicit, shape, who (`Who`), the day as text and as a short date. Its `raw` row is kept only for the door's examples, and is none for an answer the learned screen's replay builds in place. `cards.rs` reads each import question into `Card`, and borrows request objects keyed by question id as `ById`; JavaScript's `===` lives there too. `remember.rs` reads the answers to save into `Entry`. The rows, a card's id, an entry's key and answer, a shape and `learn.same` are kept raw, because an answer writes them back or compares them with `===`. Then:

| File                     | What it does                                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `keys.rs`, `names.rs`    | A question key's parts; name rules (a numbered name's stem, a meal, a list's mark, names alike as `Alike`) |
| `templates.rs`           | The patterns a question belongs to (`Family`)                                                              |
| `groups.rs`              | Every pattern the answers show, forgotten ones aside, with an index by key                                 |
| `evaluate.rs`            | A pattern's `Band`, what it still lacks (`Missing`), its shared shape                                      |
| `suggest.rs`             | Suggestions (`Suggestion`, `Source`) and the answers filled in on their own                                |
| `camp_words.rs`          | What Shoresh already knew: common camp names and their kind                                                |
| `remember.rs`            | What an import saves with its answers                                                                      |
| `wording.rs`, `dates.rs` | Whose answers, which and when, as a card words them, from typed answers; `Date.parse` and the short date   |
| `output.rs`              | The typed results written as the answer's JSON                                                             |
| `mod.rs`                 | `patterns_of` (typed answers in, typed patterns out; no JSON) and the module's exports                     |
| `random.rs`              | Tests only: seeded random asks, invariants, rule-reach and request-error-order tests                       |

Request errors keep the order the old code had: each ask's fields are read in turn, and the first one of the wrong kind is refused. A test covers every pair of neighbouring fields.

Seat rules (convention points 1, 5, 10; PR #794): `engine/src/seat_rules/` replaces `seat_rules.rs` and `seat_reads.rs`. There is one file per door call:

| File         | Door call          |
| ------------ | ------------------ |
| `limit.rs`   | `seatLimit`        |
| `times.rs`   | `electiveTimes`    |
| `counts.rs`  | `seatCounts`       |
| `change.rs`  | `seatChange`       |
| `others.rs`  | `othersAt`         |
| `clashes.rs` | `placeClashes`     |
| `earlier.rs` | `clearEarlier`     |
| `linked.rs`  | `linkedChoiceEdit` |

`fields.rs` is the edge: the JS-compatible field readers, shared with `seat_saves.rs`. Each call reads its request once into typed values, applies its rule, then writes its answer. `linked.rs` keeps each field's read as its own `Result` and raises them in the old order.

Tests only:

- `reference.rs`: the old code, word for word.
- `differential.rs`: old against new, byte for byte, on every recorded seat-rule case plus seeded random requests. It fails unless every rule and refusal is reached.
- `error_order.rs`: one test per neighbouring pair of error sources.

Elective seats (typed, convention points 1, 3, 5, 7, 10; PR #821): `engine/src/seats/` replaces `seats.rs`.

| File                          | What it does                                                                                                                                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mod.rs`                      | The door, and the order of the work                                                                                                                                                                                |
| `read.rs`                     | The edge: the request read once into typed rows that borrow its text, refused at its first wrong field                                                                                                             |
| `camp.rs`                     | The run's campers and times in order, and what each time holds                                                                                                                                                     |
| `choices.rs`                  | The best rank each camper gave each key and each linked choice, at each time                                                                                                                                       |
| `linked.rs`                   | Linked choices: which are sets here, over which periods, and who gets each                                                                                                                                         |
| `one_time.rs`                 | One time solved: placed, minimums to run, why a camper got what they didn't ask for                                                                                                                                |
| `output.rs`                   | The typed answer written as JSON                                                                                                                                                                                   |
| `random.rs`, `error_order.rs` | Tests only: seeded random camps with odd ids, failing unless every rule is reached, and the rules every answer keeps; which wrong field is named first. Today's JavaScript is compared in `rulebook/differential/` |

`min_cost.rs` takes a flat table of costs and whole seats. A time and an activity are matched as one text joined by a NUL (`linked.rs` `slot`), as the old code did, so ids that join alike still count as one. A caller sends each of a linked choice's periods once: one sent twice gives a camper two seats, counted as one.

Learned screen (typed, PR #795): core/engine/src/learned_screen/ replaces learned_screen.rs and learned_history.rs.

- The door's seven asks are in mod.rs.
- Inputs are read only by these readers: Spell::new (setup), Answer::read, StoredAnswer::read and Who::read (answers; `Who` is patterns::Who), Event::read (stored events). A pattern is not read from JSON: Pattern::of takes a group from patterns_of, evaluates it and borrows its answers (PR #802).
- describe.rs, families.rs, same_names.rs and values.rs hold the question families. answer_row.rs and pattern_row.rs build the rows. history/ holds events, the replay and lines.
- Parity: today's JavaScript (`c/learned`, `c/patterns`) answers the same random requests as this code, byte for byte, through the WebAssembly: `rulebook/differential/__tests__/learned-screen.test.js` (`DIFF_LEARNED_SEEDS`, default 5,000; `DIFF_LEARNED_FROM`). `learned_screen/requests.rs` holds this code's own random requests (`DIFF_SEEDS`, default 2,000; `DIFF_FROM`): they must reach every family, every kind of history line and every pattern band, and the invariants (the same answer twice, lines newest first, one line per question or pattern) hold. The requests where JavaScript stops with an error or reads another way on purpose (register 130) are answered by this code alone, and held by the exact-answer test `answers_where_javascript_stops_or_reads_its_own_objects` and those invariants.
- Benchmark: cargo test -j 2 --release -p engine --test learned_bench -- --ignored --nocapture.

Week builder's shared state (typed, convention points 1, 5, 10; PR #803): `engine/src/week_state/` replaces `week_state.rs`. The text keys (`group|day|block` and the like) are now small ids; the other `week_*` files use them, and every step is now typed and split by job.

| File            | What it does                                                                       |
| --------------- | ---------------------------------------------------------------------------------- |
| `ids.rs`        | The small `Copy` ids                                                               |
| `board/read.rs` | Reads a model onto the board, giving each id once                                  |
| `board/mod.rs`  | What the steps ask of the board, and the camp's own ids for output, order and ties |
| `ledger.rs`     | Ledgers that keep a JavaScript `Map`'s order                                       |
| `joined.rs`     | One number for a pair of ids, and back                                             |
| `mod.rs`        | Place and unplace                                                                  |

Tests only: `week_invariants.rs` holds every week it builds to the rules (`week_invariants/rules.rs`): no limit broken, nothing the director set doubled or moved, the same camp the same week, placing undone exactly, a reason for every Open cell. Its camps' ids are put right first (`apart.rs`), since the door refuses the others (GEN-1.14); one test checks the door refuses exactly those. It builds random camps, half small and half wider (up to 6 groups, 8 activities, 4 blocks), camps for the floor (`floors.rs`), tight camps of long activities (`tangled.rs`) and every recorded week; three small camps are also built at every work limit. Camps that once caught a mistake are run cases of the rulebook (`runs.json`), their ids put right. What a week's answer is, rather than whether it keeps the rules, is the rulebook's: the week, step, progress and run cases.

Week search (typed, convention points 1, 5, 7, 10; PR #806): `engine/src/week_search/` replaces `week_search.rs`.

| File        | What it does                                                                                                                            |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `mod.rs`    | The door: the search's budgets and findings, `start_search`, `out_of_work`                                                              |
| `days.rs`   | Goes day by day: fill, prove or give up; then the minimums pass; records and tells each change                                          |
| `solver.rs` | The exact search of a set of a day's cells. One search whose place, undo, cache and best-so-far share their state, so it stays one file |
| `bounds.rs` | The most more cells the undecided ones could fill, so the solver can drop a branch                                                      |
| `flow.rs`   | The flow from groups to activities to places, used by `bounds.rs` and `proofs.rs`                                                       |
| `proofs.rs` | Proves a day full without searching it                                                                                                  |
| `open.rs`   | Why a cell stays Open                                                                                                                   |
| `output.rs` | The answers as JSON                                                                                                                     |

Week repairs (typed, convention points 1, 5, 7, 10; PR #808): `engine/src/week_repair/` replaces `week_repair.rs`.

| File           | What it does                                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------------------------------- |
| `mod.rs`       | The door: the budgets and trades, `start_repairs`, `run_repairs`, and the cells and ranking all three repairs use |
| `reshuffle.rs` | Repair 1: fill an empty cell, or lift one placement and refill it                                                 |
| `minimums.rs`  | Repair 2: each group short of a minimum, chain by chain, and the trades to say                                    |
| `raise.rs`     | One more session by an ejection chain, used by repairs 2 and 3                                                    |
| `move_in.rs`   | Repair 3: move a blocking session in, refill its cell, tell the screen                                            |
| `chain.rs`     | A chain's steps, what it may move, and undoing it                                                                 |

Week moves between days (typed, convention points 1, 5, 7, 10; PR #810): `engine/src/week_across/` replaces `week_across.rs`.

| File        | What it does                                                               |
| ----------- | -------------------------------------------------------------------------- |
| `mod.rs`    | The door: the pass over groups and activities; puts a kept chain in        |
| `chain.rs`  | A chain being tried: its steps, what it still owes, its work, the way back |
| `moves.rs`  | Every way a chain can go on                                                |
| `weigh.rs`  | Whether a chain is kept, and which of two is better                        |
| `trades.rs` | The cells the last resort left Open                                        |
| `told.rs`   | What the screen is told                                                    |

Each cell's options (typed, convention points 1, 5, 7, 10; PR #812): `engine/src/week_options/` replaces `week_options.rs`.

| File                  | What it does                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------ |
| `mod.rs`              | The door: what the other steps may ask                                                     |
| `fillable.rs`         | Which of a group's overlapping cells are the ones to fill (GEN-3.10)                       |
| `check.rs`            | Whether an activity may start in a cell, and the first thing that keeps it out (`Blocker`) |
| `held.rs`             | What a group already has at a time                                                         |
| `early.rs`            | Early-in-the-week goals (GEN-3.12, 3.13)                                                   |
| `shortfall.rs`        | How far groups are from their weekly minimums; `short_counts` where the counts are enough  |
| `ties.rs`, `walks.rs` | What breaks a tie: the draws (GEN-3.11), walks between areas of camp (GEN-4.6)             |

Week placement (typed, convention points 1, 5, 7, 10; PR #813): `engine/src/week_place/` replaces `week_place.rs`.

| File          | What it does                                                                             |
| ------------- | ---------------------------------------------------------------------------------------- |
| `mod.rs`      | The door: the high and low rounds, and what makes an activity suit a cell best (`Suits`) |
| `spans.rs`    | Multi-block activities first (GEN-4.2, 4.3)                                              |
| `scarce.rs`   | Scarce activities in a tight week, period by period (GEN-4.4)                            |
| `matching.rs` | One period's matching of groups to seats                                                 |
| `cells.rs`    | Every cell still empty (GEN-4.5, 4.6, 6.1, 6.2)                                          |

The floor (typed, convention points 1, 5, 7, 10; PR #823): `engine/src/week_floor/` replaces `week_floor.rs`.

| File                     | What it does                                                               |
| ------------------------ | -------------------------------------------------------------------------- |
| `week_floor/mod.rs`      | GEN-8.19 to 8.23: runs the builds, weighs them and says what it found      |
| `week_floor/imported.rs` | The imported week's frame and count                                        |
| `week_floor/seed.rs`     | The week the second build starts from                                      |
| `week_written.rs`        | Writes any build out as a week                                             |
| `week_run.rs`            | One build, top to bottom, and a Generate's run of builds                   |
| `steps.rs`               | What a Generate went through, written down as the rulebook's cases hold it |
| `progress.rs`            | What the screen is told                                                    |
| `sameness.rs`            | The activities in settings order                                           |

Its random camps are `week_invariants/floors.rs`; for more of them: `FLOOR_FROM=100000 FLOOR_SEEDS=100000 cargo test --release -j 2 -p engine --lib floors:: -- --test-threads=2`. Every step of the week builder is now typed, and its old code is gone.
