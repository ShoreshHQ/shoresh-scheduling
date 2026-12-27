/**
 * Roots' first trip in the org check is timed after one memory clean-up asked for before each of the first two trips, outside the timed
 * frames (scripts/a11y-browser-check.mjs, collectGarbage): Chrome owed the Salesforce page one
 * and paid it inside the first click, 76 to 204 ms, in 9 of 24 fresh loads (2026-12-27). Jest cannot
 * run the org, so these read the script's text: the call is made, in time, the limits are the same,
 * and a Chrome with no gc() fails the step in a sentence. Each plant is a slip made in a copy of the
 * text (never in a file); every one must be caught.
 */
const fs = require("node:fs");
const path = require("node:path");

const SOURCE = fs.readFileSync(
  path.join(__dirname, "..", "a11y-browser-check.mjs"),
  "utf8"
);

/** What is wrong with the text, one sentence each; empty when it is right. */
function problemsIn(text) {
  const problems = [];
  if (!/chromium\.launch\(\{[^}]*--js-flags=--expose-gc/s.test(text)) {
    problems.push("Chrome is not started with --js-flags=--expose-gc");
  }
  const polish = text.slice(text.indexOf("async function rootsPolish()"));
  const at = (needle) => {
    const found = [];
    for (
      let i = polish.indexOf(needle);
      i >= 0;
      i = polish.indexOf(needle, i + 1)
    )
      found.push(i);
    return found;
  };
  const calls = at("await collectGarbage(S);");
  const frames = at('await recordFrames("weeks");');
  // One before each of the two trips (out, then home), each ahead of its own recording.
  if (calls.length < 2) {
    problems.push("rootsPolish does not ask for the clean-up before each trip");
  } else if (
    calls[0] > frames[0] ||
    calls[1] > frames[1] ||
    calls[1] < frames[0]
  ) {
    problems.push("a clean-up comes after its trip's recording starts");
  }
  if (
    !/Enter"\);\n {2}const out = await framesSince\(\);\n {2}if \(out\.moves != null && out\.moves <= 250 && out\.gap <= 120\)/.test(
      polish
    )
  ) {
    problems.push("the first trip is not judged at 250 and 120");
  }
  if (
    !/out\.moves <= 250 && out\.gap <= 120[\s\S]*home\.moves <= 250 && home\.gap <= 120/.test(
      polish
    )
  ) {
    problems.push("the way home is not judged at 250 and 120");
  }
  const helper = text.slice(text.indexOf("async function collectGarbage"));
  if (
    !/typeof window\.gc !== "function"/.test(helper) ||
    !/results\.fail\(/.test(helper.slice(0, 900))
  ) {
    problems.push("a Chrome with no gc() does not fail in a sentence");
  }
  return problems;
}

describe("the org check's first Roots trip", () => {
  test("the script as it is has none of those problems", () => {
    expect(problemsIn(SOURCE)).toEqual([]);
  });

  const plants = {
    "the flag is taken off": (t) =>
      t.replaceAll("--js-flags=--expose-gc", "--x"),
    "the first call is taken out of rootsPolish": (t) =>
      t.replace("  await collectGarbage(S);\n", ""),
    "the call before the way home is taken out": (t) => {
      const i = t.lastIndexOf("  await collectGarbage(S);\n");
      return t.slice(0, i) + t.slice(i + "  await collectGarbage(S);\n".length);
    },
    "the call comes after recording starts": (t) =>
      t.replace(
        '  await collectGarbage(S);\n  await recordFrames("weeks");',
        '  await recordFrames("weeks");\n  await collectGarbage(S);'
      ),
    "the first trip's frame limit is raised": (t) =>
      t.replace(
        "out.moves <= 250 && out.gap <= 120",
        "out.moves <= 250 && out.gap <= 400"
      ),
    "the way home's frame limit is raised": (t) =>
      t.replace(
        "home.moves <= 250 && home.gap <= 120",
        "home.moves <= 250 && home.gap <= 400"
      ),
    "a missing gc is passed over silently": (t) =>
      t.replace(
        'typeof window.gc !== "function"',
        'typeof window.gc === "banana"'
      )
  };
  Object.entries(plants).forEach(([name, plant]) => {
    test(`caught: ${name}`, () => {
      const planted = plant(SOURCE);
      expect(planted).not.toBe(SOURCE);
      expect(problemsIn(planted).length).toBeGreaterThan(0);
    });
  });
});
