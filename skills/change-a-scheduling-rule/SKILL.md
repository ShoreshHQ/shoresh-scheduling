---
name: change-a-scheduling-rule
description: Change one rule of the week engine (or the elective, learned or set-times rules) so both engines, every recorded case and every derived file agree. Use when a rule in docs/engine/protocol.md or docs/protocol/*.md is to change, such as a tie-break, a limit or a word the engine writes. One recipe, one command (`npm run rulebook:regenerate`), no hand-edited cases.
---

# Change a scheduling rule

The recorded cases (`rulebook/cases/`) are a picture of the engine. They are never edited by hand and
never made again to hide a surprise: they are made again by one command, and you read what changed.
About half of a rule's commit is derived files; this recipe makes them, and you check that only
the areas the rule should reach changed.

Work in your own worktree. On the shared Mac, `source ~/.profile` first, and hold the heavy lock
(`skills/helper-brief/heavy-lock.sh`) around every test run, build and `rulebook:regenerate` below, one at a time.

1. **Write the rule down first.** Add or change its row in the protocol file for its family:
   `docs/engine/protocol.md` (week rules, `GEN-n.m`), `docs/protocol/<family>.md` for ELECT, MEMO,
   LOCK, WEEK, DIV, PROG, PUB, CLOSE, SPECIAL and CORE (a table row or a bullet),
   `docs/protocol/api/*.md` for API, and `docs/import/*.md` for INGEST (`files.md` is INGEST-1,
   `names-and-divisions.md` 2, `classification.md` 3, `weeks.md` 4, `review.md` 5). Say what a camp sees, not how it is built. A
   change Greg decided is recorded with his dated words, and every page that stated the old answer
   is fixed.
2. **Write the test that cites it, and watch it fail.** In the engine's `__tests__/` (the elective
   engine's, the learned ones'), a test whose name holds the rule's id. Run only that file with the
   old code and read the failure: it must fail for the reason the rule gives.
   `npx sfdx-lwc-jest -- --maxWorkers=2 <file>`. A rule only Rust proves still needs a Jest test
   that names it: `npx sfdx-lwc-jest -- --maxWorkers=1 scripts/__tests__/protocol-index`.
3. **Change the JavaScript** (`force-app/main/default/lwc/engine/`, or the engine the rule lives in)
   until the test passes. The JavaScript is what the cases are made from today.
4. **Change the Rust** (`core/engine/src/`) the same way, with the same rule id in a unit test
   there. `cd core && cargo test -j 2 && cargo clippy -j 2 --all-targets -- -D warnings`.
5. **Fit the size limit.** The WebAssembly may be at most `wasmBytes` plus `sizeMargin` of
   `rulebook/differential/baseline.json` (1,456,264 plus 5%: 1,529,077 bytes), and it was
   1,456,264 when this was written, so a rule that adds code first trims code (same answers,
   proved by the cases). Build it once, here, and keep it for step 8: `cd core && ./build-wasm.sh`,
   then `ls -l target/wasm32-unknown-unknown/release/engine.wasm`. Never raise the limit to fit a rule.
6. **Look.** Commit nothing yet, but have no hand edits in `rulebook/cases/`. Run
   `npm run rulebook:regenerate`. It copies the repository to a temporary folder, makes every derived
   file again in the right order (about 7 minutes on the Mac), keeps the result inside the git folder
   and prints, for each file, the lines out and in, the case ids and one before-and-after. It writes
   nothing in the repository. Ctrl-C stops a look at once; its temporary folder (named on the first
   line) stays in the system's temp folder, where it is only a copy and can be deleted. It ends with "Areas changed": compare them with what the rule should
   reach (a tie-break reaches weeks; a seat rule reaches seats; a word reaches wherever it is
   written). An area that should not have changed is a mistake in your change: find which line
   reached it, fix it, look again. Never weaken the rule or the test to change the list. No change
   at all: the rule changes no recorded case; add a case that shows it (in the area's maker, never by
   editing a case file).
7. **Write.** `npm run rulebook:regenerate -- --write` writes exactly what the last look showed,
   and nothing else. It stops, writing nothing, in these cases:
   - "there is no look of this tree": a file changed (or HEAD moved) since the look. Look again.
   - the look says "Stopped: these generated files hold edits": someone edited `rulebook/cases/`
     by hand. Put those files back with git, as the message says, and look again.
   - the look says "the tree changed while the look ran": something edited files during it. Look again.
   - a write was cut off (power, Ctrl-C): `--write` again finishes the same plan. A look stops
     ("a write was cut off") and keeps the plan, so the files already written are never lost
     from view. To start over instead, `git checkout` the files it names and look again.
   - the look says "Stopped, nothing kept: the steps changed files that are not generated": a step
     wrote outside its own files. Tell the coordinator; do not write them by hand.
   - a step "FAILED": read the log file it names (kept in the git folder).
   - `letters.rs` shown as differing: your Node's Unicode version differs; it is never written, leave it.
8. **Run the checks the files feed.** Both engines against the files:
   `npx sfdx-lwc-jest -- --maxWorkers=2 rulebook/__tests__` and
   `cd core && cargo run -j 2 -p engine --bin rulebook`.
   Then the JavaScript against the WebAssembly built in step 5 (`ENGINE_WASM` names another):
   `npx sfdx-lwc-jest -- --config jest.differential.config.js --maxWorkers=2 --testPathIgnorePatterns bench`
   then `npx sfdx-lwc-jest -- --config jest.differential.config.js --maxWorkers=1 bench`
   (what `npm run test:engine:differential` runs; the guard refuses that name typed without a
   `--maxWorkers` of its own). The long run (2,000 seeds) is in `rulebook/differential/README.md`.
9. **Rebuild the connector only if its check asks** (a connector test says its copy no longer
   matches the source): `node scripts/build-connect.js`, in one last commit of its own.
10. **Proof on GitHub, once, on the final code:** `skills/engine-proof` (random camps, and a
    deliberate mistake in the new rule, caught by a test).
11. **Before the push:** `npm run check:old-name` and `npm run lint` on what you
    changed, `cargo fmt --check` in `core/`, current `main` merged in.
12. **Review.** The pull request says which cases changed and why (copy the look's lines), what
    proved the rule (the test, the differential, the engine-proof run), and the wiki pages fixed.
    An independent reviewer reads every line, including each case file's diff against the look. A
    change that reaches Apex (a rules area's test class) also gets the `salesforce-reviewer` agent.

`rulebook/README.md` says what each case file holds; this folder says how to change them.
