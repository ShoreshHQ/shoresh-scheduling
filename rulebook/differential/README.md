# The engine differential and benchmark

The proof harness for the Rust conversion (Greg's convention of 2026-12-21, points 5 and 7):
before the Rust engine is moved onto proper types, every change to it must give the same answers
as today's JavaScript engine, and must not get slower.

| File                                                     | What it does                                                                                                                                                                                                                                                                                                                     |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `seeds.js`, `__tests__/seeds-*.test.js`                  | Both engines on seeded random synthetic camps, in two files Jest runs side by side: zero differences, byte for byte                                                                                                                                                                                                              |
| `__tests__/recorded.test.js`                             | Both engines on every recorded week case                                                                                                                                                                                                                                                                                         |
| `__tests__/learned-screen.test.js`, `learnedRequests.js` | "What Shoresh has learned": today's `c/learned` and the Rust core on every recorded case and 5,000 seeds of random requests of every call                                                                                                                                                                                        |
| `__tests__/patterns.test.js`, `patternRequests.js`       | Patterns and suggestions: today's `c/patterns` and the Rust core on every recorded case and 3,000 seeds of random requests of every call                                                                                                                                                                                         |
| `__tests__/seats.test.js`, `seatCamps.js`                | Elective seats: today's `c/electiveEngine` assignSeats and linkedGiven and the Rust core's door on every recorded seat case and `DIFF_SEATS_SEEDS` random camps (default 3,000), answers compared whole. The JavaScript is the reference, known bugs included; ranks are whole numbers (register 209)                            |
| `__tests__/seatChoices.test.js`, `choiceCamps.js`        | Campers' choices as the camp keeps them: today's `c/electiveSeats` chosen.js and the Rust core's door (`assignSeats` and `linkedGiven` with `saved`) on `DIFF_CHOICES_SEEDS` random runs (default 3,000): each choice's time, each rank, each linked choice for each division, and the seats. Compared whole                     |
| `__tests__/checks.test.js`, `checkWeeks.js`              | Week checks (step 9): `checks.js` checkWeek on the engine's check model and the Rust core's `writeWhy`, given the same arbitrary week (hand-edited and broken ones included) and every line, dot, count and order compared; the step 9 cases through both; and what the two answer differently on purpose, pinned (register 210) |
| `__tests__/bench.test.js`                                | The benchmark and its guard                                                                                                                                                                                                                                                                                                      |
| `__tests__/cloudflareCamps.test.js`                      | Holds the camps `cloudflare/` measures (`cloudflare/bench/camps/`) to the benchmark's own                                                                                                                                                                                                                                        |
| `camps.js`                                               | The seeded camps: the engine tests' own generators, plus camps of a set size                                                                                                                                                                                                                                                     |
| `compare.js`                                             | One camp through both engines, written the same way                                                                                                                                                                                                                                                                              |
| `wasmEngine.js`                                          | The Rust engine's `.wasm`, loaded bare as a screen loads it                                                                                                                                                                                                                                                                      |
| `bench.js`, `baseline.json`                              | The measures, the yardstick and the limits                                                                                                                                                                                                                                                                                       |

## What is compared

Each camp goes to both engines as the same neutral camp (`rulebook/js/adapter.js`). The
JavaScript engine's whole answer, `ruleChecks` included, is written as the Rust door writes its
own (`{"answer": …}`, keys sorted, no spaces), and the two texts must be equal. The harness stands
in for the platform as the Rust rulebook runner does: it marks placed elective sets
`placed: true` going in and takes the marks off coming out (`compare.js`).

The seeds cycle through four generators (`camps.js`): `randomCamp` with locks and hand edits
(`withHistory`), the desktop differential's `sharedCamp`, a medium-sized camp, and `randomCamp`
with elective sets on the grid and an imported week (built from the same camp with its limits
lifted, so about one camp in three builds again from it). About half the camps have places in areas
of camp. The imported week comes in seven shapes
by seed (`camps.js` IMPORTS): as built, its groups in another order, part full, with an activity
setup no longer has, over cells this camp has locked or placed by hand, and two of another frame.

Each seed file checks that at least one camp built against its imported week, when it has five
or more imported camps (CI's 100 seeds give each file about twelve); a smaller run doesn't check it.

No generator makes special days or trips, or elective sets with their seats: those are covered
only by the recorded week cases (`specials.json`, `electives.json`, `synthetic.json` and others).
The recorded cases get the byte comparison only, not the invariants (their answers are pinned by
the case files).

## Invariants, checked on the Rust answers

By a checker written apart from both engines (`force-app/.../engine/__tests__/data/check.js`):
no hard rule broken unless a flag on a generated cell names it (no group or place over its limit,
no group placed where it isn't at camp), locked, fixed and not-at-camp cells come back as they
went in, no cell left blank without a reason (a cell left Open because the work ran out, `budget`,
says so rather than claiming nothing fits, so the checker's "listed as impossible" doesn't apply to it); and the same request gives the same bytes when
asked again (every third seed, on the same instance and on a fresh one in turn).

## Patterns and suggestions

`__tests__/patterns.test.js` asks today's `c/patterns` (through `js/patternCalls.js`) and the Rust
core's WebAssembly the same requests and compares the answers byte for byte: every recorded patterns
case, then `DIFF_PATTERNS_SEEDS` seeds (default 3,000; `DIFF_PATTERNS_FROM` moves the first) of
`patternRequests.js`, one request of each of the ten calls. The requests must reach every rule in
`MUST_REACH`, or the run fails. Left out, because the core answers them differently on purpose or
JavaScript stops on them (registers 113, 130, 206): a saved date that is a number, `true` or a
date-time with no zone; a row that is not an object, a card with a number for an id, an answer that
is a number or a list; a person's name that is missing or not text; a `whose` with no row; a
remembered answer with no text key; fields of the wrong kind; and U+0085 in a name. Drawn and
compared: a null question, dates such as "bad" and "2026-13-01", and names that differ only by an
accent, capitals or Hebrew vowel points, side by side. The core's own random requests (`patterns/random.rs`) still draw them.

## The learned screen

`__tests__/learned-screen.test.js` asks today's `c/learned` (through the rulebook's
`js/learnedScreenCalls.js`) and the Rust core's WebAssembly the same requests and compares the
answers byte for byte: every recorded `learnedScreen` case, then `DIFF_LEARNED_SEEDS` seeds (default
5,000; `DIFF_LEARNED_FROM` moves the first) of `learnedRequests.js`, one request of each of the seven
calls per seed. It fails unless the requests reach every question family, every kind of history line
and every pattern band. The generator leaves out what the core answers differently on purpose
(register 130): names every JavaScript object holds, dates the JavaScript date parser reads in its own
way, a stored question or shape that is not text. A request on which JavaScript stops with an error (a
"change|runsIn" key with no item, a "program" key with no list of programs) is counted and not compared,
and there may be few of them (about one in 500; 3 in 1,000 at most, checked from 1,000 seeds). The core's own random requests and invariants
(`core/engine/src/learned_screen/requests.rs`) hold what these leave out: names every JavaScript object holds, saved dates its parser reads in its own way (register 113), a stored question or shape that is not text (register 206), a person's name that is a list or an object, a `learnedIsAnswer` with no row, and a null among the remembered answers. A failure names its seed: `DIFF_LEARNED_FROM=<seed> DIFF_LEARNED_SEEDS=1` asks that one again (the counts of requests that stop JavaScript and of things reached are only checked from 1,000 seeds).

## The week checks

`__tests__/checks.test.js` gives today's `checks.js` checkWeek (on the model the engine checks its own
builds with, `engineChecks` in `checkWeeks.js`) and the Rust core's door `writeWhy` the same week just
as it is given, and compares the checks' 14 fields (not the whole answer) byte for byte: each dot (with its rules and reason),
the reasons about a placement as a whole, the lines of cells, who leads two things at once, movement
between areas, what is still needed and its spread, the cells filled and the cells to fill, and the
activities checked. `DIFF_CHECKS_SEEDS` weeks (default 1,000; `DIFF_CHECKS_FROM` moves the first) from
`checkWeeks.js`: a recorded camp and its built week, or a made-up camp, with its setup changed and its
grid redrawn or left as built; one week in a hundred is a real size (15 to 40 bunks, a full week). The
run fails unless the weeks reach every kind in `MUST_REACH` (from 1,000 weeks). It also plays every
recorded step 9 case through both sides, which holds `engineChecks` to the engine's own checks. Left
out because the two sides answer differently on purpose, each pinned with exact answers in the same
file: a camp step 1 stops (mostly a week of special days only, a holiday week; the rest no activity running or set up), a day with no date, days out of date order, a row longer than its day's
blocks, a place or division held whole in a link, a group with no name, and (register 101) the checks
of a special day's own schedule. The JavaScript is the judge, known bugs included.

## Running it

Build the WebAssembly first (from `core/`; the shared Mac takes `-j 2`):

```bash
cargo build -j 2 --locked --release --lib -p engine --target wasm32-unknown-unknown
```

CI's sample, 100 seeds and every recorded week case (CI's "Core engine as WebAssembly" job runs
this on every change to the Rust or JavaScript engine), then the benchmark on its own:

