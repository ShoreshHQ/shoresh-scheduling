/**
 * A plain `npx sfdx-lwc-jest`, with no --maxWorkers, starts at most two workers under every
 * Jest config in the repo, so one run can't take the shared Mac's memory.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "../..");
const CONFIGS = fs
  .readdirSync(ROOT)
  .filter((name) => /^jest(\..+)?\.config\.js$/.test(name));

describe("Jest's own worker limit", () => {
  it("finds the repo's configs", () => {
    expect(CONFIGS).toContain("jest.config.js");
  });

  it.each(CONFIGS)("%s starts at most two workers off CI", (name) => {
    const ci = process.env.CI;
    delete process.env.CI;
    let maxWorkers;
    try {
      jest.isolateModules(() => {
        ({ maxWorkers } = require(path.join(ROOT, name)));
      });
    } finally {
      if (ci !== undefined) process.env.CI = ci;
    }
    expect(typeof maxWorkers).toBe("number");
    expect(maxWorkers).toBeGreaterThanOrEqual(1);
    expect(maxWorkers).toBeLessThanOrEqual(2);
  });
});
