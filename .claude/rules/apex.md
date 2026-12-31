---
paths:
  - "force-app/**/*.cls"
  - "force-app/**/*.trigger"
  - "force-app/**/*.cls-meta.xml"
  - "force-app/**/*.trigger-meta.xml"
---

# Apex

Lessons from real failures in this repo. They load when Apex files are touched.

- **Apex tests that act as a scheduler create their records inside the same `System.runAs`.** Under
  sharing the scheduler can't see a camp the test's admin made, so such tests pass locally in review
  and fail only in the org (seen in #45, #46, #48). Keep a whole request well under 100 SOQL queries;
  its test must assert the bound with `Limits.getQueries()` for a realistic camp.
- **Read camp words, labels and describe data once per request**, never per row or in a loop (#60).
- **Run Code Analyzer on the classes you changed before you push** (#923: four findings cost a round),
  with CI's own rules and `--workspace force-app`, and a `--target` for each changed class:
  `sf code-analyzer run --workspace force-app --target CLASS --rule-selector Recommended --rule-selector AppExchange --rule-selector Recommended:Security --severity-threshold 3`.
  A test needs an assertion of its own (one inside a helper doesn't count), and a class near the
  complexity limit is split, never excused.
- **Every new Apex class or trigger ships with its `-meta.xml`** (#55). `npm run check:meta` fails
  without one, `npm run check:name-clash` fails on a variable named like a class or static under
  another spelling (Apex ignores case; #46, #48), and `npm run check:reserved-words` on a name that
  is an Apex reserved word (`number`, #46). All run in CI; see `docs/ci-setup.md`.
- **Compile against the test org before pushing Apex:**
  `node scripts/build-connect.js && sf project deploy start --dry-run --source-dir force-app --target-org shoresh-test --test-level NoTestRun --ignore-conflicts`,
  with 0 errors. The AI connector's copy (`force-app/main/default/staticresources/Connector/`) is not
  in git, so every deploy builds it first; a deploy from a tree without it stops with "Expected source
  files for type 'StaticResource'" instead of shipping an empty connector. It runs
  no tests and changes nothing, but it is still a deployment: follow the test-org rule in
  `CLAUDE.md` and run it only when
  no CI run is using the org (it needs no turn from the coordinator; deploying and running test
  classes do, below) (during one it would wait on or hold up CI, and compile against that
  branch's code). If the org is busy, push without it: CI's deploy step fails within minutes on a
  compile error, while waiting only loses your place in the queue. It can't catch a clash with a class
  only `main` has deleted, since the org may still hold it. #46 and #48 were pushed with Apex that
  didn't compile.
- **Run your own test classes first**, so a new test never runs for the first time in a batch
  (2026-12-19: #771 and #774 each failed after more than an hour and needed a second full run; #779
  ran its own class first and its batch passed). One helper at a time has the org: ask the
  coordinator for the turn, and say when it is back. CI doesn't wait for you, so check for a CI run
  before every step, not once: as its own command, whose answer you read before you deploy in the
  next one (the guard looks once, before a command starts, so it misses a run that begins meanwhile).
  1. Deploy your branch (the command above without `--dry-run`, built first as there).
  2. Run each test class you wrote or changed:
     `sf apex run test --synchronous --class-names <Class> --target-org shoresh-test`.
     When a rule changes, also run every class that asserts the old one: search the tests for the
     helper they ask (`ScheduleGridLocks.isLocked`), not only for the classes you edited (2026-12-28:
     #939 lost an hour to one such test that two reviews and a 27-class turn had missed).
  3. Put the org back, whether the tests passed or not. Deploying leaves behind what `main` doesn't
     have, and a leftover can fail the next batch. List what you added:
     `git diff --diff-filter=A --no-renames --name-only origin/main...HEAD -- force-app`. Then, in a fresh
     checkout of the latest `main` (`git fetch`, `git worktree add --detach <folder> origin/main`), never in
     your own worktree, build and deploy with the command from step 1 (link `node_modules` there as your worktree does), then delete the whole list in one command
     (`sf project delete source --target-org shoresh-test --no-prompt`, adding `--metadata <Type>:<Name>`
     for each: Salesforce refuses to delete one that another still uses). Check that
     it says it succeeded, and remove the checkout (`git worktree remove <folder>`).
  4. If a CI run starts before the org is back, wait for it, finish step 3, and tell the
     coordinator: that run may have failed because of your leftovers.

  If the org is busy, or no turn comes, push without it and say in the PR that the class hasn't run.
  **While anyone is mid-turn there, nobody pushes to a pull request**, the one with the turn included:
  each push queues an org check that does nothing on an ordinary PR, yet the guard rightly takes it for
  CI using the org and stops the turn (2026-12-28, with a planted mistake left in the org meanwhile).
  The coordinator then runs that class in the org before the batch's full run starts (2026-12-26: a
  test added while the org was busy first ran in #886's full run, failed on its own made-up data, and
  cost the hour again).

- **Test setup goes before `Test.startTest()`**, so the code under test gets its own limits; read
  `Limits.getQueries()` (or the bound you care about) before `Test.stopTest()`, and assert async
  results after it.
- **Never build a DmlException by hand in a test** (`new DmlException(...)`): calling `getNumDml()`
  on it throws an UnexpectedException that no catch can stop (2026-12-01). Force a real refusal (a
  DML that fails) or throw a `SchedulingException` instead. `npm run check:reserved-words` fails on one.
