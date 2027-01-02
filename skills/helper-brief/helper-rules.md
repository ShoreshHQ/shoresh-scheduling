# Rules for every helper

Your brief says what to do; this says how. `VENTURE-RULES.md` and `CLAUDE.md` still hold.

## Before you start

- Load the skills your brief names. Your report says what each one changed.
- Work in your own worktree in the `worktrees/` folder `CLAUDE.md` names, made from the commit
  in your brief. A reviewer's is detached (`git worktree add --detach <folder> <sha>`), and it
  changes no branch and pushes nothing.
- Make your own folder with `mktemp -d` inside the scratchpad and keep every loose file there.
  Helpers share the scratchpad and have overwritten each other's files.

## On this Mac

- `source ~/.profile` first. Rust: cargo from `core/`, `-j 2` on the command and `--test-threads=2`. Jest:
  `--maxWorkers=2`. Node tests one file at a time, in `cloudflare/`:
  `node --test --import ./test/limit.ts --test-concurrency=1 <file>`. There is no `timeout` command.
- Tests and heavy builds take turns: one outside a turn is refused, with the command that gets one.
  `npm run ready` takes its own turns: run it on its own.
- Never remove the lock by hand. If its holder looks gone, tell the coordinator, who alone clears it,
  after checking that the named helper and its job have ended (2026-12-25: two heavy runs overlapped).
- Before deleting a folder held in a variable, make sure it was made: `D=$(mktemp -d) || exit 1`, then
  `rm -rf "${D:?}"` (2026-12-25: a clean-up line, stopped before it ran, would have deleted the home
  folder had its temporary folder not been made).
