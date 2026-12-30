---
name: walk-the-screens
description: Walk the full app's real screens in a browser on GitHub's Linux runners (about 4 minutes) instead of queueing for the shared Mac's one heavy job. Use to run a walk you are writing or fixing, or to get pictures of a screen or a look in a browser, before a pull request exists. The pull request's own checks walk everything once, so don't run it just to repeat them.
---

# Walk the real screens on GitHub

`.github/workflows/walk-screens.yml` builds the browser's core and the app from a pushed branch and
runs `npm run app:test` in the runner's Chrome, on three machines that each take a third of the test files: the same job CI runs on a pull request. Free for this
public repository, no secrets, nothing goes online.

1. Commit, read the commit's diff for anything planted, and push it to a throwaway branch,
   `git push origin HEAD:wip/walk-<name>` (delete it after: `git push origin :wip/walk-<name>`). No pull
   request is opened from it. The branch must hold `.github/workflows/walk-screens.yml`: if it doesn't, merge `origin/main` first.
2. Start it, inside the repository: `gh workflow run walk-screens.yml --ref wip/walk-<name>`
3. Find it a few seconds later, and check that it is your commit (`headSha`) and was made after you
   started it (`createdAt`); if not, look again:
   `gh run list --workflow walk-screens.yml --branch wip/walk-<name> --limit 1 --event workflow_dispatch --json databaseId,headSha,createdAt,status`
4. Wait for it in the background: `gh run watch <id> --exit-status`
5. If it fails: `gh run view <id> --log-failed`
6. Look at the pictures: `gh run download <id> --pattern 'real-screens-pictures-*' --dir <a new folder>` (a folder for each part)

Report the run's id and commit. A walk proves only the commit it ran on.

A new or changed walk is run at least once, and seen passing, before its branch is called ready: one never run has only been written (2026-12-25: a walk waited for a "Saved" its screen never shows, and two branches failed on it).

On the Mac, under the lock, run only the one walk you are writing or fixing, for minutes at a time.
