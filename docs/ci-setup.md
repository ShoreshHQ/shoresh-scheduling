# Salesforce orgs and CI setup

**Rule (Greg, 2026-10-16): exactly two Salesforce orgs. Never create a third.**

| Org                                    | Alias            | Used for                                                                                                  |
| -------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------- |
| Dev Hub (Greg's Developer Edition org) | `shoresh-devhub` | The main org: owns the test org, and later the package                                                    |
| The test org                           | `shoresh-test`   | Everything else: the automatic org checks (batches, nightly), Claude sessions, and Greg trying things out |

No extra orgs for experiments, prototypes, or parallel checks: those deploy to the test org too.
The scripts enforce this: `scripts/renew-test-org.sh` deletes the old test org before creating
the new one and refuses to run if any other test org exists, and `scripts/try-in-test-org.sh`
deploys to the existing test org instead of creating one.

## How the checks use it

The "Scratch org deploy and Apex tests" check logs in to the test org with the encrypted secret
`SFDX_AUTH_URL_CI`, deploys, and runs the Apex tests needed, but only for a `batch/` pull request,
the nightly run on main and a run started by hand (all below). One check at a time, so two
pull requests never deploy over each other. Tests run one class at a time (see below). Because
the test org is also used by hand, the
deploy ignores change-tracking conflicts: the repository is always what should end up in the org.

### Salesforce changes go in as batches (Greg, 2026-11-24 and 2026-12-24)

Only a pull request from a `batch/` branch uses the test org, and every change goes in through one,
docs-only ones too (Greg, 2026-12-30: "nothing goes to github that could fail"). Any other pull
request's org check never touches the org and says `docs`, green (nothing the org sees changed), or
`later`, red, since its tests were put off (the org would see it, or it is stacked on another branch).

Before batches, each pull request took its own 45-to-65-minute turn, and every merge sent the others
back for another (2026-11-23).

A merge needs current `main` in the branch because GitHub tests a pull request against `main` as
it was when the run started, and a re-run uses that same copy (2026-12-24: batch #829 was green,
but not with #818, and broke `main`). GitHub itself holds this: a second ruleset on main, P2, has
no bypass list, so `--admin` can't skip it. It refuses a merge while the branch is behind `main`
or while any of these four hasn't passed on its latest commit: "LWC Jest and Code Analyzer", "Connector on
macos-15", "Core engine on macos-15" (skipped counts as passed) and "Scratch org deploy and Apex
tests". Rename one of those jobs and P2 must change with it, or nothing can merge.

How the coordinator puts a batch in:

1. Each change is ready: committed on this Mac, `npm run ready -- --piece` passing, its reviews done and fixed.
   It has no pull request and no GitHub run of its own.
2. Make `batch/<yyyy-mm-dd>-<n>` from the latest main and merge each ready branch into it
   (`git merge --no-ff`), in the order its track needs; a stack goes in as its top branch, which
   holds the pieces below ("Stacks", under "Run once"). The connector's copy isn't in git, so only its
   version can clash (`connect/extension/version.json`, with `Connector.resource-meta.xml`): take main's
   side of both, run `node scripts/build-connect.js --bump` once, and commit those two files.
   Any other clash: leave that change out and send it back to its track.
3. Add the batch's line to `CHANGELOG.md` under Unreleased (Added, Changed, Fixed or Security):
   what changed, in a camp director's words, with the date and the batch number. A batch of only
   CI, tests or docs a director never sees adds none. Run `npm run ready`, push with `npm run ready -- --push`
   (rule CI-15), then open a pull request from the batch branch to main listing each change in it. Copy in every line their descriptions or reports hold for a
   check ("Old-name allowlist widened: ...", "Limit loosened: ...", "Stops recurrence: ..."): it reads the batch's own (#892 lost a round to this). It runs every check, the test org included, judged against main as above.
4. Green: merge the batch pull request with a merge commit, never squash
   (`gh pr merge <n> --merge --admin --match-head-commit <sha>`). main's ruleset (P1) refuses an
   ordinary merge; only someone on its bypass list going around it can update main, so the
   coordinator merges a green batch with `--admin` (Greg, 2026-12-16: "Yes to you doing it"). That
   skips no check: P1 requires none, P2 can't be skipped, and the merge guard on Greg's Mac still refuses a batch until every check
   has reported and passed. If it is behind `main`, merge `main` in and let the checks run again. Each pull request in it shows as
   merged, since its commits are now on main; close any that doesn't: the batch's description lists the pieces.
5. Red: find which change broke it, remake the batch without it, and send it back to its track.
   A change pushed again after joining a batch also means remaking the batch.

Changes a director can see still get their hands-on check on the test org after the merge, one
at a time.

### How much of the test org a pull request needs

`scripts/ci-pr-category.js` picks `docs`, `screen` (deploy, no Apex tests), `full` or `reused`
(CI-14), and outside a `batch/` branch `screen` and `full` become `later` (red, put off).
`scripts/ci-apex-tests.js` picks which Apex classes a `full` pull request runs; both headers say how,
the check's summary says which it chose and why, and in doubt it runs everything.
The org job installs the npm packages only to build the connector's copy.

### The nightly full run on main (the safety net)

A merge to main runs only the quick check ("LWC Jest and Code Analyzer") and the Mac checks, and neither
repeats a pull request run on the same files (CI-12, below), nor what a full check recorded before the push (CI-15). The quick check is a summary:
it passes only when its jobs, run side by side, pass ("LWC Jest" (which gathers its three parts), "LWC Jest, as if the
package had its namespace", "Code Analyzer and Apex file checks", and "Connector on ..." for Linux and
Windows); open the red one to see why. Every night at 07:15 UTC
(03:15 New York time in summer, 02:15 in winter) the full check runs on main: deploy and every
Apex test. Whatever a pull request skipped (all Apex tests for `docs` and `screen`, the ones its
change can't reach for `full`) is tested by the next morning. So is whatever stood on a computer's
own full check: `ci.yml` and `ci-mac.yml` run whole then, on GitHub's machines, the one time a day. It
waits its turn for the test org like any pull request, and tests `main` as it is when its turn
comes, not as it was when the run was created (below, rule CI-8).

A failed nightly run shows as a red run in the repository's **Actions** tab (filter by event
"schedule"); GitHub also emails whoever last changed the schedule. The coordinator session
checks the latest nightly run of all three workflows each morning:
`gh run list --repo ShoreshHQ/shoresh-scheduling --event schedule --limit 3`.

To start a full run by hand (for example right after a risky merge): **Actions** tab → **Salesforce test org** →
**Run workflow** → branch `main` → **Run workflow**, or
`gh workflow run ci-org.yml --repo ShoreshHQ/shoresh-scheduling --ref main`.

GitHub turns scheduled runs off after 60 days with no commits to the repository; the Actions tab
then offers to turn it back on.

### Waiting in line for the test org

When several pull requests are open, their checks take turns: the rest wait (shown as
"Waiting" / "Pending" on the pull request) and start in the order they arrived. Nothing needs
pushing again. This is the `queue: max` setting on the check in `.github/workflows/ci-org.yml`,
which lets up to 100 checks wait.

Without it, GitHub lets only **one** check wait: when a third arrived, the waiting one was
cancelled ("Canceling since a higher priority waiting request for shared-test-org exists"),
and with five or six pull requests open, checks kept getting cancelled (2026-10-17).

Pushing again to a pull request still cancels that pull request's older check; only the newest
version of each pull request is checked. A `docs` pull request doesn't join the line at all.

**One line for every trigger, and the current code (rule CI-8; 2026-12-09).** The org check of a
`batch/` pull request, the nightly run and a by-hand run all wait in the same line
(`shared-test-org`), so two never deploy or test in the org at once. The line is set on the org
check alone (a `concurrency` block on that job), not on the whole workflow, on purpose: the
workflow's own group exists to cancel an older run of the same pull request after a new push. The workflow group also carries the run id for a
nightly or by-hand run, so a second by-hand run can't replace a waiting one (GitHub keeps one waiting
run per group). No other run ever cancels a waiting check: `queue: max` keeps every one in the org
line (only a new push to the same pull request replaces its own older run).

A run that waits can wait an hour or more, and `main` moves meanwhile. On 2026-12-09 the nightly run
was created on the old `main`, waited behind batch #690, and when its turn came deployed that old
code over the batch just merged, leaving the org behind `main`. (The two did not overlap: the
nightly started two seconds after the batch ended.) So a nightly or by-hand run does not test the
commit it was created on. Its checkout step in the org check takes its branch (`main`) as it is when
the job starts, and the next step prints which commit that was, in the log and the run summary
("Commit tested"). A `batch/` pull request still tests its own commit.

## Numbered CI rules

Rules a guard holds, each with a test that names its number (as the protocol's statements are
proved, `docs/protocol/README.md`). A guard run from the base branch's copy can't be loosened by
editing that guard in the pull request it judges. The workflow itself is the pull request's own,
though: a pull request that edits a file in `.github/workflows/` could drop a step or change what runs,
so review reads every workflow change.

| Rule  | Statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Guard                                                                                                                               | Test                                                                                                                     |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| CI-1  | A pull request that changes a class a trigger calls, or any class such a class uses (directly or through others), MUST run every Apex test class: a test reaches a trigger by saving a record, never by naming it, so the name chain can't find those tests (2026-11-29: 22 of the 30 classes the triggers call selected no test).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `scripts/ci-apex-tests.js` (base branch's copy)                                                                                     | `scripts/__tests__/ci-apex-tests.test.js`                                                                                |
| CI-2  | A pull request MUST NOT lower a floor in `scripts/apex-coverage-floors.json` or add a class to it (a class not in it needs 90%); it may raise one or take a class out. A renamed class keeps its floor only through an entry in `scripts/apex-coverage-floors-renames.json` (old name -> new name; Greg, 2026-12-05: "Yes, carry it over"): the old name gone from the floors file and from `force-app`, the new name with no floor and no class on the base branch, and the same floor. Every floor MUST be a whole number from 0 to 89 (under `MIN_CLASS_COVERAGE`): a class at 90% or more leaves the file, and the runner refuses any other value (it imports the guard's `goodFloor`). Nor may it lower `MIN_COVERAGE` or `MIN_CLASS_COVERAGE` in `scripts/run-apex-tests.mjs`, or point its `FLOORS_FILE` at another file. Other changes to the runner's logic are review's to read.                                                                                                                                                                                                                                                            | `scripts/apex-coverage-floors-guard.js` in "Code Analyzer and Apex file checks", base branch's copy against the base branch's files | `scripts/__tests__/apex-coverage-floors-guard.test.js`                                                                   |
| CI-3  | Every call a screen makes to an imported Apex method (and every `@wire`'s parameters) MUST send exactly that method's parameter names: Salesforce drops a name the method doesn't take, and the parameter arrives empty with no error. A call whose function is handed on (an adapter, a helper) or given a variable can't be read, nor what a `...spread` holds (the names beside it are checked), so none MAY be left in a screen: where it is handed on, the call is spelled out with the method's names (`publish: ({ scheduleId, seenRevisions, seenPublishedId }) => publish({ scheduleId, seenRevisions, seenPublishedId })`), or a comment above it says why it is right as it is (2026-11-30: 16 such calls, Publish and Restore among them, were checked nowhere). The step before an adapter's wrapper is checked the same way: every `adapter.publish({...})` (and each other call to a `weekAdapter.js` wrapper) MUST send each name a wrapper of that name takes, and no name none of them takes.                                                                                                                                       | `scripts/apex-aura-inputs.js`                                                                                                       | `scripts/__tests__/apex-aura-inputs.test.js`                                                                             |
| CI-4  | Every class or trigger outside the tests that uses system mode MUST be named in the register of `docs/security-review/reviewer-notes.md` (the notes the security reviewer checks Shoresh against: the first name of an item in its Where column; a name in parentheses or prose doesn't count), and its count of system-mode sites MUST equal its pin in `scripts/system-mode-sites.json`, so a new site in a registered class needs its reason added too. System mode: `SYSTEM_MODE`; a `Database.*` read or save (cursors, Immediate and Async saves included) or `Search.query`/`find`/`suggest` without `USER_MODE`; `Database.emptyRecycleBin`; a save statement (`insert rows;`, `update(rows);`, after a brace-less `do` too) not `as user`; a query without `WITH USER_MODE`; `Database.getDeleted`/`getUpdated`, `Approval.process`/`lock`/`unlock`, `Flow.Interview`; `without sharing`; `inherited sharing` other than the four inner classes the notes name (modifiers in any order). And every top-level class, and every inner class Salesforce starts on its own (Queueable, Batchable, Schedulable, Finalizer), MUST say its sharing. | `scripts/system-mode-register.js` in "Code Analyzer and Apex file checks"                                                           | `scripts/__tests__/system-mode-register.test.js`                                                                         |
| CI-5  | No permission set Shoresh ships MAY grant an org-wide power: `<userPermissions>`, `<customSettingAccesses>`, `<customMetadataTypeAccesses>`, `<externalCredentialPrincipalAccesses>`, `<externalDataSourceAccesses>`, `<customPermissions>`, `<flowAccesses>`, `<pageAccesses>`, `<emailRoutingAddressAccesses>`, `<servicePresenceStatusAccesses>`, `<agentAccesses>`, or View All Fields, View All or Modify All on any object. The one exception: Shoresh Scheduler's View All and Modify All on `Season__c` (a camp is the organization, so everyone with Shoresh sees every season). Any other need goes on the test's allow-list, by set and grant, with its reason.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | the test itself, on every permission set in the folder                                                                              | `scripts/__tests__/api-access.test.js`                                                                                   |
| CI-6  | A pull request that changes an Apex class no test class reaches (a new class with no test yet, say) MUST run every Apex test class, never none: the name chain would select no test, and the class would be tested only by the next nightly run (architecture review 2026-11-30, 21f). A class the pull request deletes has nothing to test.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `scripts/ci-apex-tests.js` (base branch's copy)                                                                                     | `scripts/__tests__/ci-apex-tests.test.js`                                                                                |
| CI-7  | No `@AuraEnabled` method MAY take a parameter whose own type is an inner class (`SetupMatch.Ask ask`, or `Ask ask` inside `SetupMatch`): with the package's namespace Salesforce can't find such a method when a screen calls it, and every call fails as "An internal server error has occurred" before a line of it runs (2026-12-08, the namespaced test org: every row save from Camp setup and every Generate). Nor MAY it take any other type naming an inner class except a plain list of one: a `Map<String, X.Y>` or `List<List<X.Y>>` parameter failed the same way. The parameter's type is a top-level class; a list of an inner class (`List<SlotEdits.Edit>`) and an inner class held by a top-level class reach Apex and stay allowed (ADR 0009 rule 8).                                                                                                                                                                                                                                                                                                                                                                               | `scripts/apex-aura-inputs.js`                                                                                                       | `scripts/__tests__/apex-aura-inputs.test.js`                                                                             |
| CI-8  | The org check ("Scratch org deploy and Apex tests") MUST run in the one `shared-test-org` line whatever started it, with `cancel-in-progress: false` and `queue: max`, so two runs never use the test org at once and no waiting run is cancelled; only a run that never touches the org (`docs`, `later`, `reused`) may have a group of its own. A nightly or by-hand run MUST check out its branch's latest commit when the org check starts, not the commit it was created on, and MUST print the commit it tested (2026-12-09: a nightly created before a batch merged deployed the old `main` after it). A pull request tests its own commit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | the workflow itself (`.github/workflows/ci-org.yml`, job `scratch-org`); review reads every change to it                            | `scripts/__tests__/ci-org-job-queue.test.js`                                                                             |
| CI-9  | No Apex class or trigger outside the tests MAY say the screen's reload advice (the word "reload" or "refresh the page", any case, in a string, so advice split across strings or reworded counts too) except `AgentRefusal`, and none but `AgentRefusal` and the doors (`AgentRequest`, `IncomingDoors`, `OutgoingDoors`) MAY name `AgentRefusal.forAgent`: a refusal an AI hears never tells it to reload (API-1.105), so the advice is voiced by `AgentRefusal` for whoever the answering door says is listening (`reload`, `reloadOr`, `wasNotSaved`, `withFix`, `say`). Two sweeps found refusals that said it in raw words, to an AI too (73a3f746, 75790b3a). Comments don't count; tests may say and set both.                                                                                                                                                                                                                                                                                                                                                                                                                                 | `scripts/refusal-advice.js` (`npm run check:refusal-advice`)                                                                        | `scripts/__tests__/refusal-advice.test.js`                                                                               |
| CI-10 | Every way into Shoresh's Apex MUST ask `TermsGate.require()` first, so nothing runs until a Salesforce admin has accepted Shoresh's terms (CORE-6.36, API-1.184, API-4.13): every `@AuraEnabled`, `@RemoteAction` and `webservice` method in any classes folder under `force-app` starts with it, except `TermsGate.state`, `TermsGate.accept` and `ErrorCodes.keepFromScreen`; every web address's first statement is a call to `AgentRequest.answer`, `IncomingDoors.byWeb` or `OutgoingDoors.byWeb`, every Flow action's to `IncomingDoors.byFlow` or `OutgoingDoors.bySend`, and each of those asks it (`IncomingDoors.byFlow` through `IncomingBatch.run`); the check fails if it counts an annotated method it can't read.                                                                                                                                                                                                                                                                                                                                                                                                                      | `scripts/terms-gate.js` (`npm run check:terms-gate`) in "Code Analyzer and Apex file checks"                                        | `scripts/__tests__/terms-gate.test.js`                                                                                   |
| CI-11 | The Mac checks MUST run in `ci-mac.yml`, with the same steps and triggers as the other systems' in `ci.yml`, and both MUST pass before a merge. `ci-mac-retry.yml` MAY rerun only a run whose every failed job GitHub never started (cancelled, no runner, no steps, and GitHub's note that no runner took it), at most three times, and never one a newer run replaced (2026-12-24: 117 attempts in a week stalled this way, and each rerun waited for the whole workflow).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| CI-12 | A push to main MAY skip a workflow's jobs only when a passing `pull_request` run of that workflow, from this repository, with no job skipped but those a record stands in for (CI-15), tested the pushed commit's tree (failed jobs run again on the same commit count once every job has passed); any doubt, a direct push, a nightly or a by-hand run runs everything (Greg, 2026-12-30: each check once).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `scripts/ci-once.js`                                                                                                                | `scripts/__tests__/ci-once.test.js`                                                                                      |
| CI-14 | The org check MAY pass without the org on a new commit only when the same pull request's earlier successful run deployed and ran every Apex test class on files differing from these only by `ci-pr-category.js`'s `docs`, under the same `ci-org.yml`; it MUST name that run and commit; any doubt runs everything.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `scripts/ci-once.js` (base branch's copy)                                                                                           | `scripts/__tests__/ci-once.test.js`                                                                                      |
| CI-15 | GitHub MAY leave out a job on a pull request to main, or on its merge, only when a commit status on the head commit ("Checked before the push") says a full `npm run ready` passed whole every check that job makes, on the tested commit's tree and the main it is merged into. It MUST be set by a person who can write here, on a pull request from this repository that changes only product code, its tests and words (`trusted` in `scripts/ready-record.js`; anything else may decide how checks run). Any doubt, an unanswered question, a run started again by hand, a nightly or a by-hand run runs everything. A cloud machine's pass MUST be read as data, be of HEAD's files, today's main and the same `ready`, and name no Mac part (who can write here could forge it too). Every job and step MUST be in the one list, as covered or as staying.                                                                                                                                                                                                                                                                                     | `scripts/ci-once.js` and `scripts/ready-record.js` (main's copy), `scripts/ready-publish.js`                                        | `scripts/__tests__/ci-once.test.js`, `scripts/__tests__/ready-record.test.js`, `scripts/__tests__/ready-publish.test.js` |
| CI-13 | A branch other than `wip/` SHOULD be pushed only with a recorded `npm run ready` pass for the commit's tree with `main` in it; `ready` MUST record one only after everything it picked passed (here, or on a cloud machine whose record `--from-cloud` took), and MUST NOT count what only GitHub can check as passed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `scripts/ready.js`, `scripts/pre-push-ready.js` (once installed)                                                                    | `scripts/__tests__/ready.test.js`, `scripts/__tests__/pre-push-ready.test.js`                                            |

## Run once: what isn't tested twice (Greg, 2026-12-30)

A push to main whose files already passed as a pull request runs nothing (CI-12), and a new commit on
a batch that the org can't see stands on the earlier full org run (CI-14): `scripts/ci-once.js`. Such
a pass is a claim about the files tested, not the shared org since: read the run and commit it names
before merging. A push cancels the run that is going and nothing from it is reused, so hold a words-only
fix until a batch run ends.

**What this computer already checked (CI-15).** Greg, 2026-12-31: "we need 1 not both. github has to
trust the mac." `npm run ready -- --push` pushes the commit to a throwaway `wip/` branch (no check
starts from one), sets the status on it, pushes the branch, and deletes the throwaway, so the run finds
the record already there. `--publish` sets it alone, on a commit GitHub has. Both refuse a piece's
run, a stacked one, files not committed, or a `main` that has moved. The status names the files, the
main and the parts that passed whole; GitHub runs any part it doesn't name (no Code Analyzer here, say),
and its own Mac jobs unless the check ran on a Mac. Always on GitHub: Apex, the connector and the
core on Windows and Linux, the long comparison and the speed guard. The list is in `scripts/ready-record.js`;
the summary check says for each job which record it stood on. "Re-run all jobs" runs everything.
Only the nightly run sees the rest under Linux, its Chrome, Node 22 and a clean download. A person who
can write here could set a false status by hand, as they could edit a workflow; the nightly run would tell.

**Ready on a cloud machine (Greg, 2026-12-31).** The full run can leave the shared Mac. `npm run ready
-- --to-cloud` pushes the commit to `wip/check-<12 of its sha>`; `scripts/cloud-ready.js` checks it
there (Linux) and, only on a full pass, pushes its record to `wip/pass-<12>`; `npm run ready --
--from-cloud` keeps that record as this Mac's own, if it is of HEAD's files, today's main and this
`ready`, and deletes the check's branches. A run that fails leaves `wip/fail-<12>` holding its report's
first line, so watch for that branch holding text as well as for the pass (a later run of the commit empties it). `--push` then works as ever; GitHub runs the Mac jobs, which
Linux can't claim. The checks that read the pull request's text run on the Mac, in seconds, before
`--to-cloud` and `--push` (give `--pr-body <file>` when one asks); `--to-cloud` sends it along, and it
is public from that moment. The machine needs Node 22, rustup, Java (for Code Analyzer), Google Chrome
at `/opt/google/chrome/chrome` and `/usr/bin/google-chrome`, and leave to push `wip/` branches;
`start` refuses unless both Chromes launch, Java 11 or newer answers and the pinned Rust builds for
the web, and a run is ended after 3 hours. A run the machine's own restart stopped goes on at the next `status`, three times at most, keeping what `ready` had proved, once the stopped run's own processes are gone. As root on Linux, Chrome runs without its sandbox, and wakes no sleeping tab: `tab-walk.test.ts` is listed as not checked there, so GitHub walks every screen itself. Anyone who can write here could forge that branch, as they could set the status.

**`npm run ready`** (`scripts/ready.js`; its header has the options) runs whole, before a push, every
check GitHub would run for the change that this computer can, lists every failure with the command that
reruns it, and takes its own turns on the Mac's lock. `--piece` picks what the change can affect, and is no
proof for pushing.

When a group fails, every quick group still runs, but no long one starts after it (`--keep-going` runs
them all). After a fix to anything but words the suites run whole again, except that when only
`__tests__/*.test.js` files were edited, a test that already passed stands unless it is one of them,
names one, or is in `scripts/__tests__` or `jest/__tests__` (they read other files as text). A fix to a
Worker test or a walk counts as any other change, and the engines' coverage reruns after every test edit.

**Stacks** (`skills/helper-brief/helper-rules.md`). `npm run ready -- --base <branch>` checks only what
is new above a piece that has a full pass on its tip (`--base main` clears it).

**The push block.** `scripts/pre-push-ready.js`, once installed in this clone
(`node scripts/pre-push-ready.js install`; `remove` takes it out), refuses to push a branch unless
`ready` recorded that commit's tree and the remote's `main` is in it. It runs no checks. It lets
through deleting a branch, `wip/` branches, and tags (no check starts from one). It doesn't see:
`git push --no-verify`, another clone, the GitHub website, Dependabot. Every worktree of this clone
runs it, so a branch from before `ready` needs `main` merged in before its next push. GitHub's checks
are still what decides a merge.

## Namespace-safety checks (in "LWC Jest and Code Analyzer")

The package has the namespace `HereComesThe`, so code that writes a custom name or a `c-` tag as
text finds nothing once installed (`docs/adr/0009-namespace-safe-names.md`). `npm run
check:namespace`, `npm run check:tag-lookups` and the namespaced Jest run
(`npm run test:unit:namespaced`) refuse it.

None of them proves the namespaced org works; the test org does. Since Greg's decision of
2026-12-06, `scripts/renew-test-org.sh` makes it with the namespace from `sfdx-project.json`, so
from that renewal on CI deploys and tests Shoresh named as it is once installed
(`HereComesThe__Camp__c`, the tab `HereComesThe__Camp_Setup`, actions at
`/services/apexrest/HereComesThe/v1/...`, components drawn as `<herecomesthe-...>` once installed; see the note below). Everything
that works against the test org reads its namespace from the org and works either way:

- CI's permission set step names `Scheduler`, which the CLI finds by name alone, with or without
  the namespace.
- `scripts/run-apex-tests.mjs` reads the org's namespace first and runs each class by its
  namespaced name (`HereComesThe.AlphaTest`), as the CLI names them.
- `scripts/try-in-test-org.sh`, `scripts/a11y-browser-check.mjs`, `scripts/e2e-connect.js` and
  `scripts/break-rebuild/` build the tab's address, queries' names, action addresses and our
  components' tags through `scripts/org-namespace.js`. Anonymous Apex needs nothing: code in the
  org resolves `Camp__c` to its own namespace.
- The connector finds the namespace itself (`connect/camp.js`, from its static resource).

What the org actually draws (seen 2026-12-08 in the namespaced test org, an unpackaged source
deploy): the tab's own component is `<herecomesthe-app>`, but every component inside it is still
`<c-...>` (`c-camp-setup`, `c-menu`, `c-roots`). A managed install may draw them all as
`<herecomesthe-...>` (Salesforce's LWC Developer Guide, "Use Components From a Managed Package").
`jest/namespaced-transformer.js` draws all of them as `<herecomesthe-...>`, the stricter of the two
for product code that finds a component by tag, so it stays. The by-hand screen checks match either
form (`ownTags` in `scripts/org-namespace.js`: `:is(c-menu, herecomesthe-menu)`).

## Checks that catch org-only mistakes early (in "LWC Jest and Code Analyzer")

The test org is shared and a full run takes 45 to 65 minutes, so these checks catch, with no org,
mistakes that used to show up only there or at AppExchange security review:

- **AppExchange security-review rules.** The Code Analyzer step runs `Recommended` plus the scan
  Salesforce documents for security review (`--rule-selector AppExchange --rule-selector
Recommended:Security`), and fails on moderate (3) or worse. A second step runs the
  security-review scan on its own; both reports are in the `code-analyzer-report` artifact
  (`code-analyzer.html`, `appexchange-security-review.html`). Known false positives are suppressed
  in `code-analyzer.yml`, each for one file or folder, one rule, a limit and a reason: the `Key__c` /
  `QuestionKey__c` lookup keys (`ProtectSensitiveData`: not secrets) and Jest tests that fake
  real browser events (`AvoidLwcBubblesComposedTrue`). Suppression paths are relative to
  `force-app`, the scanned folder. Suppressed findings are not in the reports.
- **The connector, linted and scanned from its source.** It ships as the `Connector` static
  resource, and the scan above skips static resources. So `npm run lint` also covers `connect/`
  and `scripts/` with Node's rules (`eslint.config.js`; the week view's component under
  `connect/view/lwc` gets the screens' rules). In the shipped connector, `child_process` gives only
  `execFile` (a program and its arguments as a list: no `exec`, `spawn` or `shell` option), and
  nothing runs text as code (`eval`, `new Function`, `vm`) except `script.js`, whose walled-off
  worker runs the AI's code mode (API-1.119). A second step, `npm run scan:connect`, runs the
  security-review rules (`AppExchange`, `Recommended:Security`) on `connect/`; its report is
  `connector-security-review.html` in the same artifact. The connector's copy (the Connector static
  resource) is built from `connect/` and the screens' modules, never kept in git; the tests,
  CI's deploy and the by-hand deploys build it first (`scripts/build-connect.js`), and its engine
  modules and pages are checked against their sources by the tests beside it.
  Not covered: the third-party code inside the resource (SheetJS, and the LWC runtime built into
  the week view and printout pages). Code Analyzer's known-vulnerable-library check doesn't
  recognise either (tried: an old SheetJS goes unflagged), so their versions are kept by hand
  (docs/adr, NOTICE). Code Analyzer's PMD can't read some modern JavaScript; it logs a "processing
  error" for those files and goes on (its only JavaScript rule there is for screens' events).
- **The checks by name**, each saying what it refused and what to do; its file's header says what it
  can't see: `npm run lint` (tests that assert and are not focused or skipped, styled classes, tokens,
  wording, the old name), and `npm run check:meta`, `check:name-clash`, `check:setup-refusals`,
  `check:reserved-words` (also a DmlException built by hand in a test), `check:aura-inputs` (CI-3,
  CI-7), `check:refusal-advice` (CI-9), `check:system-mode` (CI-4), `check:terms-gate` (CI-10),
  `check:old-words`, `check:salesforce-insides`, `check:lwc-size` and `check:old-name`.
- **Screens that have to fit**: the walk `cloudflare/app/test/fit-walk.ts` (states in
  `fit-walk-*.test.ts`) reads what the style check can't, from the page as drawn. Add a state or a
  rule there when a screen drifts.
- **The old name stays out of internal names** (`npm run check:old-name`, `scripts/old-name.js`;
  rename of 2026-12-05, ADR 0033): every tracked file's text and every tracked path is read for
  "shoresh" in any case. The visible word Shoresh on its own (screens, Setup labels, the
  connector's words, prose) passes; anything else (`c/shoreshX`, `--shoresh-x`, `Shoresh__`,
  `SHORESH_X`, a path) fails unless `scripts/old-name-allowlist.json` names that file and that
  exact text, with a reason and its bucket (D: must stay, such as the `shoresh-test` alias or the
  GitHub org; C1: the visible name in a form the rule can't tell apart, such as `Shoresh.mcpb`;
  C2: prose). An entry that covers nothing fails too. The list only shrinks: a second step runs the
  base branch's `scripts/old-name-allowlist-guard.js` and refuses a pull request that adds an
  entry, unless its description has a line "Old-name allowlist widened: <path> <text> (why)". The step reads the description as it was when the run started, so after adding the line push a commit; re-running the job is not enough.
- **Accessibility in Jest** (`@sa11y/jest`, axe-core rules): the main screens' render tests
  (Manual Build, Generated, Schedules, Versions, the setup screen and its tables) end with
  `await expect(element).toBeAccessible()`. jsdom has no layout, so focus loss, contrast and
  tap-target size are still review items. sa11y leaves axe's menu and list structure rules out
  of Jest; `jest/sa11y-setup.js` runs them too (a menu item outside its menu, a menu holding
  something other than items, a list item outside its list). axe passes a menu with nothing in
  it, so each screen's rail menus are checked open with their items counted (`menus.test.js` in
  Camp Setup, Generated Schedule and Elective seats; Rail picker's and Print menu's own tests).
  Camp Setup's season menu uses `toHaveAccessibleStructure()`, the structure rules alone: sa11y's
  whole check over that page takes about 4 s on a Mac, past Jest's limit on CI, and Camp Setup's
  own tests already run it; what that leaves unchecked is written there. The rules still off, and
  why, are in that file.
- **Jest runs the LWC camps run**: Salesforce's current release line, which is the LWC
  `@salesforce/sfdx-lwc-jest` pins for it (it is published per Salesforce release; its npm
  dist-tags name them). 8.0.2, tagged `winter27` and `latest`, pins LWC 9.3.11, the 9.3 line
  Winter '27 runs. `overrides` in `package.json`
  give the Jest packages (preset, transformer, wire adapters) that same LWC, and
  `jest/__tests__/lwc-version.test.js` fails when they differ from what sfdx-lwc-jest pins: on a
  new sfdx-lwc-jest, move the overrides to its LWC. The connector's views are a different thing:
  they bundle their own engine, the project's `lwc` package (9.7.0), built by
  `scripts/build-connect.js`, so an `lwc` or `@lwc/rollup-plugin` update moves the connector's version in
  the same pull request (`node scripts/build-connect.js --bump`; the views and NOTICE name the version; `build.test.js`, `chat.test.js`, `files.test.js`
  and `connect.test.js` fail until they match), and moves the version in `NOTICE` and the About
  page with it. Jest uses sfdx-lwc-jest's own resolver: from 8.0.2 it answers `lwc` with LWC 9's
  CommonJS build (sfdx-lwc-jest #528, fixed in #530), which our `jest/lwc-resolver.js` did until
  then.

Not covered: anything else only the org's compiler knows (types, method signatures), and
sharing and query limits at run time.

## Engine branch coverage (in "LWC Jest")

`jest.config.js`'s `coverageThreshold` holds each engine's branch coverage; "LWC Jest" reads it from
there (`scripts/ci-coverage-merge.js`). The bar is 90% (code review 2026-11-25).

Not run by CI: the engine's full seed sweeps (`npm run test:engine:full`, about 15 minutes): the
desktop differential's camps 101-400, the search proof check 51-150, properties 101-300, across
61-200 and the ported spare-cell options 26-100. CI runs the first, smaller sample of the same
seeds. Run the full sweep before changing the engine (docs/engine/protocol.md).

## Long checks in parts ("LWC Jest", "Cloudflare Worker, run locally")

The two longest checks run in parts side by side; the job with the old name gathers them and fails
unless every test file ran once and every part passed (`scripts/ci-split.js`, whose header says how).
When the parts drift apart, refresh `scripts/ci-test-times.json`: download the parts' `ran.json` files
(`gh run download <run> --pattern 'jest-part-*' --dir parts`, and `'cloudflare-part-*'`) and run
`node scripts/ci-split.js times jest parts`, then the same for `cloudflare`.

## The AI connector on macOS, Windows and Linux ("Connector on ...")

The connector (`connect/`) runs on the director's own computer, so its Jest suite also runs on
Windows and macOS runners, besides Linux: one check per system ("Connector on ubuntu-24.04",
"windows-2025", "macos-15"). The Mac one is a check of its own (rule CI-11); the others count in "LWC Jest and Code Analyzer". Those run Node 22; Linux
also runs the suite on Node 20, the oldest the connector's manifest allows (`>=20.0.0`), and on
Node 26, the newest LTS ("Connector on ubuntu-24.04, Node 20", "..., Node 26"), since a
director's computer or Claude desktop may run either. It is named by number, not `current` (that
gave a Node 27 alpha whose npm 12 refuses to download the `xlsx` package from SheetJS's site,
2026-11-29); raise it when a newer LTS comes out. Each then installs the Salesforce command line with npm and has the
connector find and start it, as it does on a director's computer. Not covered: the Salesforce
installer's Windows layout and its updates (unit-tested only, from Salesforce's own Windows files), the Yes dialogs (nobody can click them in CI), and
a real sign-in.

**Any macOS job ("Connector on macos-15", "Core engine on macos-15") cancelled after 15 minutes, no
log.** GitHub never gave the job a runner: its annotation reads "The job was not acquired by
Runner of type hosted even after multiple attempts", beside the notice "Due to capacity
constraints, jobs targeting macOS arm64 runners may experience longer queue times". No step
starts, the job has no runner name, and GitHub cancels it at 15 minutes (seen 2026-12-16 and
2026-12-17: the connector job in runs 49865205261, 50071807638, 50075104992 and 50082423310, the
core engine job in run 50090775176). That is GitHub's macOS capacity, not our code, and no setting here
changes it. The Mac jobs have a workflow of their own (`ci-mac.yml`), and `ci-mac-retry.yml` reruns such a run by itself, up to
three times (rule CI-11); after that, rerun it by hand: `gh run rerun <run id> --failed`. A run that stops
this way at 15 minutes with no steps is that, not a test failure. A real failure shows its steps
and a log, at any duration; a queue stall has no runner and no steps. The job's own time limit
(20 minutes) is for a step that hangs once running; none has been seen. When it fires: steps
ran, a runner name is present, and the job is cancelled after 20 minutes with an annotation about
the "maximum execution time". That is a hang, to be investigated, not a queue stall.

**Windows: API-1.168 (reading every process) and INGEST-1.11 (a PDF read back) passed Jest's 20 s
limit** once (run 49957481671, 2026-12-17; the runner was about 2.4 times slower that run, 83 s
against 35 s for the connector tests, and the re-run passed). Nothing was found to cut: PowerShell
starts once in the suite, and each PDF layout is its own camp read in its own Node process (a few
hundred milliseconds on a Mac). So that Windows job now prints each test's time (`--verbose`). If
either test passes the limit again, read it from those times: whether only that test stalled or the
whole run was slow, and by how much. Don't raise the limit.

**Windows Defender skips three folders (a test of the cold starts).** The Windows connector job
has one early step that tells Defender to skip the workspace, the runner's temp folder and its
tool cache (where Node is). Only those; real-time monitoring stays on for the rest. The runner is
a throwaway GitHub VM, so this changes nothing on any computer of ours. Times from `--verbose`
(API-1.168 / INGEST-1.11 byGroup / allCamp / byActivity):

| Run                              | API-1.168 | byGroup   | allCamp | byActivity |
| -------------------------------- | --------- | --------- | ------- | ---------- |
| before, normal (50072994174 era) | 5.7 s     | 6.7 s     | 0.6 s   | not logged |
| before, failing (50094644694)    | over 20 s | over 20 s | 7.4 s   | 1.5 s      |
| after, run 1 (50100439613)       | 1.3 s     | 10.6 s    | 0.9 s   | 0.7 s      |
| after, run 2 (50102357966)       | 0.9 s     | 4.0 s     | 0.9 s   | 0.7 s      |
| after, run 3 (50104267109)       | 1.4 s     | 11.2 s    | 0.5 s   | 0.5 s      |

Three runs after: the PowerShell start is about 1 s each time (5.7 s healthy, over 20 s failing before), and none of the three failed. The first PDF read is still the slowest test, 4.0 to 11.2 s (against 6.7 s healthy and over 20 s failing), so it is a cold start that the exclusion did not fix; whether the scanning is its cause is not shown, and the PDF test can still pass the limit on a slow runner.

## The Rust core on macOS, Windows and Linux ("Core engine on ...")

The Rust core (`core/`, `core/README.md`) is held to the same output on every machine, so its
checks run on Linux, Windows and macOS ("Core engine on ubuntu-24.04", "windows-2025",
"macos-15"), each with the Rust pinned in `core/rust-toolchain.toml`: `cargo fmt --check`, Clippy
with every warning an error (and `unwrap`, `expect`, `panic!` and indexing refused outside
tests, so nothing can panic across the WebAssembly boundary), and `cargo test`, built
optimised with debug assertions and overflow checks still on (`core/Cargo.toml`
`[profile.dev]`). Among the tests, `core/engine/tests/rulebook.rs` runs the shared rulebook
(`cargo run -p engine --bin rulebook`) on every case file (week, run work, steps, step 9,
seats, cells, at camp), printing each file's count when it fails. It fails when a case fails, when no
case ran, or when a case file is neither ported nor listed as not yet ported. "Core engine as WebAssembly" builds the engine for `wasm32-unknown-unknown`, loads the
bare file in Node with no imports (as a Salesforce screen and a Cloudflare Worker will), sends
the rulebook's cell, at-camp and seat cases and one whole week case through it, and keeps the file as the run's `engine-wasm`
artifact. Cargo's downloads and build are cached per system.

They run only when the change touches `core/`, `rulebook/`, `cloudflare/`, `screens/`, the Salesforce week screens the page is held to, `scripts/engine-wasm-check.mjs`, the files that split and prove the long checks (`scripts/ci-split.js`,
`ci-node-test-reporter.mjs`, `ci-test-times.json`, `ci-coverage-merge.js`) or
these checks' workflows ("Which core checks this change needs"), and always on main, nightly and by hand.
All but the Mac one, a check of its own (rule CI-11), count in "LWC Jest and Code Analyzer", which passes a skipped core job only when
that first check said the change doesn't need it. The Mac one may stand on a record (CI-15).

Locally, on the shared Mac: `source ~/.profile`, then in `core/` every cargo build with `-j 2`
(a guard blocks it otherwise; `cargo fmt` needs none).

## The Cloudflare part ("Cloudflare Worker, run locally")

The Worker in `cloudflare/` (`cloudflare/README.md`) runs on the CI machine itself, in workerd, the
program Cloudflare runs Workers in. The job builds the core's WebAssembly, then checks strict
TypeScript and strict lint, plays every week case in the shared rulebook through the Worker byte for
byte, saves and reads back every one camp records can hold, brings a camp's tables up to date from
each earlier version, opens the page in the machine's own Chrome (generate, reload, changed since, no answer, signed out, keyboard, the narrowest window), sends it bad requests and bad sign-ins (with keys made on the spot), proves each strict rule catches a deliberate mistake, and prints what
each week costs beside Cloudflare's limits (it fails on memory or on rows written, never on time). It has no
Cloudflare sign-in and no secret, and uploads nothing. It runs in parts (below). It runs when the core jobs run (above), and also
when anything else its tests read changes ("Whether this change needs the online app's checks",
`worker-changes`; `scripts/__tests__/ci-worker-filter.test.js` holds that list to what they read),
and counts in "LWC Jest and Code Analyzer" the same way. Salesforce's package and scans read only
`force-app` and `connect`, so they never see this folder, nor `screens/`, whose TypeScript this job checks too.

## The real screens on a plain page ("The real screens, walked")

`cloudflare/app/README.md`. The job builds today's Lightning components as a plain web page, then uses
it in the machine's own Chrome by mouse and by keyboard alone: rename a group, generate a
week, reload. It passes only if the browser complains of nothing, under the page's own strict policy.
The build itself stops when Salesforce's engine no longer has the three lines it swaps, or when a
part of others' work has no licence to ship. Each test file, and the job, has a time limit. The
test files are shared among three machines at once (`WALK_PART`), and the pictures are the run's
`real-screens-pictures-1` to `-3`. It runs when the core jobs do and also when
any screen (`lwc/`), static resource or other file the walk reads changes ("Whether this change needs the real screens' walk"), and counts in "LWC Jest and Code Analyzer".
Its steps are in `.github/workflows/walk-screens.yml`; when a piece may start it alone is in
`skills/walk-the-screens`.

## Real-browser accessibility check (by hand, not in CI)

`node scripts/a11y-browser-check.mjs` drives the Shoresh Scheduling tab in the test org in Google Chrome
with the keyboard only (Camp setup, Manual Build, Generated Schedule, Versions, Update to match
setup, Publish) and writes a report beside its screenshots, in the Mac's temporary folder (`--report <file>` puts it elsewhere; never commit one): where focus lands after each menu,
dialog and tool closes, what the live regions say, whether every toolbar action is reachable with
Tab, and axe-core's findings on each screen. Run it on this Mac from your worktree after
`npm ci`, with Chrome installed and `sf` signed in to `shoresh-test`: deploy what you want checked
first, and run it only when no CI run is using the test org (it refuses to start while one is
running or queued, and always in CI; "using" is decided by `scripts/ci-busy.js`, the one check all five
by-hand scripts share: an unfinished "Scratch org" job, or a run with no jobs yet made in the last 30
minutes. An older run with no jobs, like a ghost GitHub never started, is named and ignored). It signs in with `sf org open --url-only` and never shows,
logs or saves that link. It works on its own made-up camp, _Keyboard check camp (made up)_ (the
walkthrough's seed under another name, so _Sample Camp (made up)_ is left alone). The first run
adds one week to it; every later run reuses that week, deleting its drafts and saved versions
first (published schedules are kept history and stay), so the camp gains no more weeks. It also
deletes and adds again a fixed activity _Assembly_ there so that week stops matching setup, and
adds a program card and deletes it again. Each run first deletes what an earlier run left in its camp under the check's own names, matched letter for letter so a person's own "check program" stays (a run stopped part way, or a save that went through but answered "can't tell"), and deletes them again at its end, a failed run too (a clean-up that fails is a failure row), so one run can't throw the next off. The check's own camp and those exact names belong to the check: anything made there under them is deleted. The run ends with a failing exit code when any step failed or was not run, and a screen axe never reported on (each run mode has its list, `AXE_SCREENS` in `scripts/a11y-browser-check-lib.js`) counts as a failure. It opens Electives and Elective seats from the menu
(repo ADR 0018 choice 59) with an elective set of its own, _Check chugim_, made by Apex and
deleted after, and Import choices from Elective seats' Build menu; `--only electives` runs just that step, `--only lists` just Import a list on Groups, Programs and Electives, `--only seats` just Elective Seats, `--only roots` just Roots' axe check and the season form with its date pickers, and `--only publish` just Manual Build opened and started, then Publish and Unpublish. `--headed` shows the browser; screenshots of failures go to a temporary folder
(`--shots <dir>` to choose).

## Running Apex tests: one class at a time

Run Apex tests with `npm run test:apex` (`node scripts/run-apex-tests.mjs`; add
`-- --target-org shoresh-test` when the test org is not your default org). It runs each test
class on its own, directly (synchronously), and prints one line per class, a summary, and the
coverage of each of this repository's classes and triggers, lowest first, and of all of them.
The check fails below 75% in all, or below 90% in any one class. The classes that were under 90%
when that check came in (2026-11-25) are pinned at their coverage then in
`scripts/apex-coverage-floors.json` (rounded down): each must stay at or above its floor. A floor
may only go up and a class leaves the file once it reaches 90%; the run names any floor that can
be raised, and a pull request that lowers a floor or adds a class fails (rule CI-2 below). CI
uses the same script. Add `--class-names A,B` to run only those classes (coverage is
then shown, not required).

Why: a queued run (`sf apex run test --test-level RunLocalTests`) counts every test class
against the test org's **daily allowance of 500 queued test classes** (a rolling 24 hours).
CI and every working session share the one test org, so on 2026-10-16 a busy day used it up,
and every queued run then failed at once with "UNKNOWN_EXCEPTION" before any test started.
Direct single-class runs do not count against that allowance. **Never queue a full
`RunLocalTests` run in the test org.** To see what is left:
`sf org list limits --target-org shoresh-test` (`DailyAsyncApexTests`).

A run of every class first clears the org's running coverage totals
(`ApexCodeCoverageAggregate`), then reads them once, after the last class, for this repository's
classes and triggers: the figure is this run's alone, not lines an earlier run in the shared org
covered (a test since changed or deleted, a session's run). If the totals can't be cleared, the run
stops before any class. A `--class-names` run leaves them alone. Run by hand (outside CI), the
script first checks with `gh` that no CI "Scratch org deploy and Apex tests" job is running or
waiting, and stops if one is, or if it can't tell: the two runs would wipe each other's totals.
The first batch or nightly run measured this way may fail floors that were pinned from the old
accumulated totals: that is the stricter figure, as intended, and the fix is tests. Lowering a floor is a
loosened check: it needs Greg's say first. A class with only fields (no statement
inside a method or block, as `IncomingResult`) has nothing to run and counts nothing, unless a
class-level field is given a value (`global Boolean sent = false;`, a constant map): Salesforce
counts that as a line, so with no row such a class counts as not run. The script starts the Salesforce CLI only twice (to read the login; twice more if the session expires mid-run) and sends each
class's run itself, with the same call the CLI's `--synchronous` run makes; each class's line
shows how many seconds it took.

A failed run's last lines name every reason, one short line each (classes with failed tests, with
no answer or not run; files under their coverage floor), and say when running it again won't help a floor (every class passed, and nothing was deployed to
the test org during the run), or that the floor may be low only because a class failed or didn't run.

