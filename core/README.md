# The core in Rust

The part of Shoresh kept once for every place a camp keeps its records (the conversion plan's
"The folders"; `docs/conversion/core.md`). The plan draws it as `core/` inside a top folder named for the product; the repository
itself is that top folder, so here it is `core/`. Today it holds the start of the week engine.

| Path                                                                                          | What it holds                                                                                                                                                           |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rust-toolchain.toml`                                                                         | The one Rust every machine builds with (1.100.1, with the WebAssembly target)                                                                                           |
| `Cargo.toml`                                                                                  | The workspace and its lints: no `unsafe` (one exception, below), no `unwrap`, `expect`, `panic!` or indexing outside tests                                              |
| `engine/src/door.rs`                                                                          | The one door: a request in JSON, an answer or a failure back (`docs/conversion/core-shape.md`)                                                                          |
| `engine/src/cell.rs`, `at_camp.rs`                                                            | What is ported so far: what a grid cell holds, and whether a group is at camp (GEN-2.6)                                                                                 |
| `engine/src/setup.rs`, `check_inputs.rs`, `read.rs`                                           | Protocol step 1, read and check setup (`setup.js`, `checkInputs.js`, step 1 of `engine.js`)                                                                             |
| `engine/src/random.rs`, `grid.rs`, `week_rules.rs`, `kept.rs`, `sameness.rs`, `week_state.rs` | What later steps stand on: the seeded draws, a row's cells, the rules by name, what a build keeps, settings order (GEN-9.10) and the build's ledgers                    |
| `engine/src/week_fixed.rs`, `week_options.rs`, `steps.rs`                                     | Protocol step 2, lay down what's fixed (`weekFixed.js`), and step 3, each cell's options (`weekOptions.js`), with the ledgers the step cases hold after each            |
| `engine/src/week_place.rs`                                                                    | Protocol steps 4-6, place by priority, then top up (`weekPlace.js`)                                                                                                     |
| `engine/src/week_repair.rs`                                                                   | Protocol step 8, part 1 (8.1-8.8): the desktop's three repairs and their work budgets (`weekRepair.js`)                                                                 |
| `engine/src/week_never_blank.rs`                                                              | Protocol step 7, never blank (`weekNeverBlank.js`)                                                                                                                      |
| `engine/src/checks.rs`, `words.rs`, `terms.rs`, `measure.rs`, `notes.rs`, `why.rs`            | Protocol step 9, write the why: the finished week checked, said in the camp's words, measured, and its notes (`checks.js`, `words.js`, `measure.js`, `notes.js`)        |
| `engine/src/week_search.rs`                                                                   | Protocol step 8, part 2 (8.10-8.18): the exact search a day at a time, and why each cell still Open is Open (`weekSearch.js`)                                           |
| `engine/src/week_floor.rs`                                                                    | Step 8's floor (8.19-8.23, `weekFloor.js`): the imported week's count and frame, the seeded week, which build is kept, and the week written out (`engine.js` writeDays) |
| `engine/src/week_across.rs`                                                                   | Protocol step 8, moves between days and the last resort (8.24-8.32), run from the search (`weekAcross.js`)                                                              |
| `engine/src/js.rs`                                                                            | What the port keeps of JavaScript's own rules: truthy values, `String(value)`, text by code unit, a `Map`'s order                                                       |
| `engine/src/canonical.rs`                                                                     | JSON written exactly as JavaScript writes it, keys sorted: the bytes the rulebook compares                                                                              |
| `engine/src/bin/rulebook.rs`                                                                  | The shared rulebook (`rulebook/`) run against this engine                                                                                                               |
| `engine/src/wasm.rs`                                                                          | The WebAssembly exports                                                                                                                                                 |

## Ported so far

| Rulebook file  | Status                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `cells.json`   | Ported: 8 of 8 pass                                                                                                                                                                                                                                                                                                                                                                                                      |
| `atCamp.json`  | Ported: 10 of 10 pass                                                                                                                                                                                                                                                                                                                                                                                                    |
| `week/*.json`  | Not yet ported: 434 cases, counted and printed on every run                                                                                                                                                                                                                                                                                                                                                              |
| `steps/*.json` | Steps 1 to 8.10-8.18 ported (with the moves between days, 8.24-8.32): step 1 every case passes; steps 2, 3, 4-6, 8.1-8.8, 7 and 8.10-8.18 of a Generate's first build every case passes, a later build's (GEN-8.4, GEN-8.21) counted as not yet ported until the floor and the second build are, since it starts with the work the first build left. A later step's cases are made and committed by the PR that ports it |
| `why/*.json`   | Step 9 ported: 434 of 434 pass                                                                                                                                                                                                                                                                                                                                                                                           |

The week is ported next, one protocol step at a time in the order of `docs/engine/protocol.md`.
A port moves its file from `NOT_YET_PORTED` to `PORTED` in the runner; a ported step joins
`PORTED_STEPS`, with the door's call that answers it.

## WebAssembly

Plain `wasm32-unknown-unknown`, no wasm-bindgen. The `.wasm` file imports nothing, so a
Salesforce screen (a static resource of type `application/wasm`, fetched by one doorway
component) and a Cloudflare Worker both start it with `WebAssembly.instantiate(bytes, {})`, with
no generated JavaScript to ship, keep in step, or load as a module under Lightning Web Security.
Text crosses as UTF-8 in the module's memory: `input(len)` gives where to write a request,
`answer(len)` answers it and gives the answer's length, `output()` gives where the answer is
(`scripts/engine-wasm-check.mjs` does exactly this). Every failure is an answer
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
