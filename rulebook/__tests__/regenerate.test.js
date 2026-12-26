/**
 * rulebook/regenerate.js: which areas a rule may change, and that every case file has one.
 */
const fs = require("fs");
const path = require("path");
const {
  RULE_AREAS,
  areaOfFile,
  differences,
  ruleFamily
} = require("../regenerate");

const CASES = path.join(__dirname, "..", "cases");

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? files(full) : [full];
  });
}

describe("rulebook:regenerate", () => {
  it("gives every case file but the two lifted by hand an area", () => {
    const lifted = ["atCamp.json", "cells.json"];
    const none = files(CASES)
      .map((f) => path.relative(path.join(__dirname, "../.."), f))
      .filter((f) => areaOfFile(f) === "other")
      .filter((f) => !lifted.includes(path.basename(f)));
    expect(none).toEqual([]);
  });

  it("knows a rule written in a protocol file, and refuses one that is not", () => {
    expect(ruleFamily("GEN-8.33")).toBe("GEN");
    expect(ruleFamily("ELECT-4.13")).toBe("ELECT");
    expect(() => ruleFamily("GEN-99.99")).toThrow(/Write the rule down first/);
    expect(() => ruleFamily("NOPE-1.1")).toThrow(/RULE_AREAS/);
    expect(() => ruleFamily("tie-break")).toThrow(/not a rule's name/);
  });

  it("lists areas that exist for every family", () => {
    for (const areas of Object.values(RULE_AREAS)) {
      expect(areas.length).toBeGreaterThan(0);
      expect(areas).not.toContain("node");
    }
  });

  it("shows the first places two cases differ", () => {
    const found = differences(
      { a: 1, b: { c: [1, 2], d: "x" } },
      { a: 1, b: { c: [1, 3], d: "y" } }
    );
    expect(found.map((d) => d.at)).toEqual([".b.c[1]", ".b.d"]);
    expect(found[0]).toMatchObject({ was: "2", now: "3" });
  });
});
