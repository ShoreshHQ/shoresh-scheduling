# Shoresh

Loaded for every session under `~/Dev/Shoresh`: `~/Dev/Shoresh/CLAUDE.md` imports this file
(change it here, in a PR). Each repo adds its own `CLAUDE.md`.

Shoresh is Greg's venture for camps and community organizations: a free camp-scheduling app on
the Salesforce AppExchange (step 1), then a freemium operations app (step 2), then a
Person Relationship Management platform that replaces the stack of separate SaaS tools a
camp or community organization runs today (step 3). The strategy lives in the wiki
(`~/Dev/wiki`, start at `index.md`; the build log is `projects/shoresh-scheduling-sf.md`).

## Goal and the check that decides "done"

- A change is done when CI passes on its latest commit, an independent review has read it (and
  the `salesforce-reviewer` agent, when Salesforce can see the change), and it behaves the way a
  camp director expects.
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
  run side by side, not in a queue: agents, workflows or sessions, started
  without asking first. If a check or a way of working is slow, find a better one and switch, saying
  what changed. Quicker never means less proof or less safety: every rule here still holds.
- **Prove each thing once, in the right place.** Builders run the quick checks as they go; the long
  random-camp and deliberate-mistake runs happen once, on the final code, on GitHub's machines. The
  independent reviewer reads every line and hunts where those runs are weakest, rather than
  repeating them. A rule a compiler or linter can enforce is moved there, so nobody checks it by hand.
- Before asking Greg for a yes, check that you can do it, and say what it is, what it costs and what it
  touches. A yes covers only what that question showed (Greg, 2026-12-31).
- What Greg rules in or out holds on every screen of both apps, unless they name one. A plan says what
  it leaves out (Greg, 2026-12-31). (Both apps: the Salesforce one and the online one.)
- Before you stop to wait, check that something will wake you: your place in line, a running job, or a
  timer of 30 minutes at most. Keep hand-off notes as you go, not at the end (Greg, 2026-12-31).
- **A nested session does one task, then closes** (Greg, 2026-12-31). Its brief says what ends it. Once
  that is done (a build's includes its review fixes and join), the coordinator checks its work is committed
  and archives it in the same turn, and only then takes over any runs or merge left (unfinished building
  goes to a new helper): until then its helper can wake and stop your jobs. No notes to a finished session.
- One coordinator session talks and plans with Greg. Each build piece gets its own working
  session, worktree and branch; only a batch is pushed (`docs/ci-setup.md`). The coordinator checks, merges, and builds no features itself
  (Greg, 2026-10-16, 2026-12-30).
- **No agent comments on a pull request**, in any form: when something is wrong, fix it, or send
  it to whoever is fixing it (Greg, 2026-12-30).
- **One test run at a time on this Mac, across all sessions** (Greg, 2026-12-30): every test run,
  one file included, and every heavy build (Rust, WebAssembly, the app's build before a walk) goes
  through `skills/helper-brief/heavy-lock.sh run`; the worker limits still apply.
- Helpers are for build pieces, independent review, and noisy searches, split by what each
  needs to know, never by job title. At most 2 to 4 helpers whose work builds or tests on this Mac
  are open at once (their runs still take turns); those who only read, or whose heavy work runs on
  GitHub, don't count.
- **Pause to look at the architecture at set points** (Greg, 2026-12-24: "every now and again we need
  to pause and make sure that our architecture and the system around the code base and the way that
  the code is operating is working as expected and improving it"). Run `npm run architecture:loop`
  (`skills/architecture-check`) when a module's last piece merges, and before a large move. The
  coordinator starts it unasked; it runs beside other work and stops it only for a real mistake.
- **Every helper starts from `skills/helper-brief`**: how to brief it, which skills it loads (at most
  three; Greg, 2026-12-24) and its rules. A helper whose brief doesn't name them reads
  `skills/helper-brief/helper-rules.md` before anything else. The coordinator checks its report
  says what each skill changed.
- A helper quiet for 30 minutes gets its PR's CI checked by the coordinator (2026-11-01: a failure
  sat unseen for 4 hours).
- While work runs, the coordinator alone sends Greg one plain line every 45 minutes (what finished,
  what is running, what it waits for); otherwise he gets a message only for a decision, a finished
  piece or a correction, and each question once (2026-12-24, 12-30).
- **Greg's corrections travel** (2026-12-30): whoever hears one records his exact words, with the
  date, in the file that holds the rule, adds no exception and tells the coordinator, who tells every
  running session and fixes the rule at its source in the same step.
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
- "Passed", "removed" or "done" quotes the command's own result line (2026-12-30), and "live", "full" or
  "abandoned" says what was opened to see it (Greg, 2026-12-31); for Jest that is
  `Test Suites:`, since a suite that fails to load shows no failing test. A test counts as cover only
  if it goes through the tool itself, and a failure is "load" only if the same test passes in CI. A
  long background job gets its own time limit and stops the processes it started.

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
without `--maxWorkers`; and merging a PR whose checks failed or are still running. The git
hook in `~/Dev/dotfiles/githooks/pre-push` runs `npm run lint` before every push. If either
blocks you, follow its message; don't route around it.
