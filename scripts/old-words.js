#!/usr/bin/env node
/**
 * No Apex test still expects words the rulebook has changed. The full Apex run takes an hour and only a
 * batch gets one, so a message reworded in a pull request can leave a test expecting the old words with
 * nothing to say so (#932: "Elective seats screen" in two tests, after the title became "Elective Seats").
 *
 * The words: what a case in rulebook/cases answered on the base branch, two words or more, that no answer
 * there says now, but for the names the cases themselves were given ("Group A"). Fails on each string in
 * an Apex test that still has them, and on a changed file without "cases", which it can't read. All that a
 * deleted file said counts as gone.
 *
 * What it can't see: a message the rulebook doesn't hold, words split over two strings or with a
 * placeholder in them ({0}), and a case whose id changed with its words.
 *
 * Usage: node scripts/old-words.js BASE   (a commit; from the repository's top)
 */
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { lexApex } = require("./namespace-safety");

const ROOT = process.cwd();
const CASES = "rulebook/cases";
// Not in cases, and nothing in them that a person reads.
const NO_WORDS = /\/(atCamp|cells|work)\.json$/;
const CLASSES = "force-app/main/default/classes";
// A case's own label and what it is asked; the rest is what must come of it.
const NOT_ANSWERS = new Set(["id", "name", "protocol", "from", "ask", "input"]);

function* stringsIn(value) {
  if (typeof value === "string") {
    yield value;
  } else if (value !== null && typeof value === "object") {
    for (const one of Object.values(value)) yield* stringsIn(one);
  }
}

const answersOf = (one) =>
  Object.entries(one)
    .filter(([key]) => !NOT_ANSWERS.has(key))
    .flatMap(([, value]) => [...stringsIn(value)]);

const hasCases = (file) => Array.isArray(file?.cases);
const casesOf = (file) => (hasCases(file) ? file.cases : []);
/** Everything a file gives its cases, the camp's own names among it. */
const givenBy = ({ cases: _, ...rest }, cases) => [
  ...stringsIn(rest),
  ...cases.flatMap((one) =>
    Object.entries(one)
      .filter(([key]) => NOT_ANSWERS.has(key))
      .flatMap(([, value]) => [...stringsIn(value)])
  )
];

/**
 * The words the cases in both files answered before (every case, when `after` is gone), and none in `all` (every file as it is now)
 * answers. A name the cases were given is the made-up camp's, not Shoresh's wording.
 */
function goneWords(before, after, all = [after]) {
  const kept = new Set(casesOf(after).map(({ id }) => id));
  const cases = casesOf(before).filter(({ id }) => !after || kept.has(id));
  const rest = new Set([
    ...givenBy(before, casesOf(before)),
    ...all.flatMap((file) => casesOf(file).flatMap(answersOf))
  ]);
  return [...new Set(cases.flatMap(answersOf))].filter(
    (words) => /\p{L}\S* +\S*\p{L}/u.test(words) && !rest.has(words)
  );
}

/** Whether `text` has these words anywhere, not as a part of longer ones. */
const has = (text, words) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])${words.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")}(?![\\p{L}\\p{N}])`,
    "u"
  ).test(text);

/** Each string of an Apex class that has one of these words: { line, words }. */
const stillSaid = (source, gone) =>
  lexApex(source).strings.flatMap(({ line, text }) =>
    gone.filter((words) => has(text, words)).map((words) => ({ line, words }))
  );

function main(base) {
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 2 ** 28
    });
  const read = (file) =>
    JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));
  // Each file as it was called, and as it is now (none when it is gone).
  const changed = git("diff", "--name-status", "-M", base, "--", CASES)
    .split("\n")
    .map((line) => line.split("\t"))
    .filter(([how, was]) => /^[MRD]/.test(how) && !NO_WORDS.test(was))
    .map(([how, was, now = was]) => ({
      was: JSON.parse(git("show", `${base}:${was}`)),
      now: how === "D" ? null : read(now),
      name: now
    }));
  if (changed.length === 0) {
    console.log("Nothing to compare: no rulebook case changed.");
    return;
  }
  const lost = changed
    .filter(({ now }) => now && !hasCases(now))
    .map(({ name }) => `${name} has no cases`);
  if (lost.length > 0) {
    console.error(`Can't compare the rulebook's words:\n${lost.join("\n")}`);
    process.exit(1);
  }
  const all = fs
    .readdirSync(path.join(ROOT, CASES), { recursive: true })
    .filter((name) => name.endsWith(".json"))
    .map((name) => read(path.join(CASES, name)));
  const gone = [
    ...new Set(changed.flatMap(({ was, now }) => goneWords(was, now, all)))
  ];
  // By what they are, not their names: made-up camps and shared cases are test classes too.
  const tests = fs
    .readdirSync(path.join(ROOT, CLASSES))
    .filter((name) => name.endsWith(".cls"))
    .map((name) => [
      name,
      fs.readFileSync(path.join(ROOT, CLASSES, name), "utf8")
    ])
    .filter(([, source]) => /@IsTest\b/i.test(lexApex(source).code));
  if (tests.length === 0) {
    console.error(`No Apex test class found in ${CLASSES}.`);
    process.exit(1);
  }
  const found = tests.flatMap(([name, source]) =>
    stillSaid(source, gone).map(
      ({ line, words }) => `${CLASSES}/${name}:${line} says "${words}"`
    )
  );
  if (found.length > 0) {
    console.error(
      `The rulebook no longer says these words, and an Apex test still expects them:\n${found.join("\n")}`
    );
    process.exit(1);
  }
  console.log(
    `Old words check passed: ${gone.length} gone from the rulebook, none left in ${tests.length} Apex test classes.`
  );
}

if (require.main === module) {
  if (!process.argv[2]) {
    console.error("Usage: node scripts/old-words.js BASE");
    process.exit(2);
  }
  main(process.argv[2]);
}

module.exports = { goneWords, stillSaid };
