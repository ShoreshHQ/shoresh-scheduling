#!/usr/bin/env node
/**
 * A pull request from a `fix/` branch says, in its description, what stops the same failure coming
 * back: a line starting `Stops recurrence:` with something after it (a check, or a rule line).
 * Run by CI with HEAD_REF and PR_BODY set; any other branch passes.
 */
const MARK =
  /^[ \t]*(?:[-*][ \t]*)?(?:\*\*)?Stops recurrence(?::\*\*|\*\*:|:)[ \t]*[^\s*]/im;

function missing(branch, body) {
  if (!/^fix\//.test(branch || "")) return null;
  // A line inside an HTML comment is not shown, so it doesn't count.
  if (MARK.test((body || "").replace(/<!--[\s\S]*?-->/g, ""))) return null;
  return `A fix/ branch's pull request needs a line "Stops recurrence: <the check or rule line that stops this coming back>" in its description.`;
}

module.exports = { missing };

if (require.main === module) {
  const why = missing(process.env.HEAD_REF, process.env.PR_BODY);
  if (why) {
    console.error(`::error::${why}`);
    process.exit(1);
  }
  console.log("Stops recurrence: fine.");
}
