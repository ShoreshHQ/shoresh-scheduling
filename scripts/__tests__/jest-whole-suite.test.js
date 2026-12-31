/**
 * The shared Mac: Jest's global setup (jest/build-connector.js) refuses a run with more than two
 * workers, and a whole suite run by hand (2026-11-09: the Mac froze and needed a restart).
 */
const { refusal } = require("../../jest/build-connector");

const run = (config, argv = [], env = {}) =>
  refusal({ maxWorkers: 2, ...config }, ["node", "jest", ...argv], env);

describe("a Jest run too big for the Mac", () => {
  it("is refused with more than two workers, even when files are named", () => {
    expect(run({ maxWorkers: 8, nonFlagArgs: ["a.test.js"] })).toMatch(
      /maxWorkers=2/
    );
  });

  it("is refused when it names no test path", () => {
    expect(run({})).toMatch(/whole suite/);
    expect(run({ testPathPattern: "" }, ["--coverage"])).toMatch(/whole/);
    expect(run({}, ["--config", "jest.namespaced.config.js"])).toMatch(/whole/);
  });

  it("goes through for named files, related or changed files, and the small configs", () => {
    expect(run({ nonFlagArgs: ["scripts/__tests__"] })).toBe("");
    expect(run({ testPathPattern: "plant" })).toBe("");
    expect(run({ findRelatedTests: true })).toBe("");
    expect(run({ changedSince: "origin/main" })).toBe("");
    expect(run({}, ["--config", "jest.differential.config.js"])).toBe("");
    expect(run({}, ["--testRegex", "x"])).toBe("");
    expect(run({}, ["--testMatch=**/jest/fixtures/x.js"])).toBe("");
  });

  it("is refused when the path it names is most of the suite", () => {
    for (const broad of ["force-app", ".", "lwc", "__tests__"]) {
      const why = run({ nonFlagArgs: [broad], testPathPattern: broad });
      expect([broad, why]).toEqual([broad, expect.stringMatching(/of \d+/)]);
    }
    expect(run({ testPathPattern: "force-app/main/default/lwc/engine" })).toBe(
      ""
    );
  });

  it("lets `npm run ready` list any number of files by path", () => {
    expect(run({ runTestsByPath: true, nonFlagArgs: ["force-app"] })).toBe("");
  });

  it("is never refused on GitHub", () => {
    expect(run({ maxWorkers: 8 }, [], { CI: "true" })).toBe("");
  });
});
