---
name: engine-proof
description: Run the Rust core's long proofs on GitHub's Linux runners instead of the shared Mac. The old build against the new on chosen fresh seeds (ordinary, tangled, every recorded week, in release plus a small debug repeat), and deliberate mistakes (patch files applied one at a time to a clean copy, then the chosen tests: caught, survived, or not tried). Use when a builder or reviewer needs a long differential or a mutation check and would otherwise queue for the Mac's heavy lock for hours.
---

# Engine proof on GitHub

Everything is in `scripts/engine-proof.sh`; `.github/workflows/engine-proof.yml` only calls it on
GitHub's standard Linux runners (free for this public repo, no secrets, `contents: read`). The
workflow is extra: no required check waits for it.

## Start a run on GitHub

1. Push the branch to prove. The workflow can only be started once it is on `main`.
2. Start it. Every input is optional; these are the defaults:

   ```sh
   gh workflow run engine-proof.yml --repo ShoreshHQ/shoresh-scheduling --ref main \
     -f ref=my-branch \
     -f diff_seeds=1000 -f diff_from=1 -f diff_full=1 -f diff_shards=4 \
     -f tangled_seeds=1000 -f tangled_from=1 -f tangled_shards=4 \
     -f debug_seeds=30 \
     -f patch_dir=core/proof-patches -f test_filter=week_differential -f mutant_seeds=200
   ```

   - `ref`: branch, tag or commit under test (empty: the branch the workflow was started from).
   - Ordinary seeds `diff_from` to `diff_from + diff_seeds - 1` are split over `diff_shards` jobs
     with no gap or overlap; `0` skips them. Every ordinary shard also compares the fixed
     `FOUND` camps again. `diff_full=1` adds the biggest recorded weeks.
   - Tangled seeds work the same. Seeds from 1,000,000 are the denser camps, from 2,000,000 the
     tight ones: set `tangled_from` to reach them.
   - `debug_seeds`: the first seeds of each kind run again in a debug build (overflow checks and
     debug assertions on); `0` skips.
   - `patch_dir` (empty: skip the mistakes): a folder of the chosen branch with `.patch` files in
     `git diff` form, one deliberate mistake each. `test_filter` is a test name or part of one.
3. Find the run and watch it in the foreground:

   ```sh
   gh run list --repo ShoreshHQ/shoresh-scheduling --workflow engine-proof.yml --limit 3
   gh run watch RUN_ID --repo ShoreshHQ/shoresh-scheduling --exit-status
   ```

4. Read the result: the job "Engine proof, totals" must be green. Its summary states how many
   camps really ran, and that the seed ranges are covered exactly once. The "Deliberate mistakes"
   job's summary has the table: CAUGHT, SURVIVED, DID NOT APPLY, DID NOT COMPILE, NO VERDICT. Only
   CAUGHT counts as caught. A survivor is a gap in the tests: report it, don't hide it.

## What fails the run

- Zero camps ran, or a shard ran a different number than it was asked, or its test filter did not
  match exactly one test.
- The tests fail on the clean copy (then no verdict on any mistake would mean anything), or the
  filter matches no test.
- No patch file in `patch_dir`.
- A comparison finds a difference (the shard's log names the seeds).

## Run it by hand (a person, or the Mac)

On the shared Mac, hold the heavy-job lock around each command (`mkdir /tmp/shoresh-heavy.lock`
to take it, `rmdir` to release it; never remove another's) and keep the defaults of 2 cargo jobs
and 2 test threads. Run from the repository root, with the Rust from `core/rust-toolchain.toml`.

1. See the shards a request would make:

   ```sh
   DIFF_SEEDS=1000 TANGLED_SEEDS=1000 bash scripts/engine-proof.sh plan
   ```

2. Run one shard (`random`, `tangled` or `recorded`; profile `release` or `debug`; first seed;
   count):

   ```sh
   bash scripts/engine-proof.sh diff my-shard random release 1 250
   bash scripts/engine-proof.sh diff my-shard tangled debug 1 20
   DIFF_FULL=1 bash scripts/engine-proof.sh diff recorded recorded release 0 0
   ```

3. Try deliberate mistakes (the patch folder is read from the working tree, the clean copy is
   `git archive HEAD`):

   ```sh
   MUTANT_SEEDS=200 bash scripts/engine-proof.sh mutants core/proof-patches week_differential
   ```

4. Settings: `PROOF_WORK` (scratch folder, default under the temp folder), `PROOF_OUT` (count files
   and logs), `PROOF_JOBS`, `PROOF_TEST_THREADS`, `MUTANT_MINUTES` (limit per mistake, default 20).
   Results go to the screen, or to `$GITHUB_STEP_SUMMARY` on GitHub.

## Make a deliberate mistake

1. Edit one line of Rust that a test should notice, then `git diff core/engine/src/FILE.rs > core/proof-patches/NAME.patch`.
2. Put the file back with `git checkout -- core/engine/src/FILE.rs`. Patches are only files in the
   folder; they never change the source.
3. A patch goes stale when the code around it changes: "DID NOT APPLY" says so. Make it again.
