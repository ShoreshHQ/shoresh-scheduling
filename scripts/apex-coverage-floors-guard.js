#!/usr/bin/env node
/**
 * Coverage floors only go up (CI-2, docs/ci-setup.md). scripts/apex-coverage-floors.json pins the
 * Apex classes that were under 90% when the per-class check came in; every other class needs 90%
 * (scripts/run-apex-tests.mjs). A pull request may raise a floor or take a class out (it then
 * needs 90%), never lower one or add a class (that lowers its bar from 90%). Every floor must be a
 * whole number from 0 to 89 (under the runner's MIN_CLASS_COVERAGE): a class at 90 or more leaves
 * the file. The runner imports goodFloor from here, so the two accept the same values (on
 * 2026-12-01 floors of 92, 99 and 96 passed this check and stopped only the hour-long org run).
 *
 * It also holds the runner's limits (scripts/run-apex-tests.mjs): MIN_COVERAGE and
 * MIN_CLASS_COVERAGE may only go up, and FLOORS_FILE must stay the same file.
 *
 * Usage: node scripts/apex-coverage-floors-guard.js <base floors file> [<pull request's floors file>
 *   [<base runner> [<pull request's runner>]]]
 * The pull request's files default to scripts/apex-coverage-floors.json and
 * scripts/run-apex-tests.mjs; with no base runner the runner isn't compared. A missing base file means
 * there were no floors to lower; a missing pull request file means every class needs 90% (fine).
 * Exits 1, naming each class, if any floor goes down, is added, or isn't a whole number under the
 * pull request's MIN_CLASS_COVERAGE.
 *
 * CI runs the base branch's copy, as it does scripts/ci-pr-category.js, so a pull request can't
 * loosen the rule it is judged by; so it stays self-contained (no require of repository files).
 */
const fs = require("fs");

const FLOORS_FILE = "scripts/apex-coverage-floors.json";

/** { Class: floor } from a file; null if there is no file (or, for the base, an empty one). Throws
 * on a file that can't be read, and on an empty pull request file, which the runner can't read. */
function readFloors(file, emptyIsNone = true) {
  if (!file || !fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, "utf8");
  if (!text.trim()) {
    if (emptyIsNone) return null;
    throw new Error(`${file} is empty: take the file out instead`);
  }
  const floors = JSON.parse(text);
  if (floors === null || typeof floors !== "object" || Array.isArray(floors)) {
    throw new Error(`${file} is not a list of classes`);
  }
  return floors;
}

// Every class not in the floors file needs this much; the runner's MIN_CLASS_COVERAGE, used when
// the runner's own value can't be read.
const CLASS_COVERAGE = 90;

/** Whether a floor is one the runner accepts: a whole number from 0 to classCoverage - 1. */
function goodFloor(value, classCoverage = CLASS_COVERAGE) {
  return Number.isInteger(value) && value >= 0 && value < classCoverage;
}

/** Each floor that isn't a whole number from 0 to classCoverage - 1: ["Class: 92 is not ...", ...]. */
function badFloors(floors, classCoverage = CLASS_COVERAGE) {
  if (!floors) return [];
  return Object.keys(floors)
    .sort()
    .filter((name) => !goodFloor(floors[name], classCoverage))
    .map(
      (name) =>
        `${name}: ${JSON.stringify(floors[name])} is not a whole number from 0 to ${classCoverage - 1} (a class at ${classCoverage}% or more leaves the file)`
    );
}

/** Each floor the pull request lowers or adds: ["Class: 80% -> 75%", ...]. Floors that aren't
 * numbers are badFloors' to report. */
function lowered(base, head) {
  if (!base || !head) return [];
  const out = [];
  for (const name of Object.keys(head).sort()) {
    const now = head[name];
    if (!Number.isFinite(now)) continue;
    if (!Object.hasOwn(base, name)) {
      out.push(`${name}: added at ${now}% (it needed 90%)`);
    } else if (now < base[name]) {
      out.push(`${name}: ${base[name]}% -> ${now}%`);
    }
  }
  return out;
}

// The runner's limits (scripts/run-apex-tests.mjs): a pull request may raise a number, never
// lower it, and may not point the runner at another floors file.
const RUNNER_NUMBERS = ["MIN_COVERAGE", "MIN_CLASS_COVERAGE"];
const RUNNER_FILE_NAME = "FLOORS_FILE";

/** `const NAME = value;` from the runner's source: a number, a string, or undefined. */
function constant(source, name) {
  const m = new RegExp(
    `^const\\s+${name}\\s*=\\s*(?:(\\d+(?:\\.\\d+)?)|"([^"]*)")\\s*;`,
    "m"
  ).exec(source);
  if (!m) return undefined;
  return m[1] !== undefined ? Number(m[1]) : m[2];
}

/** Each runner limit the pull request lowers or changes: ["MIN_COVERAGE: 75 -> 70", ...]. */
function runnerLoosened(baseSource, headSource) {
  if (baseSource == null) return [];
  if (headSource == null) return ["scripts/run-apex-tests.mjs: taken out"];
  const out = [];
  for (const name of RUNNER_NUMBERS) {
    const was = constant(baseSource, name);
    const now = constant(headSource, name);
    if (was === undefined) continue;
    if (typeof now !== "number") out.push(`${name}: ${was} -> can't be read`);
    else if (now < was) out.push(`${name}: ${was} -> ${now}`);
  }
  const was = constant(baseSource, RUNNER_FILE_NAME);
  const now = constant(headSource, RUNNER_FILE_NAME);
  if (was !== undefined && now !== was) {
    out.push(
      `${RUNNER_FILE_NAME}: ${JSON.stringify(was)} -> ${now === undefined ? "can't be read" : JSON.stringify(now)}`
    );
  }
  return out;
}

function readText(file) {
  return file && fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
}

function main(args) {
  const [
    baseFile,
    headFile = FLOORS_FILE,
    baseRunner,
    headRunner = "scripts/run-apex-tests.mjs"
  ] = args;
  let base;
  let head;
  try {
    base = readFloors(baseFile);
    head = readFloors(headFile, false);
  } catch (e) {
    console.error(`Coverage floors check failed: ${e.message}`);
    return 1;
  }
  const headSource = readText(headRunner);
  const read = constant(headSource ?? "", "MIN_CLASS_COVERAGE");
  const classCoverage = typeof read === "number" ? read : CLASS_COVERAGE;
  const bad = badFloors(head, classCoverage);
  const down = [
    ...lowered(base, head),
    ...runnerLoosened(readText(baseRunner), headSource)
  ];
  if (bad.length) {
    console.error(
      `Coverage floors check failed (CI-2): each floor in ${FLOORS_FILE} must be a whole number from 0 to ${classCoverage - 1}, the values scripts/run-apex-tests.mjs accepts. Take out a class at ${classCoverage}% or more:`
    );
    bad.forEach((d) => console.error(`  ${d}`));
  }
  if (down.length) {
    console.error(
      `Coverage floors check failed (CI-2): a floor in ${FLOORS_FILE}, and the runner's limits in scripts/run-apex-tests.mjs, may only go up. Add tests instead:`
    );
    down.forEach((d) => console.error(`  ${d}`));
  }
  if (bad.length || down.length) return 1;
  console.log(
    `Coverage floors check passed: every floor in ${FLOORS_FILE} is a whole number under ${classCoverage}, none went down or was added, and the runner's limits held.`
  );
  return 0;
}

module.exports = {
  goodFloor,
  badFloors,
  lowered,
  runnerLoosened,
  readFloors,
  main
};

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
