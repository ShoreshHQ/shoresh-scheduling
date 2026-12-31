# Rules for every helper

Your brief says what to do; this says how. `VENTURE-RULES.md` and `CLAUDE.md` still hold.

## Before you start

- Load the skills your brief names. Your report says what each one changed.
- Work in your own worktree in the `worktrees/` folder `VENTURE-RULES.md` names, made from the commit
  in your brief. A reviewer's is detached (`git worktree add --detach <folder> <sha>`), and it
  changes no branch and posts nothing. It pushes nothing but a scratch branch for
  `skills/walk-the-screens`, which it deletes after.
- Make your own folder with `mktemp -d` inside the scratchpad and keep every loose file there.
  Helpers share the scratchpad and have overwritten each other's files.

## On this Mac

- `source ~/.profile` first. Rust: `-j 2` on the command and `--test-threads=2`. Jest:
  `--maxWorkers=2`. Node suites one file at a time: `node --test --test-concurrency=1 <file>`.
  There is no `timeout` command.
- One test suite or heavy job at a time across all sessions (`VENTURE-RULES.md`). Before any test
  run, one file included, and before a Rust build, a WebAssembly build or browser tests: `skills/helper-brief/heavy-lock.sh wait <your worktree's name> "what for"`, run in the
  background: it joins the line, in order of arrival (so keep turns short and split long runs, and
  short jobs aren't stuck behind them), and its end wakes you with the lock yours.
  Go on with other work or end your turn; don't ask again whether it is your turn (`take` is for when
  nobody is waiting, and never jumps the line). Two jobs in one worktree need two names. After:
  `skills/helper-brief/heavy-lock.sh release <the same name>`.
- `wait` ends 0: the lock is yours, and only 0 means go. 3: the holder looks gone, has had it for
  hours, or the lock has no name: tell the coordinator and don't retry. Anything else: not yours.
- Run nothing heavy until `wait` or `take` has given it to you, and never remove the lock by hand:
  `release` refuses one that isn't yours (2026-12-25: a helper still waiting removed another's, and
  two heavy runs overlapped). If its holder looks gone, tell the coordinator, who alone clears it,
  after checking that the named helper and its job have ended.
- Hold the lock for one job at a time, never across a gap, and release it when that job ends: about
  15 minutes at most when others wait (2026-12-24: a held lock looked abandoned for
  16 minutes while three helpers waited; 2026-12-30).
- Before deleting a folder held in a variable, make sure it was made: `D=$(mktemp -d) || exit 1`, then
  `rm -rf "${D:?}"` (2026-12-25: a clean-up line, stopped before it ran, would have deleted the home
  folder had its temporary folder not been made).
