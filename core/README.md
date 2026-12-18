# The core in Rust

The part of Shoresh kept once for every place a camp keeps its records (the conversion plan's
"The folders"; `docs/conversion/core.md`). The plan draws it as `core/` inside a top folder named for the product; the repository
itself is that top folder, so here it is `core/`. Today it holds the week engine and the first rules
area, elective seats.

| Path                                                                                          | What it holds                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rust-toolchain.toml`                                                                         | The one Rust every machine builds with (1.100.1, with the WebAssembly target)                                                                                                                                                                                                                                                                                               |
| `Cargo.toml`                                                                                  | The workspace and its lints: no `unsafe` (one exception, below), no `unwrap`, `expect`, `panic!` or indexing outside tests                                                                                                                                                                                                                                                  |
| `engine/src/door.rs`                                                                          | The one door: a request in JSON, an answer or a failure back (`docs/conversion/core-shape.md`)                                                                                                                                                                                                                                                                              |
| `engine/src/cell.rs`, `at_camp.rs`                                                            | What is ported so far: what a grid cell holds, and whether a group is at camp (GEN-2.6)                                                                                                                                                                                                                                                                                     |
| `engine/src/setup.rs`, `check_inputs.rs`, `read.rs`                                           | Protocol step 1, read and check setup (`setup.js`, `checkInputs.js`, step 1 of `engine.js`)                                                                                                                                                                                                                                                                                 |
| `engine/src/random.rs`, `grid.rs`, `week_rules.rs`, `kept.rs`, `sameness.rs`, `week_state.rs` | What later steps stand on: the seeded draws, a row's cells, the rules by name, what a build keeps, settings order (GEN-9.10) and the build's ledgers                                                                                                                                                                                                                        |
| `engine/src/week_fixed.rs`, `week_options.rs`, `steps.rs`                                     | Protocol step 2, lay down what's fixed (`weekFixed.js`), and step 3, each cell's options (`weekOptions.js`), with the ledgers the step cases hold after each                                                                                                                                                                                                                |
| `engine/src/week_place.rs`                                                                    | Protocol steps 4-6, place by priority, then top up (`weekPlace.js`)                                                                                                                                                                                                                                                                                                         |
| `engine/src/week_repair.rs`                                                                   | Protocol step 8, part 1 (8.1-8.8): the desktop's three repairs and their work budgets (`weekRepair.js`)                                                                                                                                                                                                                                                                     |
| `engine/src/week_never_blank.rs`                                                              | Protocol step 7, never blank (`weekNeverBlank.js`)                                                                                                                                                                                                                                                                                                                          |
| `engine/src/checks.rs`, `words.rs`, `terms.rs`, `measure.rs`, `notes.rs`, `why.rs`            | Protocol step 9, write the why: the finished week checked, said in the camp's words, measured, and its notes (`checks.js`, `words.js`, `measure.js`, `notes.js`)                                                                                                                                                                                                            |
| `engine/src/week_search.rs`                                                                   | Protocol step 8, part 2 (8.10-8.18): the exact search a day at a time, and why each cell still Open is Open (`weekSearch.js`)                                                                                                                                                                                                                                               |
| `engine/src/week_floor.rs`                                                                    | Step 8's floor (8.19-8.23, `weekFloor.js`): the imported week's count and frame, the seeded week, which build is kept, and the week written out (`engine.js` writeDays)                                                                                                                                                                                                     |
| `engine/src/week_across.rs`                                                                   | Protocol step 8, moves between days and the last resort (8.24-8.32), run from the search (`weekAcross.js`)                                                                                                                                                                                                                                                                  |
| `engine/src/week.rs`                                                                          | A whole Generate (`engine.js` generateWeek): step 1, every build, the floor and step 9, answered as the week cases hold it, with the run's rule checks                                                                                                                                                                                                                      |
| `engine/src/progress.rs`                                                                      | What the build tells the screen at each pause: the bar and what it is doing now (`progress.js`, `engine.js` generateWeekSteps)                                                                                                                                                                                                                                              |
| `engine/src/camp_words.rs`, `lock_gate.rs`, `learned.rs`, `sha256.rs`                         | Rules areas ported from Apex (step 4): the camp's words read and saved (`CampLabels`, `CampWordRules`, `CampWordsSeen`), the one lock gate (`LockGate`, LOCK-4.13), and learned answers' rules (`LearnedChoices`, `LearnedAnswers.forgetPattern`, `ImportAnswers.keyOf` and `rememberEach`, `SetupGuessValues`; MEMO-2.1, 4.4, 4.5, 8.1) with the SHA-256 Apex keys them by |
| `engine/src/patterns.rs`, `letters.rs`                                                        | The patterns in a camp's remembered answers (step 4, from JavaScript: `c/patterns` templatesOf, patternsOf, with `c/importEngine` similarity; MEMO-3.1 to 3.4, 4.1, 4.5), with JavaScript's letters and numbers (`\p{L}`, `\p{N}`) as a table                                                                                                                               |
| `engine/src/seats.rs`, `min_cost.rs`                                                          | A rules area ported from JavaScript (step 4): elective seats, who sits in which offering at each elective time, with its min-cost matching (`electiveEngine.js` assignSeats, `minCostAssign.js`)                                                                                                                                                                            |
| `engine/src/js.rs`                                                                            | What the port keeps of JavaScript's own rules: truthy values, `String(value)`, text by code unit, a `Map`'s order                                                                                                                                                                                                                                                           |
| `engine/src/canonical.rs`                                                                     | JSON written exactly as JavaScript writes it, keys sorted: the bytes the rulebook compares                                                                                                                                                                                                                                                                                  |
| `engine/src/bin/rulebook.rs`                                                                  | The shared rulebook (`rulebook/`) run against this engine                                                                                                                                                                                                                                                                                                                   |
| `engine/src/wasm.rs`                                                                          | The WebAssembly exports                                                                                                                                                                                                                                                                                                                                                     |

## Ported so far

| Rulebook file   | Status                                                                                                                                                                                                                                  |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cells.json`    | Ported: 8 of 8 pass                                                                                                                                                                                                                     |
| `atCamp.json`   | Ported: 10 of 10 pass                                                                                                                                                                                                                   |
| `week/*.json`   | Ported: 434 of 434 pass, each with its run's rule checks (`work.json`)                                                                                                                                                                  |
| `steps/*.json`  | Every step ported: step 1, steps 2, 3, 4-6, 8.1-8.8, 7 and 8.10-8.18 of every build a Generate makes (the first, the strict one, GEN-8.4, and the one from the imported week, GEN-8.21), and the floor (8.19-8.23): 3,622 of 3,622 pass |
| `seats/*.json`  | Ported: 597 of 597 pass, the elective seat solver through the door's `assignSeats`                                                                                                                                                      |
| `progress.json` | Ported: 434 of 434 pass, each Generate's points told to the screen                                                                                                                                                                      |
| `why/*.json`    | Step 9 ported: 434 of 434 pass                                                                                                                                                                                                          |
| `campWords/`    | Rules area from Apex: 30 of 30 pass (door calls `campWords`, `englishWords`, `campWordsSave`)                                                                                                                                           |
| `locks/`        | Rules area from Apex: 17 of 17 pass (door call `lockGate`)                                                                                                                                                                              |
| `learned/`      | Rules area from Apex: 83 of 83 pass (door calls `learnedAllows`, `forgetPattern`, `answerKey`, `answersRemember`, `guessOf`, `guessOften`, `guessWho`, `guessTarget`, `guessPeriods`, `keyPart`)                                        |
| `patterns/`     | Rules area from JavaScript: 143 of 143 pass (door calls `patternTemplates`, `patterns`)                                                                                                                                                 |

Every protocol step is ported: 4,056 step cases (3,622 in `steps/`, 434 in `why/`), all passing.
One door call, `steps`, answers every step of a camp's Generate from one run (step 1, each
build's steps 2 to 8.10-8.18, the floor), and `writeWhy` answers step 9; a ported step is listed in
`rulebook/ported-steps.json` and the runner's `STEP_CALLS`. One door call, `generate`, runs a
whole Generate and answers what `generateWeek` answers: the 434 week cases pass byte for byte,
and the run's rule checks match `work.json`. Every id a call takes arrives as text, or the
request is refused (`idNotText`, GEN-1.13). A third, `progress`, answers what that Generate tells the screen as it builds, pause by pause:
the bar's share for each step, GEN-8.22's halves, and what the build is doing now
(`progress.rs`); the 434 progress cases pass.

## Known differences from JavaScript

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
