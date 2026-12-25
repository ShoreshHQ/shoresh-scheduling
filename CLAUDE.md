# Shoresh Scheduling

Step 1 of Shoresh: a free, Salesforce-native day-camp scheduling app. Design, glossary, and
decisions live in the wiki (`~/Dev/wiki`: `projects/shoresh-scheduling-sf.md`, its build log,
`projects/shoresh-scheduling-data-model.md`, `decisions/`). Read the build log before starting.

- **Org names:** the Dev Hub is `shoresh-devhub`, the test org is `shoresh-test`. Never
  create another, for any reason (`VENTURE-RULES.md`). Everything deploys to the test org. See `docs/ci-setup.md`.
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
- **Merging is by hand** (Greg, 2026-10-16): a PR is merged (merge commit, never squash) only after every check passes
  on its latest commit and an independent review is done. GitHub auto-merge stays off: it
  would not wait for the review.
- **Batches are for Salesforce changes, or for several ready changes at once** (Greg, 2026-11-24,
  2026-12-24): in CI, only a `batch/` pull request uses the test org. A change whose org check says `docs`
  merges by itself once it contains current `main`, every check has passed on that commit, and its
  review is done; its changelog and wiki edits go with it. One that says `later` is never merged on
  its own: the coordinator merges ready changes into a `batch/` branch and merges that once it is
  green (`docs/ci-setup.md`, "Salesforce changes go in as batches").
- **Never queue a full Apex test run in shoresh-test** (no `--test-level RunLocalTests`, no
  `sf apex run test` without `--synchronous`). The org allows 500 queued test-class runs per rolling
  24 hours, and past that every queued run fails at once. Run tests one class at a time with
  `sf apex run test --synchronous --class-names <Class> --target-org shoresh-test`; those don't count.
  CI runs every class that way (`scripts/run-apex-tests.mjs`, see `docs/ci-setup.md`).
- **Don't use shoresh-test while a CI run is using it.** CI runs take turns with each other, but
  not with sessions. Before deploying or running tests there, check
  `gh run list --repo ShoreshHQ/shoresh-scheduling --status in_progress` (and `--status queued`), and
  wait until no "Scratch org deploy and Apex tests" job is running.
- **Salesforce skills** in `.claude/skills/` are a vetted copy of Salesforce's sf-skills
  (`.claude/skills/SOURCES.md`). Each starts with "Shoresh overrides (these win)": those lines,
  this file and `.claude/rules/` beat the skill text. Never install sf-skills plugins. The links
  beside them lead to our own skills in `skills/`.
- **Apex and field-name lessons are in `.claude/rules/`** (`apex.md`, `names.md`); they load when
  matching files are touched. If they haven't loaded, read them before changing those files. Every
  reviewer reads them in full alongside the diff.
- **A PR Salesforce can see also gets the `salesforce-reviewer` agent**
  (`.claude/agents/salesforce-reviewer.md`, read-only) alongside the general review: AppExchange
  security items, user mode and system-mode justification, package hygiene, accessibility,
  design-guide wording. One whose org check says `docs` skips it (Greg, 2026-12-24) and still gets
  its independent review; anything online also gets a security and accessibility review. In doubt,
  it gets the Salesforce review.
