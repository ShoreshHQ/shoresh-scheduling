/**
 * The org check starts Chrome with --js-flags=--expose-gc, to pay the Salesforce page's memory
 * clean-up before Roots' first trips (scripts/a11y-browser-check.mjs, collectGarbage), and keeps
 * the two frame limits it judges those trips by: a card starts to grow within 250 ms and no frame
 * is held over 120 ms, out and home. Jest cannot run the org, so this reads the script's text, with
 * its whitespace collapsed so tidying (prettier) does not break it. Each plant is a slip made in a
 * copy of the text (never in a file); every one must be caught.
 */
const fs = require("node:fs");
const path = require("node:path");

const SOURCE = fs.readFileSync(
  path.join(__dirname, "..", "a11y-browser-check.mjs"),
  "utf8"
);

const flat = (text) => text.replace(/\s+/g, " ");

/** What is wrong with the text, one sentence each; empty when it is right. */
function problemsIn(text) {
  const code = flat(text);
  const problems = [];
  if (!/chromium\.launch\( ?\{[^}]*--js-flags=--expose-gc/.test(code)) {
    problems.push("Chrome is not started with --js-flags=--expose-gc");
  }
  ["out", "home"].forEach((trip) => {
    const limit = new RegExp(`${trip}\\.moves <= 250 && ${trip}\\.gap <= 120`);
    if (!limit.test(code)) {
      problems.push(`the trip ${trip} is not judged at 250 and 120`);
    }
  });
  return problems;
}

describe("the org check's first Roots trips", () => {
  test("the script as it is has none of those problems", () => {
    expect(problemsIn(SOURCE)).toEqual([]);
  });

  const plants = {
    "the flag is taken off": (t) =>
      t.replaceAll("--js-flags=--expose-gc", "--x"),
    "the way out's frame limit is raised": (t) =>
      t.replace(
        "out.moves <= 250 && out.gap <= 120",
        "out.moves <= 250 && out.gap <= 400"
      ),
    "the way home's frame limit is raised": (t) =>
      t.replace(
        "home.moves <= 250 && home.gap <= 120",
        "home.moves <= 250 && home.gap <= 400"
      ),
    "the way out's start limit is raised": (t) =>
      t.replace("out.moves <= 250", "out.moves <= 900")
  };
  Object.entries(plants).forEach(([name, plant]) => {
    test(`caught: ${name}`, () => {
      const planted = plant(SOURCE);
      expect(planted).not.toBe(SOURCE);
      expect(problemsIn(planted).length).toBeGreaterThan(0);
    });
  });

  test("a tidied copy (every run of white space changed) is still right", () => {
    expect(problemsIn(SOURCE.replace(/ {2}/g, "\n    "))).toEqual([]);
  });
});
