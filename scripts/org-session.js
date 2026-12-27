/**
 * Asking the test org through `sf`, for the by-hand scripts that sign in to it (a11y-browser-check,
 * e2e-connect, large-camp, break-rebuild). Whether CI is using the org is not asked here: each
 * script asks ci-busy.js itself.
 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

/** Runs `sf <args> --json`; the JSON it answered, else { status, message } with sf's own words. */
function sfJson(args) {
  const run = spawnSync("sf", [...args, "--json"], {
    cwd: path.join(__dirname, ".."),
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, SF_DISABLE_AUTOUPDATE: "true" }
  });
  try {
    return JSON.parse(run.stdout);
  } catch {
    return { status: run.status, message: run.stderr || run.stdout };
  }
}

/**
 * Runs anonymous Apex in `org`; returns its debug log. A failure throws "<label> failed: <why>
 * (line N)": the compile problem, else the exception message, else the first line of its trace,
 * else that none was given, or no answer. Never sf's own words: they can hold a username or a
 * sign-in link.
 */
function apex(source, { org, label = "Anonymous Apex" }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "org-session-"));
  try {
    const file = path.join(dir, "run.apex");
    fs.writeFileSync(file, source);
    const said = sfJson(["apex", "run", "--file", file, "--target-org", org]);
    // sf answers a run that failed under `data`, one that worked under `result`.
    const result = said && (said.result || said.data);
    if (result && result.success) return result.logs || "";
    const why =
      (result &&
        (result.compileProblem ||
          result.exceptionMessage ||
          (result.exceptionStackTrace || "").split("\n")[0])) ||
      (result && result.success === false
        ? "the test org gave no reason"
        : "no answer from the test org: run sf org display to see why");
    const line = result && result.line > 0 ? ` (line ${result.line})` : "";
    throw new Error(`${label} failed: ${why}${line}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { sfJson, apex };
