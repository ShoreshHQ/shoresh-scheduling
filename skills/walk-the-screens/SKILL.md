---
name: walk-the-screens
description: Walk the full app's real screens in a browser on GitHub's Linux runners (about 4 minutes). Use when a walk, or pictures of a screen, already pass on this Mac and the piece needs its one run on GitHub.
---

# Walk the real screens on GitHub

A piece may run once on GitHub, and only after passing here (Greg, 2026-12-30). Write and fix a
walk, or a screen's pictures, on the Mac in a turn (`heavy-lock.sh run`). Then the piece has one run
here, on a commit that passed `npm run ready -- --piece` (which runs the walk files that changed) and on
which its own walk passed on the Mac. The batch's `npm run ready` runs every walk before the push, and
GitHub runs them once more on its pull request.

`.github/workflows/walk-screens.yml` builds the browser's core and the app from a pushed branch and
runs `npm run app:test` in the runner's Chrome, on three machines that each take a third of the test
files. Free for this public repository, no secrets, nothing goes online.

1. Commit, read the commit's diff for anything planted, and push it to a throwaway branch,
   `git push origin HEAD:wip/walk-<name>` (delete it after: `git push origin :wip/walk-<name>`). No pull
   request is opened from it. The branch must hold `.github/workflows/walk-screens.yml`: if it doesn't, merge `origin/main` first.
2. Start it, inside the repository: `gh workflow run walk-screens.yml --ref wip/walk-<name>`
3. Find it a few seconds later, and check that it is your commit (`headSha`) and was made after you
   started it (`createdAt`); if not, look again:
   `gh run list --workflow walk-screens.yml --branch wip/walk-<name> --limit 1 --event workflow_dispatch --json databaseId,headSha,createdAt,status`
4. Wait for it in the background, as the last command of what you run:
   `skills/helper-brief/wait-for-run.sh <id>` (0: passed; 1: failed; never `gh run watch`)
5. If it fails: `gh run view <id> --log-failed`
6. Look at the pictures: `gh run download <id> --pattern 'real-screens-pictures-*' --dir <a new folder>` (a folder for each part)

Report the run's id and commit. A walk proves only the commit it ran on. A walk never seen passing
has only been written (2026-12-25: a walk waited for a "Saved" its screen never shows, and two
branches failed on it).