- Stop every program you started, by its own process id, never by name (2026-12-25: a kill by name
  could have hit another session's script).
- The Salesforce test org only as `.claude/rules/apex.md` says: the compile dry run whenever no CI
  run is using the org; deploying and running your test classes only on a turn the coordinator gives
  you.

## Proof

- Long runs that GitHub can run go in the batch's run there, never in this Mac's queue.
- A reviewer writes its Rust mistake patches in its own folder and gives the coordinator that folder
  and the command (`skills/engine-proof`).
- Browser walks and pictures of a screen: write and fix them here, a new walk test on its own
  (`--test-name-pattern`) with the mistake planted to prove it. `skills/walk-the-screens` says when
  one may run on GitHub.
- When a change alters what another open branch's walk expects, walk the two joined before you say
  READY, and name the changed step in your report.
- Plant by hand with `scripts/plant.mjs` (`--list` for several) and report its last line, which counts
  them; Rust as `skills/engine-proof` says, then read the commit's own diff for one left in. Include kinds you didn't think of while building: a time
  limit removed, a stale copy accepted, a name with markup in it, a list or lock count that would pass
  empty.
- Never a whole suite on the Mac by hand, unless a change really reaches everything: `npm run ready`
  picks what yours reaches.
- A reviewer doesn't rerun what the builder or GitHub ran. It reads their results and runs only its
  own planted mistakes, with the tests that should catch them.
- A test that starts a program has a time limit, and stops the program before deleting its files,
  pass or fail (2026-12-24, #828: Chrome was still writing to its folder, and the job hung for 30
  minutes).

## Checking a piece

Each check runs once (Greg, 2026-12-30): yours here, the whole run on GitHub, for the batch (Greg, 2027-01-01).

- Your piece stays a branch on this Mac; only a batch is pushed. The one exception: a throwaway wip/ branch for the single GitHub walk a piece may have
  after passing here (`skills/walk-the-screens`). Current `main` merged in and everything committed,
  check it with `npm run ready -- --piece`. Run a walk it names for your screen here.
- It starts no long group after one fails (`--keep-going` runs them all). After three rounds on the
  same failure, stop patching and find the cause.
- Never `git push --no-verify`.
- On a branch stacked on another, a clash in a file you didn't touch belongs to the branch below:
  take neither side whole, get that branch's own merge (2026-12-24: taking main's whole `ci.yml`,
  `docs/ci-setup.md` and `web.test.ts` dropped the branch below's additions without a clash)

## Slips that came back, and what stops each

A slip seen twice gets a row; the middle column says what refuses it, and a row goes when its slip can't happen.

| Slip                                                                                                                                  | What stops it                                                                                                                    | Left to you                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| A new worktree had no built engine (77 runs, 2026-12-25 to 2027-01-02)                                                                | `heavy-lock.sh run` takes one from the shelf (`engine.sh`); a test refuses a missing or stale one                                | Build it when the line says the shelf has none                                                            |
| A pipe hid a failed test's exit code (2026-12-31)                                                                                     | `heavy-lock.sh run` refuses a pipe without `set -o pipefail`                                                                     | Read the result line too                                                                                  |
| Shipping waited behind other jobs (three times on 2026-12-31)                                                                         | `heavy-lock.sh`: a `ship-` name goes first (`npm run ready` has its own name, so it does not)                                    | Name a job `ship-` only when it is shipping                                                               |
| A list kept by hand fell behind (the connector's version, `api.md`'s statements)                                                      | `npm run ready` names a stale version first; lint refuses `api.md`, and `protocol-index.js --write` fills it                     |                                                                                                           |
| Copies of the lock script disagreed about whose turn it was, and the Mac stood idle (found in review 2026-12-30; happened 2026-12-31) | `heavy-lock-run.test.js` puts an older copy and the new one in one line                                                          | Give a job priority in its ticket; leave the turn rule alone                                              |
| Tests that can't fail: planted mistakes got past them in most reviews of 2026-12-31                                                   | `npm run ready -- --piece` tries machine-made ones and names each your tests miss; a test file whose tests are all skipped fails | For each it names: a test, or why no camp could tell                                                      |
| A count of planted mistakes was wrong (four on 2026-12-31)                                                                            | `plant.mjs --list` and the machine-made run count their own                                                                      |                                                                                                           |
| Only GitHub refused it (2027-01-01: tests filed under a helper, a proof Windows skips)                                                | `ready` holds the Worker's tests to GitHub's own proof (`ci-split.js`); `frontDoor.js` refuses a proof one system would skip     | What only Windows itself does                                                                             |
| A second job under one name was refused in the background and noticed late (twice on 2027-01-01)                                      | `heavy-lock.sh run` gives it its own turn in line                                                                                |                                                                                                           |
| A test broke when only the wording changed                                                                                            | Lint (`held-words.js`) refuses a sentence held by two tests                                                                      | A short piece of one: check the kind or code of an answer instead                                         |
| A new check had an easy way round (seven reviews, 2026-12-31 and 2027-01-01)                                                          | Nothing can                                                                                                                      | Before review, write the slip three other ways. Prefer one way in, a type, or the real proof to a pattern |
| A claim passed on unchecked: "the test still passes", "that job is hung", a count (five on 2026-12-31)                                | Nothing can                                                                                                                      | Run the test, then commit; give the result line, or say you didn't run it                                 |

## Finishing

- A builder commits and reports its full sha at once.
- Stacks, instead of joining pieces at the end: a piece may start from the tip of a finished,
  unmerged piece instead of `main`. Each is reviewed alone, on its diff against the piece below.
  Independent pieces still run side by side and join the stack when finished. At most four unmerged
  pieces in a stack. The coordinator runs `npm run ready -- --quick` on the top, pushes it as the batch
  with `npm run ready -- --push` and opens one pull request there: the one full run.
- After opening it, run `skills/helper-brief/wait-for-run.sh <pr number> <full sha>` in the
  background: it wakes you when every check on that commit has finished.
- A check failed: read every failed job first. An org check that says its tests were put off
  (`later`) is red until its batch: leave it. A real failure: fix them all together, run the tests that failed
  here, then `npm run ready -- --quick`, and push once. GitHub's own fault or a timing flake, with no code to change (a Mac job
  cancelled with no steps is GitHub's shortage): rerun only the failed jobs on the same commit
  (`gh run rerun <id> --failed`), and record the flake.
- No comments on any pull request (`VENTURE-RULES.md`): what a reader needs goes in its description.
- Wait for a run only with `wait-for-run.sh` (`<run id>` for a run with no pull request): never
  `gh run watch` or your own loop of questions to GitHub (many helpers wait at once, and one rate
  limit stops them all).
- Make `wait-for-run.sh` the last command of what you run: anything after it (`; echo`, `; gh run view`)
  gives its own answer instead, and a failure looks like a pass (2026-12-28, #935).
- `wait-for-run.sh` ends 0: all passed, and only 0 means go. 1: something failed, read it. 3: a newer
  commit is up, wait for that one. 4: nothing moved for hours, tell the coordinator.
- A failure that cost a round leaves a check or a rule line behind, and the pull request names it on
  a `Stops recurrence:` line.
- Edit the wiki pages your change makes untrue, and leave them uncommitted for the coordinator.
- Nothing goes online, and no setting changes in any account.
- A test of anything that can reach a live service (an account, a network, a deploy) runs with an empty home of its own and stand-ins first on its PATH that note the call and fail, so a planted mistake can't reach the service (2026-12-26: a planted mistake made a real upload).
- Report twice at most: when the piece is ready for review, and when it's done. In between, write
  only if the coordinator alone can unblock you, or a check is red and you can't fix it. A picture
  Greg has to see first is a report of its own. Waiting is not news: start the wait in the
  background and end your turn with one line saying what will wake you; a timer that finds nothing
  new is set again without a message. Hand-off notes go in the decision log, not a loose file
  (2026-12-25: 148 of 348 notices to the coordinator said only "still waiting").
- The connector's copy is built, not committed. Run `node scripts/build-connect.js --bump` only when
  `connect/__tests__/build.test.js` says its version is behind, in one last commit of its own (it
  changes `connect/extension/version.json` and `Connector.resource-meta.xml`). Leave the number the
  script gives it: the batch settles it once (2026-12-25: it clashed at every join; on a clash take
  main's two files and run `--bump` again).

Report, most important first: the commit (copied from git's output); what a camp
person can now do; what was planted and what caught it; choices someone should know about; what was
not checked; and "Not done", which ends empty.
