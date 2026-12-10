# Shoresh Scheduling

Step 1 of Shoresh: a free, Salesforce-native day-camp scheduling app. Design, glossary, and
decisions live in the wiki (`~/Dev/wiki`: `projects/shoresh-scheduling-sf.md`, its build log,
`projects/shoresh-scheduling-data-model.md`, `decisions/`). Read the build log before starting.

- **Exactly two Salesforce orgs: the Dev Hub (`shoresh-devhub`) and one test org
  (`shoresh-test`).** Never create another org, for any reason. Everything (CI, trying things,
  prototypes) deploys to the test org. See `docs/ci-setup.md`.
- **Never work in `~/Dev/Shoresh/shoresh-scheduling` itself.** That folder is Greg's local copy: it
  stays on `main`, clean, and is fast-forwarded after every merge. Do all work in your own git
  worktree under `~/Dev/Shoresh/worktrees/` (`git worktree add ~/Dev/Shoresh/worktrees/<name> -b <branch> origin/main`),
  where the Shoresh-wide rules (`VENTURE-RULES.md`, loaded through `~/Dev/Shoresh/CLAUDE.md`) and the guard apply and a restart can't wipe it. Never
  check out another branch, edit files, stash or commit there. A local hook refuses any commit there.
- **The desktop app is the spec.** Shoresh began as a desktop app; its code, 166 decision records
  (`docs/adr/`) and Director Guide (`docs/guide/`) answer most product questions. A read-only copy
  is at `~/Dev/Shoresh/shoresh-desktop` (never edit or commit there); the map of where things are
  is the wiki's `projects/shoresh-desktop-behaviour-index.md`. Before asking Greg anything about
  how a feature should behave or be worded, look up what the desktop does and cite it (file or
  ADR). Do what the desktop does unless Salesforce forces a difference or Greg has decided
  otherwise in the build log (`projects/shoresh-scheduling-sf.md`). Ask Greg only when the desktop is silent or can't apply, and then
  say what it does and why it can't.
- Build choices for this repo: `docs/adr/`. Walkthrough for Greg: `docs/try-camp-setup.md`.
- **Every screen follows the design system:** the visual spec in `docs/design/` and its tokens in
  `c/tokens` (`docs/adr/0015-design-system.md`). Never invent a screen's own look.
- No namespace, package, or package version without Greg's go-ahead.
- **Merging is by hand** (Greg, 2026-10-16): a PR is merged (merge commit, never squash) only after both CI checks pass
  on its latest commit and an independent review is done. GitHub auto-merge stays off: on the free
  plan this private repo cannot require checks, so auto-merge would not wait for the tests.
- **Changes go in as batches** (Greg, 2026-11-24): only a `batch/` pull request uses the test org.
  A single change's PR gets the quick checks and reviews, its org check says `later`, and it is
  never merged on its own; the coordinator merges ready changes into a `batch/` branch and merges
  that once it is green (`docs/ci-setup.md`, "Changes go in as batches").
- **Never queue a full Apex test run in shoresh-test** (no `--test-level RunLocalTests`, no
  `sf apex run test` without `--synchronous`). The org allows 500 queued test-class runs per rolling
  24 hours, and past that every queued run fails at once. Run tests one class at a time with
  `sf apex run test --synchronous --class-names <Class> --target-org shoresh-test`; those don't count.
  CI runs every class that way (`scripts/run-apex-tests.mjs`, see `docs/ci-setup.md`).
- **Don't use shoresh-test while a CI run is using it.** CI runs take turns with each other, but
  not with sessions. Before deploying or running tests there, check
  `gh run list --repo ShoreshHQ/shoresh-scheduling --status in_progress` (and `--status queued`), and
  wait until no "Scratch org deploy and Apex tests" job is running.
- **No field or object names written as text** (`"StartDate__c"`, `record.StartDate__c`, `'Week__c'`,
  `day + '__c'`): once the package has its `HereComesThe` namespace they find nothing. LWC takes names
  from `c/schema` (generated: `node scripts/generate-schema.js`); Apex uses typed
  references and `PackageSchema`; stored names (import logs, answer keys) are bare local names.
  `npm run check:namespace` fails on any one, and every component's tests also run namespaced (except the engine's seed sweeps listed in `jest.namespaced.config.js`)
  (`npm run test:unit:namespaced`). Rules and guards: `docs/adr/0009-namespace-safe-names.md`.
  Installed, our components are drawn as `<herecomesthe-name>`, so never find or style one by its
  `c-` tag: use a `data-id` on it and a class (`npm run check:tag-lookups`; ADR 0009 rule 6).
- **Salesforce skills** in `.claude/skills/` are a vetted copy of Salesforce's sf-skills
  (`.claude/skills/SOURCES.md`). Each starts with "Shoresh overrides (these win)": those lines and
  this file beat the skill text. Never install sf-skills plugins.
- **Apex tests that act as a scheduler create their records inside the same `System.runAs`.** Under
  sharing the scheduler can't see a camp the test's admin made, so such tests pass locally in review
  and fail only in the org (seen in #45, #46, #48). Keep a whole request well under 100 SOQL queries;
  its test must assert the bound with `Limits.getQueries()` for a realistic camp.
- **Read camp words, labels and describe data once per request**, never per row or in a loop (#60).
- **Every new Apex class or trigger ships with its `-meta.xml`** (#55). `npm run check:meta` fails
  without one, `npm run check:name-clash` fails on a variable named like a class or static under
  another spelling (Apex ignores case; #46, #48), and `npm run check:reserved-words` on a name that
  is an Apex reserved word (`number`, #46). All run in CI; see `docs/ci-setup.md`.
- **Compile against the test org before pushing Apex:**
  `sf project deploy start --dry-run --source-dir force-app --target-org shoresh-test --test-level NoTestRun --ignore-conflicts`,
  with 0 errors. It runs
  no tests and changes nothing, but it is still a deployment: follow the rule above and run it only when
  no CI run is using the org (during one it would wait on or hold up CI, and compile against that
  branch's code). If the org is busy, push without it: CI's deploy step fails within minutes on a
  compile error, while waiting only loses your place in the queue. It can't catch a clash with a class
  only `main` has deleted, since the org may still hold it. #46 and #48 were pushed with Apex that
  didn't compile.
- **Test setup goes before `Test.startTest()`**, so the code under test gets its own limits; read
  `Limits.getQueries()` (or the bound you care about) before `Test.stopTest()`, and assert async
  results after it.
- **Never build a DmlException by hand in a test** (`new DmlException(...)`): calling `getNumDml()`
  on it throws an UnexpectedException that no catch can stop (2026-12-01). Force a real refusal (a
  DML that fails) or throw a `SchedulingException` instead. `npm run check:reserved-words` fails on one.
- **Every PR also gets the `salesforce-reviewer` agent** (`.claude/agents/salesforce-reviewer.md`,
  read-only) alongside the general review: AppExchange security items, user mode and system-mode
  justification, package hygiene, accessibility, design-guide wording.
