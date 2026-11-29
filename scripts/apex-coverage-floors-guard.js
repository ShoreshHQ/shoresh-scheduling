#!/usr/bin/env node
/**
 * Coverage floors only go up (CI-2, docs/ci-setup.md). scripts/apex-coverage-floors.json pins the
 * Apex classes that were under 90% when the per-class check came in; every other class needs 90%
 * (scripts/run-apex-tests.mjs). A pull request may raise a floor or take a class out (it then
 * needs 90%), never lower one or add a class (that lowers its bar from 90%).
 *
 * Usage: node scripts/apex-coverage-floors-guard.js <base floors file> [<pull request's floors file>]
 * The pull request's file defaults to scripts/apex-coverage-floors.json. A missing base file means
 * there were no floors to lower; a missing pull request file means every class needs 90% (fine).
 * Exits 1, naming each class, if any floor goes down or is added.
 *
 * CI runs the base branch's copy, as it does scripts/ci-pr-category.js, so a pull request can't
 * loosen the rule it is judged by; so it stays self-contained (no require of repository files).
 */
const fs = require("fs");

const FLOORS_FILE = "scripts/apex-coverage-floors.json";

/** { Class: floor } from a file; null if there is no file. Throws on a file that can't be read. */
function readFloors(file) {
  if (!file || !fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, "utf8");
  if (!text.trim()) return null;
  const floors = JSON.parse(text);
  if (floors === null || typeof floors !== "object" || Array.isArray(floors)) {
    throw new Error(`${file} is not a list of classes`);
  }
  return floors;
}

/** Each floor the pull request lowers or adds: ["Class: 80% -> 75%", ...]. */
function lowered(base, head) {
  if (!base || !head) return [];
  const out = [];
  for (const name of Object.keys(head).sort()) {
    const now = head[name];
    if (!Number.isFinite(now)) {
      out.push(`${name}: ${JSON.stringify(now)} is not a number`);
    } else if (!(name in base)) {
      out.push(`${name}: added at ${now}% (it needed 90%)`);
    } else if (now < base[name]) {
      out.push(`${name}: ${base[name]}% -> ${now}%`);
    }
  }
  return out;
}

function main(args) {
  const [baseFile, headFile = FLOORS_FILE] = args;
  let base;
  let head;
  try {
    base = readFloors(baseFile);
    head = readFloors(headFile);
  } catch (e) {
    console.error(`Coverage floors check failed: ${e.message}`);
    return 1;
  }
  const down = lowered(base, head);
  if (down.length) {
    console.error(
      `Coverage floors check failed (CI-2): a floor in ${FLOORS_FILE} may only go up. Add tests instead:`
    );
    down.forEach((d) => console.error(`  ${d}`));
    return 1;
  }
  console.log(
    `Coverage floors check passed: no floor in ${FLOORS_FILE} went down or was added.`
  );
  return 0;
}

module.exports = { lowered, readFloors, main };

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
