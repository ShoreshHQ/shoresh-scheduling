# Rules for every helper

Your brief says what to do; this says how. `VENTURE-RULES.md` and `CLAUDE.md` still hold.

## Before you start

- Never comment on or review a pull request, in any form (`VENTURE-RULES.md`, "How the work runs").
- Load the skills your brief names. Your report says what each one changed.
- Work in your own worktree, in the shared `worktrees/` folder beside the repo, made from the commit
  in your brief. A reviewer's is detached (`git worktree add --detach <folder> <sha>`), and it
  changes no branch and posts nothing. It pushes nothing but a `wip/` branch for
  `skills/walk-the-screens`, which it deletes after.
- Make your own folder with `mktemp -d` inside the scratchpad and keep every loose file there.
  Helpers share the scratchpad and have overwritten each other's files.

## On this Mac

- `source ~/.profile` first. Rust: `-j 2` on the command and `--test-threads=2`. Jest:
  `--maxWorkers=2`. Node suites one file at a time: `node --test --test-concurrency=1 <file>`.
  There is no `timeout` command.
- One heavy job at a time across all sessions. Before a Rust build, a WebAssembly build or browser
  tests: `skills/helper-brief/heavy-lock.sh wait <your worktree's name> "what for"`, run in the
  background: it joins the line, first come first served, and its end wakes you with the lock yours.
  Go on with other work or end your turn; don't ask again whether it is your turn (`take` is for when
  nobody is waiting, and never jumps the line). Two jobs in one worktree need two names. After:
  `skills/helper-brief/heavy-lock.sh release <the same name>`.
- `wait` ends 0: the lock is yours, and only 0 means go. 3: the holder looks gone, has had it for
  hours, or the lock has no name: tell the coordinator and don't retry. Anything else: not yours.
- Run nothing heavy until `wait` or `take` has given it to you, and never remove the lock by hand:
  `release` refuses one that isn't yours (2026-12-25: a helper still waiting removed another's, and
  two heavy runs overlapped). If its holder looks gone, tell the coordinator, who alone clears it,
  after checking that the named helper and its job have ended.
- Hold the lock for one job at a time, never across a gap, so others can take a turn (2026-12-24: a
  held lock looked abandoned for 16 minutes while three helpers waited).
- Before deleting a folder held in a variable, make sure it was made: `D=$(mktemp -d) || exit 1`, then
  `rm -rf "${D:?}"` (2026-12-25: a clean-up line, stopped before it ran, would have deleted the home
  folder had its temporary folder not been made).
