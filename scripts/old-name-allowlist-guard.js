#!/usr/bin/env node
/**
 * The old-name allowlist only shrinks (scripts/old-name.js). A pull request may take entries out
 * of scripts/old-name-allowlist.json, never add one, unless its description says so in plain
 * words: a line starting "Old-name allowlist widened:" that names the entry's path and text, so
 * Greg sees every widening (project rule: a check is never loosened quietly).
 *
 * Usage: node scripts/old-name-allowlist-guard.js <base allowlist> [<pull request's allowlist>]
 * The pull request's description comes in the PR_BODY environment variable. A missing base file
 * means the allowlist is new (nothing to widen); the pull request's file defaults to
 * scripts/old-name-allowlist.json. Exits 1, naming each entry, if any is added unsaid.
 *
 * CI runs the base branch's copy, as it does apex-coverage-floors-guard.js, so a pull request
 * can't loosen the rule it is judged by; so it stays self-contained (no require of repository
 * files).
 */
const fs = require("fs");

const ALLOWLIST = "scripts/old-name-allowlist.json";

/** The entries of an allowlist file; null if there is no file. */
function readEntries(file) {
  if (!file || !fs.existsSync(file)) return null;
  const entries = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(entries))
    throw new Error(`${file} is not a list of entries`);
  return entries;
}

const keyOf = (e) => `${e.path}\u0001${e.anyText ? "*" : e.text}`;
const shown = (e) => `${e.path}: ${e.anyText ? "any text" : e.text}`;

/** The entries the pull request adds that its description doesn't name: ["path: text", ...]. */
function widened(base, head, body = "") {
  if (!base || !head) return [];
  const before = new Set(base.map(keyOf));
  const said = body
    .split(/\r?\n/)
    .filter((line) => /^\s*Old-name allowlist widened:/i.test(line));
  return head
    .filter((e) => !before.has(keyOf(e)))
    .filter(
      (e) =>
        !said.some(
          (line) =>
            line.includes(e.path) &&
            (e.anyText ? /any text/i.test(line) : line.includes(e.text))
        )
    )
    .map(shown);
}

function main(argv = process.argv.slice(2), env = process.env) {
  const [baseFile, headFile = ALLOWLIST] = argv;
  if (!baseFile) {
    console.error(
      "Usage: node scripts/old-name-allowlist-guard.js <base allowlist> [<pull request's allowlist>]"
    );
    return 2;
  }
  const added = widened(
    readEntries(baseFile),
    readEntries(headFile) || [],
    env.PR_BODY || ""
  );
  if (added.length) {
    console.error(
      `Old-name allowlist guard failed: this pull request adds ${added.length} entry(ies) to ${ALLOWLIST}. The list only shrinks; to widen it, say so in the pull request's description, one line each: "Old-name allowlist widened: <path> <text> (why)", then push a commit (a re-run reads the description as it was when the run started).`
    );
    for (const a of added) console.error(`  ${a}`);
    return 1;
  }
  console.log("Old-name allowlist guard passed: no entry added unsaid.");
  return 0;
}

if (require.main === module) process.exitCode = main();

module.exports = { widened, main };
