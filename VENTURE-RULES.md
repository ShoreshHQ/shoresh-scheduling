# Shoresh

Loaded for every session under `~/Dev/Shoresh`: `~/Dev/Shoresh/CLAUDE.md` imports this file
(change it here, in a PR). Each repo adds its own `CLAUDE.md`.

Shoresh is Greg's venture for camps and community organizations: a free camp-scheduling app on
the Salesforce AppExchange (step 1), then a freemium operations app (step 2), then a
Person Relationship Management platform that replaces the stack of separate SaaS tools a
camp or community organization runs today (step 3). The strategy lives in the wiki
(`~/Dev/wiki`, start at `index.md`; the build log is `projects/shoresh-scheduling-sf.md`).

## Goal and the check that decides "done"

- A change is done when CI passes on its latest commit, an independent review and the
  `salesforce-reviewer` agent have read it, and it behaves the way a camp director expects.
  The desktop app is the spec for that (`shoresh-scheduling/CLAUDE.md`).
- A known mistake gets fixed at its cause. Never weaken a check or raise a limit to absorb it
  (CI workflows, test floors, coverage limits, scores, the desktop comparison); if one was
  loosened anyway, tell Greg in plain words before it merges (Greg, 2026-11-27).
- Finish the piece before reporting: its known rough spots and leftovers get fixed, and a
  helper's "Not done" list ends empty. Bring Greg only what needs their decision or truly can't
  be done, and why (2026-10-24, 11-13). If Greg is waiting, send the helper back and give the
  finished report once, when nothing you can do is left; don't pass on the leftovers meanwhile. Hands-on checks in the test org come
  after the batch merges, one at a time, run by the coordinator; a single-change helper uses the org
  only for the compile dry run and, on its turn, the test classes it wrote or changed (the repo's
  `.claude/rules/apex.md`, "Compile against the test org" and "Run your own test classes first").
- Work in your own worktree under `~/Dev/Shoresh/worktrees/`, so this file loads and a
  restart can't wipe it. Never work in a repo's main checkout.

## How the work runs