- Stop every program you started, by its own process id, never by name (2026-12-25: a kill by name
  could have hit another session's script).
- The Salesforce test org only on a turn the coordinator gives you, and only as
  `.claude/rules/apex.md` says.

## Proof

- Long random-camp runs and batches of planted mistakes in the Rust core run once, on the final
  code, on GitHub: `skills/engine-proof`. A reviewer writes the patches in its own folder and gives
  the coordinator that folder and the command.
- The full browser walk of the real screens runs on GitHub too, from the pushed branch:
  `skills/walk-the-screens`. So do pictures of a screen and a reviewer's look in a browser: push a
  `wip/` branch, run it there, download the pictures, then delete the branch (2026-12-25, twice in a
  day: five or more helpers queued up to an hour for the Mac's lock instead). Under the lock, run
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
- Never a whole suite on the Mac by hand, unless a change really reaches everything: `npm run ready`
  picks what yours reaches. Read the commit's own diff for anything planted before you push
  (2026-12-25, #839: a planted mistake was committed).
- A reviewer doesn't rerun what the builder or GitHub ran. It reads their results and runs only its
  own planted mistakes, with the tests that should catch them.
- A test that starts a program has a time limit, and stops the program before deleting its files,
  pass or fail (2026-12-24, #828: Chrome was still writing to its folder, and the job hung for 30
  minutes).

## Before every push

Greg, 2026-12-30: each check runs once, and nothing goes to GitHub that could fail there. GitHub
confirms a change; it is not where we find out it is broken (`docs/ci-setup.md`, "Run once").

- Current `main` merged in, everything committed, then `npm run ready`. Push only when it says
  Ready. It takes the lock itself, so don't hold it. It doesn't run Windows, Linux, the Apex tests or
  the full browser walk, and it names them; a walk it names for your screen is worth running alone.
- While building in `cloudflare/` or `screens/`, check types and lint only with the two whole
  commands, run in `cloudflare/`: `npm run types` and `npm run lint` (one `tsc -p` leaves out
  `screens/`, 2026-12-30). `ready` runs both.
- It runs everything it picked and lists every failure at once, each with the command that reruns
  it. Fix and rerun here until it passes; only then push. After three rounds on the same failure,
  stop patching and find the cause.
- In a stack, name the piece below once (`npm run ready -- --base <branch>`; this clone remembers
  it) and only what is new above it is checked. The piece below must have passed on its tip and be
  merged into yours. A fix low down is run there, then merged upward.
- Never `git push --no-verify`. To save unfinished work, or for a throwaway branch, push to
  `wip/<name>`. No pull request is ever opened from a `wip/` branch.
- On a branch stacked on another, a clash in a file you didn't touch belongs to the branch below:
  take neither side whole, get that branch's own merge (2026-12-24: taking main's whole `ci.yml`,
  `docs/ci-setup.md` and `web.test.ts` dropped the branch below's additions without a clash)

## Finishing

- A builder pushes its branch and reports at once. Pushing a branch with no pull request starts no
  check. The pull request is opened after the review, with the findings fixed, so one run on GitHub
  covers the final code. A single piece Salesforce would see goes on a `batch/` branch from the start.
- Stacks, instead of joining pieces at the end: a piece may start from the tip of a finished,
  unmerged piece instead of `main`. Each is reviewed alone, on its diff against the piece below, and
  none has its own pull request. Independent pieces still run side by side and join the stack when
  finished. At most four unmerged pieces in a stack. The coordinator runs
  `npm run ready -- --base main` on the top and opens one pull request there (a `batch/` branch when
  Salesforce can see any of it): the one full run.
- After opening it, run `skills/helper-brief/wait-for-run.sh <pr number> <full sha>` in the
  background: it wakes you when every check on that commit has finished.
- A check failed: read every failed job first. A real failure means `ready` missed something: fix
  them all together, get `ready` to pass, push once, and teach `scripts/ready.js` that kind of failure
  where it can be taught. GitHub's own fault or a timing flake, with no code to change (a Mac job
  cancelled with no steps is GitHub's shortage): rerun only the failed jobs on the same commit
  (`gh run rerun <id> --failed`), and record the flake.
- Wait for a run only with `wait-for-run.sh`: never `gh run watch` or your own loop of questions to
  GitHub (many helpers wait at once, and one rate limit stops them all).
- Make `wait-for-run.sh` the last command of what you run: anything after it (`; echo`, `; gh run view`)
  gives its own answer instead, and a failure looks like a pass (2026-12-28, #935).
- `wait-for-run.sh` ends 0: all passed, and only 0 means go. 1: something failed, read it. 3: a newer
  commit is up, wait for that one. 4: nothing moved for hours, tell the coordinator.
- A failure that cost a round leaves a check or a rule line behind, and the pull request says which.
- Edit the wiki pages your change makes untrue, and leave them uncommitted for the coordinator.
- Nothing goes online, and no setting changes in any account.
- A test of anything that can reach a live service (an account, a network, a deploy) runs with an empty home of its own and stand-ins first on its PATH that note the call and fail, so a planted mistake can't reach the service (2026-12-26: a planted mistake made a real upload).
- Report twice at most: when the branch is pushed for review, and when it's done. In between, write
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
