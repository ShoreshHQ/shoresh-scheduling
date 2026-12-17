/**
 * The shared rulebook's cell and at-camp cases, run against today's JavaScript engine
 * (rulebook/README.md). The week cases run in weeks-*.test.js.
 */
import { isCarryOn, isSetTime, owner, startsActivity } from "c/engine";
import { atCamp } from "c/setupRules";

const fs = require("fs");
const path = require("path");

const CASES = path.join(__dirname, "..", "cases");
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

describe("cell cases", () => {
  const { cells } = read(path.join(CASES, "cells.json"));
  it.each(cells.map((c) => [c.name, c]))("%s", (name, c) => {
    expect({
      owner: owner(c.slot),
      carriesOn: isCarryOn(c.slot),
      setTime: isSetTime(c.slot),
      startsActivity: startsActivity(c.slot)
    }).toEqual({
      owner: c.owner,
      carriesOn: c.carriesOn,
      setTime: c.setTime,
      startsActivity: c.startsActivity
    });
  });
});

describe("at-camp cases", () => {
  const { atCamp: cases } = read(path.join(CASES, "atCamp.json"));
  it.each(cases.map((c) => [c.availability, c.partOfDay, c.atCamp]))(
    "availability %s, part of day %s: at camp %s",
    (availability, partOfDay, there) => {
      expect(atCamp(availability, partOfDay)).toBe(there);
    }
  );
});

// The cell and at-camp cases are lifted from shared examples Apex also reads; they stay the same.
describe("the lifted cases still match the shared examples", () => {
  const shared = (name) =>
    read(
      path.join(__dirname, "../../force-app/main/default/staticresources", name)
    );

  it("cells: the same, with neutral ids for the made-up record ids", () => {
    const ids = new Map();
    const neutral = (s) =>
      s.replace(/\ba0[0-9A-Za-z]{13,16}\b/g, (id) => {
        if (!ids.has(id)) {
          ids.set(id, `item${ids.size + 1}`);
        }
        return ids.get(id);
      });
    const lifted = shared("CellExamples.json").cells.map((c) =>
      Object.fromEntries(
        Object.entries(c).map(([k, v]) => [
          k,
          typeof v === "string" && k !== "name" ? neutral(v) : v
        ])
      )
    );
    expect(read(path.join(CASES, "cells.json")).cells).toEqual(lifted);
  });

  it("at camp: the same", () => {
    expect(read(path.join(CASES, "atCamp.json")).atCamp).toEqual(
      shared("RuleExamples.json").atCamp
    );
  });
});