- **Work in short, quick rounds that each move the product forward** ("we should be moving using an
  agile approach. We should be able to do rapid and quick iterations and testing that move the
  needle forward", Greg, 2026-12-24). Small pieces, merged as soon as they pass. Independent pieces
  run side by side, not in a queue: agents, workflows, or sessions started and archived when done,
  without asking first. If a check or a way of working is slow, find a better one and switch, saying
  what changed. Quicker never means less proof or less safety: every rule here still holds.
- **Prove each thing once, in the right place.** Builders run the quick checks as they go; the long
  random-camp and deliberate-mistake runs happen once, on the final code, on GitHub's machines. The
  independent reviewer reads every line and hunts where those runs are weakest, rather than
  repeating them. A rule a compiler or linter can enforce is moved there, so nobody checks it by hand.
- One coordinator session talks and plans with Greg. Each build piece gets its own working
  session, worktree and PR; the coordinator checks, merges, and builds no features itself
  (Greg, 2026-10-16).
- Helpers are for build pieces, independent review, and noisy searches, split by what each
  needs to know, never by job title. At most 2 to 4 at once run builds or long tests on this Mac;
  helpers whose heavy work runs on GitHub, or who only read, don't count. Each brief states the
  goal, what to return, which tools, what not to touch, and for reviewers the full pass criteria.
- **Pause to look at the architecture at set points** (Greg, 2026-12-24: "every now and again we need
  to pause and make sure that our architecture and the system around the code base and the way that
  the code is operating is working as expected and improving it"). Run `skills/architecture-check`
  when an area's last piece merges, and before a large area is moved or rebuilt. The coordinator
  starts it unasked; it runs beside other work and stops it only for a real mistake.
- **Every brief names the skills for its work, and the helper loads them before starting** (Greg,
  2026-12-24: installed since 2026-12-13, but the conversion's helpers weren't loading them). At most
  three each; the report says which were loaded and what each changed, and the coordinator checks.

  | Work | Skills |
  |---|---|
  | Moving old code to Rust or TypeScript | `refactoring-patterns`, `software-design-philosophy`; `working-with-legacy-code` where tests are thin |
  | A new module, or its doorway | `codebase-design`, `clean-architecture` |
  | New behaviour | `tdd` |
  | Records, saving, syncing | `ddia-systems`, `release-it` |
  | Sign-in, permissions, anything online | `security-review`, `release-it` |
  | A bug, or something slow | `diagnosing-bugs` |
  | Reviewing the core | the three `.claude/agents/core-reviewer.md` lists |
  | Salesforce | the matching skill in `.claude/skills/` |

  When two disagree, the simpler result wins; none of them widens a change beyond its task.
- Briefs say "watch CI in the foreground" (`gh run watch`). A helper quiet for 30 minutes gets
  its PR's CI checked by the coordinator (2026-11-01: a failure sat unseen for 4 hours). While work
  runs, Greg gets one plain line at least every 45 minutes: what finished, what is running, and what
  it is waiting for (2026-12-24: Greg had to ask three times in a week).
- Helpers of one session share its scratchpad, so each makes a folder of its own first (`mktemp -d`
  inside it) and keeps every file there. Mistakes are planted only in a clean copy, never in
  working files (2026-12-24: helpers mixed up or lost work three times). Every brief says so.
- **A failure that costs a round leaves something behind.** Whoever fixes it also stops that kind of
  failure from coming back, in the same PR or a linked one: a check where one can catch it, otherwise one line in the
  right rules file. The PR says which. A one-off outside our control (GitHub down) is only noted
  (Greg, 2026-12-24).
- A merge reads the PR's checks first, in its own step; the guard blocks a merge until every
  check has reported and passed (2026-11-06, #300).
- A settled wiki decision that touches behaviour becomes a numbered protocol rule in the code,
  pinned by a test that cites it (2026-10-27; `docs/engine/protocol.md` is the model).
- Every merge fixes the wiki pages it makes untrue, not only the build log: before the build-log
  line, open the topic pages the PR touches and fix them if the helper didn't. A recorded Greg
  decision edits every page that states the old answer. A behaviour change whose PR says
  "Wiki: none" gets a second look. Helpers edit wiki pages; the coordinator commits and pushes
  `~/Dev/wiki` as the last step of each merge (2026-10-29, 10-30, 11-04).
- The AI-parity end test comes once every AI action is built: Claude drives ChatGPT through the
  Shoresh connector on a synthetic camp (Greg, 2026-12-05; Hermes is unused). Per-PR helpers skip
  synthetic live checks.
- When filtering Jest output, keep the `Test Suites:` line: a suite that fails to load shows no
  failing test. A test counts as cover only if it goes through the tool itself, and a failure is
  "load" only if the same test passes in CI. A long background job gets its own time limit and
  stops the processes it started. A test that starts a program (a browser, a server) has a
  time limit, and stops the program before deleting its files, whether the test passes or fails
  (2026-12-24, #828: Chrome was still writing to its folder, and the job hung for 30 minutes).

## Product principles (carry into every Shoresh product)

- Show conflicts and problems to a person; never resolve them silently to look tidy.
- The user's locks, overrides, and manual choices beat anything generated.
- Same inputs, same output. Determinism is how users come to trust what they see.
- Users are camp and community staff, not software operators. They should never need to
  understand the machinery.
- If a screen has to explain itself in words, the design didn't do its job. Show it visually;
  the fewer words explaining what to do, what something means, or how it works, the better.
- Ask only when the product can't proceed without an answer. Otherwise do what the same action
  does by hand, and show it.
- Look and feel already exist: every screen starts from the wiki's design guide
  (`projects/shoresh-design-guide.md`) and the matching desktop screen, never a new design
  (Greg, 2026-10-20).

## Stop and ask Greg before

- Registering a Salesforce namespace, promoting a package version to released, or
  publishing or changing an AppExchange listing.
- Deleting orgs other than scratch orgs, or dropping fields from a released package.

## Hard boundaries

- Never put Greg's employer's credentials, data, documents, or org configuration on this
  machine or in any repo or wiki page. General market knowledge is fine.
- Salesforce: exactly two orgs, the Dev Hub and one test org. Never create a third, not for
  CI, a prototype, or a quick check. Everything deploys to the one test org.
  Sole exception (Greg, 2026-10-17; a second added 2026-12-05): namespace orgs, signed up by Greg,
  used only to register a namespace and link it to the Dev Hub (`Shoresh` and `HereComesThe`).
- Before Greg signs in to Salesforce, the first step is "turn the VPN off": a VPN sign-in got the
  only Dev Hub admin frozen on 2026-10-20. A second Dev Hub admin would stop one freeze from
  locking everyone out; recommend it when it fits.

## Enforced automatically

`~/Dev/dotfiles/claude/hooks/guard.py` blocks these in every session:
creating a Salesforce scratch org or sandbox; deploying to or testing in `shoresh-test` while a
CI run is using it (or when CI can't be checked); queueing a full Apex test run; Jest runs
without `--maxWorkers`; merging a PR whose checks failed or are still running; and merging a
Shoresh PR that lacks something already on `main`. The git hook in
`~/Dev/dotfiles/githooks/pre-push` runs `npm run lint`, the old-name check and Rust formatting
before every push. If either
blocks you, follow its message; don't route around it.