```bash
npm run test:engine:differential
```

The full run, before a change to either engine is merged: 2,000 seeds (about two hours on a
laptop, the two seed files side by side; a camp that doesn't fit can take a minute):

```bash
DIFF_SEEDS=2000 npx sfdx-lwc-jest -- --config jest.differential.config.js --maxWorkers=2 seeds-
```

`DIFF_FROM` moves the first seed (to run one seed again: `DIFF_FROM=1234 DIFF_SEEDS=1`), and
`DIFF_ONLY=floor.json` runs one recorded case file. `ENGINE_WASM` names another `.wasm`.

A difference names its seed and where the two answers first part. It is a real difference
between the engines until shown otherwise: report it with the seed; don't change the harness to
hide it.

## The benchmark and its guard

`bench.js` times the Rust engine on a small, a medium and a large camp (fixed seeds of
`sizedCamp`): cold (compile the `.wasm`, start it, the first Generate: a screen's first build) and
warm (a Generate on an instance already started; the median of five). The JavaScript engine's warm
time is measured beside it for the record, and the release `.wasm`'s size is read.

Milliseconds depend on the machine, so the guard never compares them. Each time is divided by a
yardstick timed in the same run (fixed plain-JavaScript work: numbers drawn, sorted, counted in a
map, written and read as JSON; the median of its runs between the camps). The guard fails when a
ratio passes its baseline in `baseline.json` plus `margin`, or the `.wasm` passes its size plus
`sizeMargin`. The baseline ratios are CI's runner's, from the PR that set them.

To set the baseline again, after a change that is meant to move it: run with `BENCH_RECORD=1`
(prints the ratios, checks nothing), take CI's numbers from that job's log, and say in the PR why
they moved.