- Stop every program you started, by its own process id, never by name (2026-12-25: a kill by name
  could have hit another session's script).
- The Salesforce test org only as `.claude/rules/apex.md` says: the compile dry run whenever no CI
  run is using the org; deploying and running your test classes only on a turn the coordinator gives
  you.

## Proof

- Long random-camp runs and batches of planted mistakes in the Rust core run once, on the final
  code, on GitHub: `skills/engine-proof`. A reviewer writes the patches in its own folder and gives
  the coordinator that folder and the command.
- The full browser walk of the real screens runs on GitHub too, from the pushed branch:
  `skills/walk-the-screens`. So do pictures of a screen and a reviewer's look in a browser: push a
  scratch branch, run it there, download the pictures, then delete the branch (2026-12-25, twice in a
  day: five or more helpers queued up to an hour for the Mac's lock instead). A builder's full walk
  runs there once, only after the piece's own walk passed here on that exact commit (Greg, 2026-12-30); a reviewer's
  look, and a rerun after GitHub's own fault, are not that run. Under the lock, run
  only the one walk you are writing.
- A new walk test passes here first, on its own (`--test-name-pattern`), and so does the mistake planted
  to prove it: a full walk on GitHub is for the real branch, not for finding out where a test should look
  (2026-12-26: four rounds of three full walks went into one button's measurement).
- When a change alters what another open branch's walk expects, walk the two joined before you say
  READY, and name the changed step in your report.
- Plant mistakes only in a clean copy, one at a time, never in working files. Make the
  copy with `mktemp -d`, never in a folder with a fixed name: helpers share one scratch folder. Run the
  tests on the unplanted copy first; until they pass there, a "caught" proves nothing (2026-12-25: a
  helper overwrote another's copy, and both had to plant again). Include kinds you
  didn't think of while building: a time limit removed, a stale copy accepted, a name with markup in
  it, a list or lock count that would pass empty. Report each as caught (by which test) or survived.
- Types, lint and the touched suites run on the committed tree, after the commit and before the
  push, and the commit's own diff is read for anything planted (2026-12-25, #839: a planted mistake
  was committed).
- A test that starts a program has a time limit, and stops the program before deleting its files,
  pass or fail (2026-12-24, #828: Chrome was still writing to its folder, and the job hung for 30
  minutes).

## Before every push

These take seconds and have each cost a full round when left to GitHub:

- `npm run check:old-name`
- `cargo fmt --check` when you changed `core/`
- the lint and types of the part you changed (`cloudflare/` has its own)
- `npx sfdx-lwc-jest -- --maxWorkers=1 scripts/__tests__/protocol-index` when you added or changed a
  protocol rule: it counts Jest and Apex tests only, so a rule only Rust proves needs a Jest test
  that names it (2026-12-25, #866)
- `npx sfdx-lwc-jest -- --maxWorkers=1 rulebook/__tests__/limits` when you named or changed a number in
  `core/`: it lists them all, beside JavaScript's (2026-12-27, #911)
- when you changed a call to Apex or an event a screen fires:
  `npx sfdx-lwc-jest -- --maxWorkers=1 scripts/__tests__/apex-aura-inputs` (a call spells out its
  parameter names) and, in `cloudflare/`, `node --test --import ./test/limit.ts test/seats-open-as-today.test.ts`
  (it runs the seats screen whole and compares what it tells the page) (2026-12-28, #920)
- current `main` is merged in
- on a branch stacked on another, a clash in a file you didn't touch belongs to the branch below:
  take neither side whole, get that branch's own merge (2026-12-24: taking main's whole `ci.yml`,
  `docs/ci-setup.md` and `web.test.ts` dropped the branch below's additions without a clash)

## Finishing

- A builder pushes, opens the pull request and reports at once, without waiting for the checks, so
  the review can start beside them. Then it runs
  `skills/helper-brief/wait-for-run.sh <pr number> <full sha>` in the background, is woken when every
  check on that commit has finished, and fixes what fails. A Mac job cancelled with no steps is
  GitHub's shortage, not your code.
- A piece that joins a batch has no pull request of its own, so it runs the same checks on its branch:
  `gh workflow run ci.yml --ref <branch>`, and reports done only
  when that run is green (2026-12-26: five joined pieces met Code Analyzer, the types and the Worker's
  tests first in the batch, which cost it a round).
- No comments on any pull request (`VENTURE-RULES.md`): what a reader needs goes in its description.
- Wait for a run only with `wait-for-run.sh` (`<run id>` for a run with no pull request): never `gh run watch` or your own loop of questions to
  GitHub (many helpers wait at once, and one rate limit stops them all).
- Make `wait-for-run.sh` the last command of what you run: anything after it (`; echo`, `; gh run view`)
  gives its own answer instead, and a failure looks like a pass (2026-12-28, #935).
- `wait-for-run.sh` ends 0: all passed, and only 0 means go. 1: something failed, read it. 3: a newer
  commit is up, wait for that one. 4: nothing moved for hours, tell the coordinator.
- A failure that cost a round leaves a check or a rule line behind, and the pull request names it on
  a `Stops recurrence:` line.
- Edit the wiki pages your change makes untrue, and leave them uncommitted for the coordinator.
- Nothing goes online, and no setting changes in any account.
- A test of anything that can reach a live service (an account, a network, a deploy) runs with an empty home of its own and stand-ins first on its PATH that note the call and fail, so a planted mistake can't reach the service (2026-12-26: a planted mistake made a real upload).
- Report twice at most: when the pull request is up for review, and when it's done. In between, write
  only if the coordinator alone can unblock you, or a check is red and you can't fix it. A picture
  Greg has to see first is a report of its own. Waiting is not news: start the wait in the
  background and end your turn with one line saying what will wake you
  (2026-12-25: 148 of 348 notices to the coordinator said only "still waiting").
- The connector's copy is built, not committed. Run `node scripts/build-connect.js --bump` only when
  `connect/__tests__/build.test.js` says its version is behind, in one last commit of its own (it
  changes `connect/extension/version.json` and `Connector.resource-meta.xml`). Run `connect/__tests__`
  whenever you touch `connect/`, a screen module the connector loads, or the `lwc` library. Leave the
  number the script gives it: the batch settles it once (2026-12-25: it clashed at every join; on a
  clash take main's two files and run `--bump` again).

Report, most important first: the pull request and commit (copied from git's output); what a camp
person can now do; what was planted and what caught it; choices someone should know about; what was
not checked; and "Not done", which ends empty.
