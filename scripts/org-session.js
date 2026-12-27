/**
 * Asking the test org through `sf`, for the by-hand scripts that sign in to it
 * (a11y-browser-check.mjs, e2e-connect.js, large-camp.js, break-rebuild/lib.js): run `sf ... --json`
 * and read the answer, and run anonymous Apex and say what went wrong in words. Whether CI is using
 * the org is not asked here: each script asks ci-busy.js itself, and says its own words.
 *
 * Each script said its Apex errors a little differently, and each way is kept as an option:
 *  - label: the script's name for the run, so a failure reads "<label> failed: <why>" (none: bare)
 *  - unreadable: the sentence thrown when sf's answer isn't JSON (none: sf's own words are the why)
 *  - lastResort: what follows the compile problem and the exception message when the answer has
 *    neither: "sfMessage" (sf's own message, the default) or "stackTrace" (the exception's trace)
 *  - noReason: the why when there is none ("no answer")
 *  - showLine: add " (line N)" when Salesforce says which line
 *  - cwd, timeoutMs: where sf runs, and how long it may take (default: this folder, no limit)
 * Nothing here prints or keeps a sign-in link, token or org username.
 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

/**
 * Runs `sf <args> --json` and returns the JSON it answered. When it didn't answer in JSON (sf
 * missing, killed, or talking plainly) the answer is { status, message, unreadable: true }, the
 * message being what sf wrote on stderr, else on stdout, else nothing; with a time limit that ran
 * out, timedOut is true as well.
 */
function sfJson(args, { cwd, timeoutMs } = {}) {
  const run = spawnSync("sf", [...args, "--json"], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, SF_DISABLE_AUTOUPDATE: "true" },
    cwd,
    timeout: timeoutMs
  });
  const timedOut = run.error && run.error.code === "ETIMEDOUT";
  try {
    const said = timedOut ? null : JSON.parse(run.stdout);
    if (said && typeof said === "object") return said;
  } catch {
    // not JSON: told below
  }
  return {
    status: run.status,
    message: run.stderr || run.stdout,
    unreadable: true,
    ...(timedOut ? { timedOut: true } : {})
  };
}

/** Runs the anonymous Apex in a file in `org`; returns its debug log, or throws what went wrong. */
function apexFile(file, { org, ...options }) {
  const {
    label,
    unreadable,
    lastResort = "sfMessage",
    noReason = "no answer",
    showLine = false,
    cwd,
    timeoutMs
  } = options;
  const said = sfJson(["apex", "run", "--file", file, "--target-org", org], {
    cwd,
    timeoutMs
  });
  const failed = (why) =>
    new Error(`${label ? `${label} failed: ` : ""}${why}`);
  if (said.timedOut) {
    throw failed(`sf gave no answer within ${timeoutMs / 1000} seconds`);
  }
  if (said.unreadable && unreadable) throw new Error(unreadable);
  const result = said.result;
  if (!result?.success) {
    const why =
      result?.compileProblem ||
      result?.exceptionMessage ||
      (lastResort === "stackTrace"
        ? result?.exceptionStackTrace
        : said.message) ||
      noReason;
    throw failed(
      `${why}${showLine && result?.line > 0 ? ` (line ${result.line})` : ""}`
    );
  }
  return result.logs || "";
}

/** Runs anonymous Apex source in `org` (see apexFile for the options); returns its debug log. */
function apex(source, options) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "org-session-"));
  try {
    const file = path.join(dir, "run.apex");
    fs.writeFileSync(file, source);
    return apexFile(file, options);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { sfJson, apex, apexFile };
