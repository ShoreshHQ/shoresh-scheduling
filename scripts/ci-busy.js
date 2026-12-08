/**
 * Is a CI run using the shared test org? The one answer for every by-hand script
 * that must not touch the org while CI does (CLAUDE.md, "Don't use the test org while a CI run is
 * using it"): a11y-browser-check.mjs, e2e-connect.js, large-camp.js, run-apex-tests.mjs and
 * break-rebuild/lib.js. The session guard (dotfiles claude/hooks/guard.py, ci_using_test_org)
 * asks the same thing.
 *
 * Busy when a run that is queued, in progress, waiting, pending or requested:
 *  - has a "Scratch org ..." job that hasn't finished, or
 *  - has no jobs yet and was created in the last 30 minutes (a fresh push whose jobs aren't made
 *    yet may be about to take the org; one with no jobs after that long is a run GitHub never
 *    started, like 47899624194 of 2026-12-07, which can be neither cancelled nor deleted).
 * A run that never touches the org (a push to main, whose org job is skipped) is not busy.
 * A run with no jobs older than 30 minutes is not busy and is named in `ignored`.
 * When GitHub can't be read, or a run's creation time can't be read, it throws or says busy;
 * callers stop as they always did.
 */
const { execFileSync } = require("child_process");

const REPO = "ShoreshHQ/shoresh-scheduling";
const STATUSES = ["in_progress", "queued", "waiting", "pending", "requested"];
const ORG_JOB = /Scratch org/;
const FRESH_MS = 30 * 60 * 1000;

/** Asks `gh` (args, then --repo) and parses its JSON; throws when it can't. */
function ghJson(args) {
  const out = execFileSync("gh", [...args, "--repo", REPO], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 30 * 1000
  });
  return JSON.parse(out || "null");
}

/**
 * @param {{ gh?: (args: string[]) => any, now?: number }} [options] gh and the clock, for tests
 * @returns {{ busy: boolean, ignored: string[] }}
 */
function ciUsingTheOrg({ gh = ghJson, now = Date.now() } = {}) {
  let busy = false;
  const ignored = [];
  const seen = new Set();
  for (const status of STATUSES) {
    const runs =
      gh([
        "run",
        "list",
        "--status",
        status,
        "--json",
        "databaseId,createdAt"
      ]) || [];
    for (const { databaseId, createdAt } of runs) {
      if (seen.has(databaseId)) continue;
      seen.add(databaseId);
      const { jobs = [] } =
        gh(["run", "view", String(databaseId), "--json", "jobs"]) || {};
      if (!jobs.length) {
        const age = now - Date.parse(createdAt);
        // An unreadable time counts as fresh: when in doubt, busy.
        if (Number.isNaN(age) || age < FRESH_MS) {
          busy = true;
        } else {
          ignored.push(
            `ignored: run ${databaseId} ${status} with no jobs since ${createdAt}`
          );
        }
      } else if (
        jobs.some((j) => ORG_JOB.test(j.name || "") && j.status !== "completed")
      ) {
        busy = true;
      }
    }
  }
  return { busy, ignored };
}

module.exports = { ciUsingTheOrg, FRESH_MS };
