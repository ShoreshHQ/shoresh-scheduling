#!/usr/bin/env node
/**
 * No Apex test still expects words the rulebook has changed. The full Apex run takes an hour and only a
 * batch gets one, so a message reworded in a pull request can leave a test expecting the old words with
 * nothing to say so (#932: "Elective seats screen" in two tests, after the title became "Elective Seats").
 *
 * The words: what a case in rulebook/cases answered on the base branch, two words or more, that no answer
 * there says now, but for the names the cases themselves were given ("Group A"). Fails on each string in an Apex test that still has them. What it can't see: a
 * message the rulebook doesn't hold, and words split over two strings.
 *
 * Usage: node scripts/old-words.js BASE   (a commit; exit 1, listing each one, if any is found)
 */
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { lexApex } = require("./namespace-safety");

const ROOT = path.resolve(__dirname, "..");
const CASES = "rulebook/cases";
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

const casesOf = (file) => (Array.isArray(file.cases) ? file.cases : []);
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
 * The words the cases in both files answered before, and none in `all` (every file as it is now)
 * answers. A name the cases were given is the made-up camp's, not Shoresh's wording.
 */
function goneWords(before, after, all = [after]) {
  const kept = new Set(casesOf(after).map(({ id }) => id));
  const cases = casesOf(before).filter(({ id }) => kept.has(id));
  const rest = new Set([
    ...givenBy(before, casesOf(before)),
    ...all.flatMap((file) => casesOf(file).flatMap(answersOf))
  ]);
  return [...new Set(cases.flatMap(answersOf))].filter(
    (words) => /\p{L}\S* +\S*\p{L}/u.test(words) && !rest.has(words)
  );
}

const isWordAt = (text, at) => at >= 0 && /[\p{L}\p{N}]/u.test(text[at] ?? "");
/** Whether `text` has these words, not as a part of longer ones. */
function has(text, words) {
  const at = text.indexOf(words);
  return (
    at >= 0 && !isWordAt(text, at - 1) && !isWordAt(text, at + words.length)
  );
}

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
  const changed = git(
    ...["diff", "--name-only", "--diff-filter=M", base],
    ...["--", `${CASES}/**.json`]
  )
    .split("\n")
    .filter(Boolean);
  const read = (file) =>
    JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));
  const all =
    changed.length === 0
      ? []
      : fs
          .readdirSync(path.join(ROOT, CASES), { recursive: true })
          .filter((name) => name.endsWith(".json"))
          .map((name) => read(path.join(CASES, name)));
  const gone = [
    ...new Set(
      changed.flatMap((file) =>
        goneWords(JSON.parse(git("show", `${base}:${file}`)), read(file), all)
      )
    )
  ];
  const found = fs
    .readdirSync(path.join(ROOT, CLASSES))
    .filter((name) => name.endsWith("Test.cls"))
    .flatMap((name) =>
      stillSaid(
        fs.readFileSync(path.join(ROOT, CLASSES, name), "utf8"),
        gone
      ).map(({ line, words }) => `${CLASSES}/${name}:${line} says "${words}"`)
    );
  if (found.length > 0) {
    console.error(
      `The rulebook no longer says these words, and an Apex test still expects them:\n${found.join("\n")}`
    );
    process.exit(1);
  }
  console.log(
    `Old words check passed: ${gone.length} changed in the rulebook, none left in an Apex test.`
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
