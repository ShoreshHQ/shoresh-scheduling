---
name: engine-proof
description: Run the Rust core's long proofs on GitHub's Linux runners instead of the shared Mac. The rules every built week must keep, on chosen fresh seeds (ordinary camps, the three kinds of tangled camp, camps with a week imported over them, every recorded week, in release plus a small debug repeat), and deliberate mistakes (patch files applied one at a time to a clean copy, then the unit tests and the rulebook: caught, survived, or not tried). Use when a builder or reviewer needs a long random-camp run or a mutation check (deliberate mistakes, or machine-made ones on the changed Rust or Cloudflare lines) and would otherwise queue for the Mac's heavy lock for hours.
---

# Engine proof on GitHub

Everything is in `scripts/engine-proof.sh`; `.github/workflows/engine-proof.yml` only calls it on
GitHub's standard Linux runners (free for this public repo, no secrets, `contents: read`). The
workflow is extra: no required check waits for it. The commit to prove is resolved once, in the
first job, and every job checks out exactly that commit; every summary prints it.

## What a run proves

- **The random camps** prove rules: the director's cells stay, no limit is broken, every Open cell
  says why, the ledgers agree with the cells, the floor and the screen's bar say what is so, and the
  same camp gives the same week (`core/engine/src/week_invariants/rules.rs`). They do not compare
  two engines, and they can't tell that a camp got another week that keeps every rule.
- **The rulebook** proves that: the week, every step, the progress and the work counted, byte for
  byte as JavaScript answers them, at full work and (its run cases) at low work limits. CI runs it
  on every push; here every deliberate mistake is tried on it after the unit tests.
- **JavaScript against the WebAssembly** on random camps is `rulebook/differential/`, in CI.

## Start a run on GitHub

1. Only a batch is pushed: a few patches run here ("Run it by hand"), in one turn of about 15 minutes; longer
   ones wait for the batch's run. The
   batch branch holds the folder of patches. The workflow can only be started once it is on `main`.
2. Start it. Every input is optional; these are the defaults:

   ```sh
   gh workflow run engine-proof.yml --ref main \
     -f ref=my-branch \
     -f diff_seeds=10000 -f diff_from=1 -f diff_full=1 -f diff_shards=1 \
     -f tangled_loose_seeds=1000 -f tangled_loose_from=1 \
     -f tangled_dense_seeds=1000 -f tangled_dense_from=1000000 \
     -f tangled_tight_seeds=10000 -f tangled_tight_from=2000000 -f tangled_shards=4 \
     -f floor_seeds=5000 -f floor_from=1 -f debug_seeds=30 \
     -f patch_dir= -f test_filter= \
     -f mutant_seeds=1000 -f allow_untried=0
   ```

   - `ref`: branch, tag or commit under test (empty: the branch the workflow was started from).
   - Ordinary seeds `diff_from` to `diff_from + diff_seeds - 1` are split over up to `diff_shards`
     jobs with no gap or overlap, each keeping 1,000 seeds or more (fewer jobs when fewer are
     asked). The default is one job: the test's check that every kind of odd camp was reached runs
     inside each shard of 1,000 seeds or more, and some kinds are rare (seeds 1 to 1,000 reach all of
     them, the windows 1,001 to 2,000, 2,001 to 3,000 and 3,001 to 4,000 do not), so a shard that
     does not start at seed 1 can fail with "never reached" although every camp kept every rule. The
     summary says plainly when the check did not run. `0` skips the ordinary camps.
     `diff_full=1` checks every recorded week, the biggest too; the summary says how many of how many
     were checked.
   - Tangled camps come in three kinds by seed, and each is asked for on its own range:
     - loose: seeds 1 to 999,999 (default 1 to 1,000)
     - dense: seeds 1,000,000 to 1,999,999 (default 1,000,000 to 1,000,999)
     - tight: seeds 2,000,000 and up (default 2,000,000 to 2,009,999)

     A range that strays outside its kind is refused. `0` skips a kind. The summary says how many of
     each kind ran.

   - Imported weeks: seeds `floor_from` to `floor_from + floor_seeds - 1`, split over up to
     `diff_shards` jobs. Their own check that every odd shape was reached runs in each shard of 1,000
     or more. `0` skips them.
   - `debug_seeds`: the first seeds of each kind run again in a debug build (overflow checks and
     debug assertions on); `0` skips.
   - `patch_dir` (empty: skip the mistakes): a folder of the chosen branch with `.patch` or `.diff`
     files in `git diff` form, one deliberate mistake each. A name must be plain: letters, digits,
     `.`, `_` and `-`, starting with a letter or digit; anything else in the folder but `changes-nothing.txt` fails
     the run, by name. `test_filter`
     is a unit test's name or part of one (empty: every one). Each mistake runs the ordinary camps
     for `mutant_seeds` (1,000 or more, so the odd-camp check runs) and the tangled and
     imported-week tests' own default sweeps, then the whole rulebook if no unit test failed. A
     mistake takes minutes and the job has 285: split a long list over several folders and start a
     run for each. Most of that is the other modules' own sweeps: for the week builder,
     `test_filter=week` leaves them out.
   - `seat_boards` (default `0`, none; 300 or more): made-up elective runs in each of 4 jobs, from
     seed 1,000 up, through the online seats board as it was and as it is
     (`cloudflare/test/seat-boards.test.ts`), and as many made-up visits to the whole screen, opening
     runs as it did and as it does (`seats-open-as-today.test.ts`; about 40 a second). Each job's own check that every kind of run was reached
     runs in it; the totals job fails unless all four pass. For these alone, set every kind of camp to `0`.
   - `allow_untried=1` lets the job pass when a patch did not apply, did not compile or got no
     verdict; by default any of those fails it. A run where every patch went untried fails either
     way: put a mistake a test should catch beside ones the compiler should refuse.

