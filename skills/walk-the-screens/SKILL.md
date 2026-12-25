---
name: walk-the-screens
description: Walk the full app's real screens in a browser on GitHub's Linux runners (about 4 minutes) instead of queueing for the shared Mac's one heavy job. Use for the final browser walk of any branch that touches the app outside Salesforce (cloudflare/app, screens/, or a Lightning screen), before saying it passes.
---

# Walk the real screens on GitHub

`.github/workflows/walk-screens.yml` builds the browser's core and the app from a pushed branch and
runs `npm run app:test` in the runner's Chrome: the same job CI runs on a pull request. Free for this
public repository, no secrets, nothing goes online.

1. Commit, read the commit's diff for anything planted, and push the branch. No pull request needed.
2. Start it: `gh workflow run walk-screens.yml --repo ShoreshHQ/shoresh-scheduling --ref <branch>`
3. Find it, and check that it is your commit (`headSha`):
   `gh run list --repo ShoreshHQ/shoresh-scheduling --workflow walk-screens.yml --branch <branch> --limit 1 --json databaseId,headSha,status`
4. Wait for it in the background: `gh run watch <id> --repo ShoreshHQ/shoresh-scheduling --exit-status`
5. If it fails: `gh run view <id> --repo ShoreshHQ/shoresh-scheduling --log-failed`
6. Look at the pictures: `gh run download <id> --repo ShoreshHQ/shoresh-scheduling --name real-screens-pictures --dir <a new folder>`

Report the run's id and commit. A walk proves only the commit it ran on.

On the Mac, under the lock, run only the one walk you are writing or fixing, for minutes at a time.
