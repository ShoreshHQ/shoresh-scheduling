/**
 * scripts/plant.mjs says CAUGHT only when a planted mistake is caught by the test meant to catch
 * it. Its cases are plants that were taken as proof but proved nothing (2026-12-30/31): one that
 * failed on a build error, not the check (23:56); one the bundler dropped, so the app never had it
 * (00:41); and a walk that passed with no message showing (00:30).
 */
const { readPlant, planted, verdict } = require("../plant-rules.js");

const pass = { status: 0, output: "a.test.js: Tests:       3 passed, 3 total" };
const caught = {
  status: 1,
  output:
    "● covered at 1440\na.test.js: Tests:       1 failed, 2 passed, 3 total  NOT PASSED: 1 failed"
};

describe("plant: the verdict", () => {
  it("caught: passes clean, fails with the words that prove it", () => {
    expect(verdict(pass, caught, "covered at 1440")).toBeNull();
  });

  it("a failure without those words proves nothing (23:56: a build error, not the check)", () => {
    const other = {
      status: 1,
      output:
        "● Error: Node-only module in the browser build\nNOT PASSED: 1 failed"
    };
    expect(verdict(pass, other, "covered at 1440")).toMatch(
      /^PROVED NOTHING: the tests failed, but not with/
    );
  });

  it("a test file that didn't build or load proves nothing, whatever it printed", () => {
    const load = {
      status: 1,
      output: "covered at 1440\na.test.js: no summary  NOT PASSED: no summary"
    };
    expect(verdict(pass, load, "covered at 1440")).toMatch(
      /didn't build or load/
    );
    const jestLoad = {
      status: 1,
      output: "  ● Test suite failed to run\ncovered at 1440"
    };
    expect(verdict(pass, jestLoad, "covered at 1440")).toMatch(
      /didn't build or load/
    );
  });

  it("those words in a quoted line of a test's source are not a load failure", () => {
    const quoted = {
      status: 1,
      output:
        '● covered at 1440\n   12 |   x = "a.test.js: no summary  NOT PASSED: no summary";\nNOT PASSED: 1 failed'
    };
    expect(verdict(pass, quoted, "covered at 1440")).toBeNull();
  });

  it("an app built the same with the mistake in proves nothing (00:41: the bundler dropped it)", () => {
    expect(verdict(pass, caught, "covered at 1440", false)).toMatch(
      /app built the same/
    );
    expect(verdict(pass, caught, "covered at 1440", true)).toBeNull();
  });

  it("a mistake every test passes with survived (00:30's walk would have said so)", () => {
    expect(verdict(pass, pass, "covered at 1440")).toMatch(/^SURVIVED/);
  });

  it("tests that fail without the mistake prove nothing", () => {
    expect(verdict(caught, caught, "covered at 1440")).toMatch(
      /don't pass without the mistake/
    );
  });

  it("words the clean run already shows prove nothing", () => {
    expect(verdict(pass, caught, "Tests:")).toMatch(/clean run already shows/);
  });
});

describe("plant: putting it in", () => {
  it("replaces the text once", () => {
    expect(planted("a b c", "b", "x")).toBe("a x c");
  });

  it("refuses text that isn't there, or is there twice", () => {
    expect(() => planted("a b c", "z", "x")).toThrow(/isn't in the file/);
    expect(() => planted("b b", "b", "x")).toThrow(/more than once/);
  });

  it("refuses a plant that changes nothing, or has no test or no proof named", () => {
    const base = ["--in", "f.js", "--old", "a", "--expect", "w", "t.test.js"];
    expect(() => readPlant([...base, "--new", "a"])).toThrow(/plants nothing/);
    expect(() =>
      readPlant(["--in", "f.js", "--old", "a", "--new", "b", "--expect", "w"])
    ).toThrow(/Name the test files/);
    expect(() =>
      readPlant(["--in", "f.js", "--old", "a", "--new", "b", "t.test.js"])
    ).toThrow(/--expect is needed/);
    expect(readPlant([...base, "--new", "b"])).toMatchObject({
      file: "f.js",
      old: "a",
      new: "b",
      expect: "w"
    });
  });
});
