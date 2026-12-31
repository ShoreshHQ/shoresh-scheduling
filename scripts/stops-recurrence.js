#!/usr/bin/env node
/**
 * A fix says, in its pull request's description, what stops the same failure coming back: a line
 * starting `Stops recurrence:` with something after it (a check, or a rule line). Asked of a pull
 * request from a `fix/` branch, and of a batch that merges one.
 *
 * Usage: node scripts/stops-recurrence.js [<base>]   (HEAD_REF and PR_BODY in the environment)
 * With a base, the fix/ branches in <base>..HEAD are found: by the branch where it is here, and by
 * a merge's words ("Join origin/fix/x", "Merge branch 'fix/x'") where only commits are, as on CI.
 */
const { execFileSync } = require("child_process");
const { shown } = require("./limits-guard");

const MARK =
  /^[ \t]*(?:[-*][ \t]*)?(?:\*\*)?Stops recurrence(?::\*\*|\*\*:|:)[ \t]*[^\s*]/im;

/** The fix/ branches merged or committed between base and HEAD. */
function merged(base, cwd = ".") {
  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8" })
      .split("\n")
      .filter(Boolean);
  const found = new Set();
  for (const subject of git("log", "--merges", "--format=%s", `${base}..HEAD`))
    for (const [, name] of subject.matchAll(/(?:^|[\s'"/])(fix\/[\w./-]*\w)/g))
      found.add(name);
  const inHere = new Set(git("rev-list", `${base}..HEAD`));
  for (const line of git(
    "for-each-ref",
    "--format=%(objectname) %(refname)",
    "refs/heads/fix",
    "refs/remotes/origin/fix"
  )) {
    const [sha, ref] = line.split(" ");
    if (inHere.has(sha))
      found.add(ref.replace(/^refs\/(heads|remotes\/origin)\//, ""));
  }
  return [...found].sort();
}

function missing(branch, body, fixes = []) {
  const names = /^fix\//.test(branch || "") ? [branch] : fixes;
  // A line inside an HTML comment is not shown, so it doesn't count.
  if (!names.length || MARK.test(shown(body))) return null;
  return `${names.join(", ")}: a fix needs a line "Stops recurrence: <the check or rule line that stops this coming back>" in the pull request's description (before there is one: npm run ready -- --pr-body <file>).`;
}

module.exports = { missing, merged };

if (require.main === module) {
  const base = process.argv[2];
  const why = missing(
    process.env.HEAD_REF,
    process.env.PR_BODY,
    base ? merged(base) : []
  );
  if (why) {
    console.error(`::error::${why}`);
    process.exit(1);
  }
  console.log("Stops recurrence: fine.");
}