3. Find the run, then wait for it in the background with `wait-for-run.sh` as the last command
   (0: passed; 1: failed; never `gh run watch`):

   ```sh
   gh run list --workflow engine-proof.yml --limit 3
   skills/helper-brief/wait-for-run.sh RUN_ID
   ```

4. Read the result: the job "Engine proof, totals" must be green. Its summary states the commit,
   how many camps really ran (ordinary, loose, dense, tight, imported weeks, recorded weeks), whether the odd-camp
   check ran, and that the seed ranges are covered exactly once. It also counts the mistakes:
   caught, survived, known to change nothing, other. The "Deliberate
   mistakes" job's summary has the table, one row written as each verdict comes in: CAUGHT (with
   every failing test), SURVIVED, CHANGES NOTHING, DID NOT APPLY, DID NOT COMPILE, NO VERDICT. Only
   CAUGHT counts as caught. A survivor fails the run, by name: it is a gap in the tests, so add one
   that catches it. Only a mistake that can't change any answer goes in `changes-nothing.txt`
   beside the patches, a line each: `NAME.patch: why`. The reviewer reads those reasons.

## Machine-made mistakes, before asking for review

A builder's own mistakes test what the builder already thought of. This makes them from the changed
lines instead, for `core/` (`cargo-mutants`) and for `cloudflare/src/`, `screens/` and what the tests
load of `cloudflare/app/` (`scripts/machine-mistakes.mjs`), in `.github/workflows/machine-mistakes.yml`.

Run it once, on the final code, for changes to camp records or other code in `cloudflare/src/`,
`screens/` and `cloudflare/app/`, and for new behaviour in `core/`. Skip it for a `core/` change that only moves code: the
rulebook's recorded answers cover that (trial, with the old build beside the new, 2026-12-24: 5 of
48 missed in camp records, one a clear gap; 0 of 48 in a same-behaviour split of the week builder,
for 2 hours 45 minutes of machine time).

1. On the batch branch, start it and watch it as above (`--ref` your own branch when it changes the script). `most` is how many each of the 4 Rust and 4
   TypeScript jobs tries, spread evenly over the change; raise it for a small, risky one.
   A job stops itself at 112 minutes, before GitHub does at 120 and throws its summary away. What it had no
   time for is NOT TRIED, under OUT OF TIME (TypeScript lists each by name, Rust says how many), and the job is
   red: never read it as passed; run it again with a smaller `most`. A Rust job that says FAILED instead broke,
   as in a build error; read its log. All the tests take about 13 minutes, once before the first mistake and once for
   each that survives; the summary says how many of those fit. One that is caught takes far less: the tests that load the
   changed file are asked first, the quickest first, and the others only if it survives those.
   (2026-12-27, 242 mistakes in the seats board, 60 or 61 a part: three parts took 24 to 51 minutes, the fourth
   ran out with 5 left after 3 survivors.)

   ```sh
   gh workflow run machine-mistakes.yml --ref main -f ref=my-branch -f base=origin/main -f most=12
   ```