A request that got no answer (a dropped connection) does not cost the round (2026-12-31: a
70-minute run was lost to one "fetch failed" with no test failing). The class is run again after
all the others, up to twice, with a pause before each round, because the org may still be running
the first try and two runs at once can meet each other's locked rows; for the same reason there is
a pause before the next class. Its line says "ran again after no answer" and the summary names it.
A class that never answers fails the run, and with more than 5 unanswered classes none
is run again (three passes with the network down would outlast the job). A query with no answer is asked again the same way. Only a run that got nothing back at all is repeated: an answer cut off part
way means the class ran, so it fails. A test that ran and failed is never run again, nor is a class that ran past the 5 minutes (the limit for a
class: Node gives up on an answer after that).

## Dependency updates (Dependabot)

`.github/dependabot.yml` opens one pull request a week for the npm packages' minor and patch
updates, grouped, one for the Cloudflare part's own npm packages (`cloudflare/`) the same way, and one for the GitHub Actions' minor and patch updates. Each major update gets
a pull request of its own, so it is judged on its own (2026-11-29: the first grouped pull request,
#623, held five major updates, and `@babel/eslint-parser` refusing eslint 10 failed `npm ci` in
every job). Each is a single change like any other: the
quick checks and reviews, then it joins a batch
("Salesforce changes go in as batches" above). pdf.js (`pdfjs-dist`) and SheetJS (`xlsx`) ship inside the connector as copied files, so an
update to either MUST move the connector's version in the same pull request
(`node scripts/build-connect.js --bump`): `build.test.js` fails when what ships no longer matches
`connect/extension/version.json`, and `pdf.test.js` when the shipped pdf.js differs from
the installed `pdfjs-dist`. The same holds for `lwc` and `@lwc/rollup-plugin`, which compile the
connector's two views (#719 failed every connector check for want of it), and for
`@salesforce/sfdx-lwc-jest`, whose LWC the `overrides` in `package.json` must follow ("Jest runs the
LWC camps run" above). The connector copies SheetJS from the `SheetJS` static resource, the
copy the screens use, so an `xlsx` update also replaces that file with the same version. SheetJS
comes from SheetJS's own site, not the npm registry, so Dependabot doesn't see its updates: check
them by hand. A major update of `pdfjs-dist` or `xlsx` also gets a security look before it joins
a batch: both read outside files (the PDF reader parses a schedule PDF from the person's computer,
SheetJS reads imported workbooks), so read its release notes for changes to how files are parsed
and check the PDF reader's settings (eval off, its own process, memory and time limits) still hold.

Two more `overrides` in `package.json` serve `npm audit` and touch only lint (2026-12-12): the LWC
lint rules get minimatch 11 (their own range stops at 9.0.x, which has a known denial-of-service
fault), and Salesforce's LWC lint settings get the same `@babel/core` 7.29 everything else uses
(theirs pins 7.26, which has a file-read fault). Drop each once its package's own range takes the
fixed version. What `npm audit` still reports is one fault: glob 7 inside Jest 29, which
sfdx-lwc-jest pins. The fixed glob is a different major that Jest 29 can't load (`test-exclude`
and the coverage reporter call glob 7's own interface), so it waits for an sfdx-lwc-jest on Jest 30.

## When the test org expires (every 30 days)

The check fails with "Could not log in to the shared test org". Ask Claude to renew it, or run
this on this Mac from the project folder:

```bash
scripts/renew-test-org.sh
```

It first checks, before deleting anything, that no unknown test org exists, that the Dev Hub has
the package's namespace (`HereComesThe`, from `sfdx-project.json`) linked to it, and that the
Dev Hub's daily allowance of new test orgs isn't used up. Then it deletes the old test org,
creates a new 30-day one with the namespace, hands its login to GitHub as `SFDX_AUTH_URL_CI`
(nothing is shown on screen or saved to a file), and prints the new org's namespace and expiry
date. Then re-run the failed check: on the pull request, **Checks** tab →
**Salesforce test org** → **Re-run all jobs**. Each renewal is also a clean from-scratch check.

Turn any VPN off before signing in to Salesforce.

## What the secret can do

`SFDX_AUTH_URL_CI` is a login to a throwaway test org with no real data, so a leak can do little
harm. The older `SFDX_AUTH_URL_DEVHUB` secret (a login to the Dev Hub itself) is not used by CI
and can be removed.
