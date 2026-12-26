---
name: change-a-scheduling-rule
description: Change one rule of the week engine (or the elective, learned or set-times rules) so both engines, every recorded case and every derived file agree. Use when a rule in docs/engine/protocol.md or docs/protocol/*.md is to change, such as a tie-break, a limit or a word the engine writes. One recipe, one command (`npm run rulebook:regenerate`), no hand-edited cases.
---

# Change a scheduling rule

The recorded cases (`rulebook/cases/`) are a picture of the engine. They are never edited by hand and
never made again to hide a surprise: they are made again by one command, and you read what changed.
About half of a rule's commit is derived files; this recipe makes them, and the command refuses
the ones the rule should not have touched.

Work in your own worktree. On the shared Mac, `source ~/.profile` first, and hold the heavy lock
(`skills/helper-brief/heavy-lock.sh`) around steps 5, 6, 7 and 8, one at a time.

1. **Write the rule down first.** Add or change its row in `docs/engine/protocol.md` (week rules,
   named `GEN-n.m` by their number) or in `docs/protocol/<family>.md` (`ELECT-4.13`, `MEMO-4.4`, ...).
   Say what a camp sees, not how it is built. A change of what a camp sees that Greg decided is
   recorded with his dated words, and every page that stated the old answer is fixed.
2. **Write the test that cites it, and watch it fail.** In the engine's `__tests__/` (the elective
   engine's, the learned ones'), a test whose name holds the rule's id. Run only that file with the
   old code and read the failure: it must fail for the reason the rule gives.
   `npx sfdx-lwc-jest -- --maxWorkers=2 <file>`. A rule only Rust proves still needs a Jest test that
   names it: `npx sfdx-lwc-jest -- --maxWorkers=1 scripts/__tests__/protocol-index`.
3. **Change the JavaScript** (`force-app/main/default/lwc/engine/`, or the engine the rule lives in)
   until the test passes. The JavaScript is what the cases are made from today.
4. **Change the Rust** (`core/engine/src/`) the same way, with the same rule id in a unit test
   there. `cd core && cargo test -j 2`.
5. **Fit the size limit.** The WebAssembly may be at most `wasmBytes` plus `sizeMargin` of
   `rulebook/differential/baseline.json` (1,704,287 plus 5%: 1,789,501 bytes), and it was
   1,784,356 when this was written, so a rule that adds code first trims code (same answers,
   proved by the cases). Measure: `cd core && ./build-wasm.sh`, then
   `ls -l target/wasm32-unknown-unknown/release/engine.wasm`. Never raise the limit to fit a rule.
6. **Run the one command, and read it.** `npm run rulebook:regenerate`. It copies the repository
   to a temporary folder, makes every derived file again in the right order (about 10 minutes),
   prints which files and which cases would change, and writes nothing.
   - The list must be what the rule says should change, and nothing else. A case you did not
     expect to change is a mistake until shown otherwise: find which change reached it. Never
     weaken the rule or the test to make the list shorter or longer.
   - Nothing in the list: the rule changes no recorded case. Say so in the pull request, and add a case
     that shows the rule (a new case in the area's maker, never by editing a case file).
7. **Write them.** `npm run rulebook:regenerate -- --write GEN-8.35` (the rule you changed; several
   may be named). It makes everything again, then writes only if every changed file is in an area
   that rule's family may change (`RULE_AREAS` in `rulebook/regenerate.js`). Otherwise it says
   REFUSED, names the files, and writes nothing. Do not hand-copy files out of the temporary folder.
   If the rule really does reach that area, add the area to its family in `RULE_AREAS` in the same
   pull request and say why: the reviewer reads that line. If a file differs that no rule could change (`letters.rs`),
   your Node's Unicode version differs from the one that wrote it (CI uses Node 22): leave that file out and tell the coordinator.
8. **Run the checks the files feed.** Both engines against the files:
   `npx sfdx-lwc-jest -- --maxWorkers=2 rulebook/__tests__` and
   `cd core && cargo run -j 2 -p engine --bin rulebook`.
   Then the JavaScript against the WebAssembly (`./build-wasm.sh` in `core/` first):
   `npm run test:engine:differential`. The long run (2,000 seeds) is in `rulebook/differential/README.md`.
9. **Rebuild the connector only if its check asks** (a connector test says its copy no longer
   matches the source): `node scripts/build-connect.js`, in one last commit of its own.
10. **Proof on GitHub, once, on the final code:** `skills/engine-proof` (random camps, and a
    deliberate mistake in the new rule, caught by a test).
11. **Before the push:** `npm run check:old-name`, `npx prettier --check` and `npm run lint` on what you
    changed, `cargo fmt --check` in `core/`, current `main` merged in.
12. **Review.** The pull request says which cases changed and why (copy the command's list), what
    proved the rule (the test, the differential, the engine-proof run), and the wiki pages fixed.
    An independent reviewer reads every line, including the diff of each case file against the
    list from step 6.

`rulebook/README.md` says what each case file holds; this folder says how to change them.