2. Read "Changed TypeScript with NO mistake tried in it" first: the run proves nothing about those files.
   App code that no test in `cloudflare/test` loads is always there: only the app's own tests
   (`cloudflare/app/test`), which this doesn't run, might catch a mistake in it. So is a file whose
   changed lines fit none of the few kinds of mistake this makes (a changed string, a removed check).
   Then read whether the run tried the whole change. If not, each job's summary and a warning on the
   run's page say ONLY PART OF THE CHANGE, with how many were left out: call it a partial run.
   Then read each job's summary: how many mistakes were possible, how many were tried, and each verdict.
   Only CAUGHT (Rust: `caught`) counts as caught. These don't fail the run, so look for them:
   - SURVIVED (`missed`): every test passed.
   - TYPES ONLY: every test passed, but TypeScript refuses it, so no test covers the line.
   - TIMED OUT (`timeout`) and NO VERDICT: nobody knows. Rust's `unviable` did not compile, so it
     says nothing about the tests.
3. For each SURVIVED, `missed` or TYPES ONLY add a test that catches it, or say in the pull request
   why it changes nothing a camp could see. List them all there, with how many were tried of how
   many, and list TIMED OUT, NO VERDICT and `unviable` as unknown. Rust in `wasm.rs` always shows as missed: only the WebAssembly checks run it.

GitHub gives us 20 machines at once, shared with every pull request's checks. This workflow uses 6
at most; give any other mistakes run a `max-parallel` too.

The reviewer still hunts for mistakes of their own; this doesn't replace that.

## What fails the run

- Zero camps ran, or a shard ran a different number than it was asked, or its test filter did not
  match exactly one test.
- The tests fail on the clean copy (then no verdict on any mistake would mean anything), or the
  filter matches no test, or the tangled test ran fewer than its default sweep.
- No patch file in `patch_dir`, a file there that is no patch by its name, or a folder name that is
  not plain.
- A patch did not apply, did not compile or got no verdict (unless `allow_untried=1`), or every
  patch did.
- A mistake survived and `changes-nothing.txt` doesn't say why, or that file gives no reason, names
  a patch that isn't there, or names one that a test caught.
- A camp breaks a rule (the shard's log names the seeds and the rule).
- A number written with leading zeros (`010`) is refused, not read as eight.

## Run it by hand (a person, or the Mac)

A run by hand proves the committed HEAD of the repository, not the files on disk: commit first,
the patch folder too. The script refuses a repository with uncommitted changes in `core/`,
`rulebook/` or the patch folder.

On the shared Mac, run each command through `skills/helper-brief/heavy-lock.sh run`. The script defaults to 2
cargo jobs and 2 test threads. Run from the repository root, with the Rust from
`core/rust-toolchain.toml`.

1. See the shards a request would make, and the commit:

   ```sh
   DIFF_SEEDS=10000 TANGLED_TIGHT_SEEDS=10000 bash scripts/engine-proof.sh plan
   ```

2. Run one shard (kind `random`, `tangled-loose`, `tangled-dense`, `tangled-tight`, `floors` or `recorded`;
   profile `release` or `debug`; first seed; count):

   ```sh
   bash scripts/engine-proof.sh diff my-shard random release 1 1000
   bash scripts/engine-proof.sh diff my-shard tangled-dense debug 1000000 20
   DIFF_FULL=1 bash scripts/engine-proof.sh diff recorded recorded release 0 0
   ```

3. Try deliberate mistakes (the clean copy is `git archive HEAD`, built from scratch for each):

   ```sh
   MUTANT_SEEDS=1000 bash scripts/engine-proof.sh mutants core/proof-patches
   ```

4. Settings: `PROOF_WORK` (scratch folder, default under the temp folder), `PROOF_OUT` (count files
   and logs), `PROOF_JOBS`, `PROOF_TEST_THREADS`, `MUTANT_MINUTES` (limit per mistake, default 20),
   `ALLOW_UNTRIED`. Results go to the screen, or to `$GITHUB_STEP_SUMMARY` on GitHub.

## Make a deliberate mistake

1. `mkdir -p core/proof-patches` (pass that folder as `patch_dir`). Edit one line of Rust that a
   test should notice, then `git diff core/engine/src/FILE.rs > core/proof-patches/NAME.patch`.
2. Put the file back with `git checkout -- core/engine/src/FILE.rs`. Patches are only files in the
   folder; they never change the source. Commit the patch.
3. A patch goes stale when the code around it changes: "DID NOT APPLY" says so. Make it again.
