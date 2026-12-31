---
name: walk-the-screens
description: Walk the full app's real screens in a browser on GitHub's Linux runners (about 4 minutes) instead of queueing for the shared Mac's one heavy job. Use for the final browser walk of any branch that touches the app outside Salesforce (cloudflare/app, screens/, or a Lightning screen), before saying it passes.
---

# Walk the real screens on GitHub

A builder's full walk runs here once (a rerun after GitHub's own fault aside), only after the
piece's own walk passed on the Mac, under the lock, on that exact
commit (Greg, 2026-12-30). Write and fix walks on the Mac.

`.github/workflows/walk-screens.yml` builds the browser's core and the app from a pushed branch and
runs `npm run app:test` in the runner's Chrome, on three machines that each take a third of the test files: the same job CI runs on a pull request. Free for this
public repository, no secrets, nothing goes online.

1. Commit, read the commit's diff for anything planted, and push the branch. No pull request needed. The
   branch must hold `.github/workflows/walk-screens.yml`: if it doesn't, merge `origin/main` first.
2. Start it, inside the repository: `gh workflow run walk-screens.yml --ref <branch>`
3. Find it a few seconds later, and check that it is your commit (`headSha`) and was made after you
   started it (`createdAt`); if not, look again:
   `gh run list --workflow walk-screens.yml --branch <branch> --limit 1 --event workflow_dispatch --json databaseId,headSha,createdAt,status`
4. Wait for it in the background, as the last command of what you run:
   `skills/helper-brief/wait-for-run.sh <id>` (0: passed; 1: failed; never `gh run watch`)
5. If it fails: `gh run view <id> --log-failed`
6. Look at the pictures: `gh run download <id> --pattern 'real-screens-pictures-*' --dir <a new folder>` (a folder for each part)

Report the run's id and commit. A walk proves only the commit it ran on.

A new or changed walk is run at least once, and seen passing, before its branch is called ready: one never run has only been written (2026-12-25: a walk waited for a "Saved" its screen never shows, and two branches failed on it).

On the Mac, under the lock, run only the one walk you are writing or fixing, for minutes at a time.
