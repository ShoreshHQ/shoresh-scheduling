// Every week case file is in exactly one shard, so none is skipped (rulebook/js/weeks.js).
import { SHARDS, filesFor } from "../js/weeks";

const fs = require("fs");
const path = require("path");

it("deals every week case file to exactly one of the weeks-*.test.js files", () => {
  const all = fs
    .readdirSync(path.join(__dirname, "..", "cases", "week"))
    .filter((f) => f.endsWith(".json"))
    .sort();
  const dealt = Array.from({ length: SHARDS }, (_, n) => filesFor(n))
    .flat()
    .sort();
  expect(dealt).toEqual(all);
  expect(
    fs.readdirSync(__dirname).filter((f) => /^weeks-\d+\.test\.js$/.test(f))
  ).toHaveLength(SHARDS);
});

it.each(["steps", "why"])(
  "has one %s case file for every week case file, with a case for every week case",
  (kind) => {
    const dir = (d) => path.join(__dirname, "..", "cases", d);
    const files = (d) =>
      fs
        .readdirSync(dir(d))
        .filter((f) => f.endsWith(".json"))
        .sort();
    expect(files(kind)).toEqual(files("week"));
    for (const f of files("week")) {
      const ids = (d) =>
        JSON.parse(fs.readFileSync(path.join(dir(d), f), "utf8")).cases.map(
          (c) => c.id
        );
      expect(ids(kind)).toEqual(ids("week"));
    }
  }
);

// Every week case has its run work in cases/work.json, and no entry outlives its case
// (rulebook/README.md, "The run's work").
it("has run work for every week case and for no other", () => {
  const dir = path.join(__dirname, "..", "cases");
  const weekIds = fs
    .readdirSync(path.join(dir, "week"))
    .filter((f) => f.endsWith(".json"))
    .sort()
    .flatMap((f) =>
      JSON.parse(fs.readFileSync(path.join(dir, "week", f), "utf8")).cases.map(
        (c) => c.id
      )
    );
  const workIds = JSON.parse(
    fs.readFileSync(path.join(dir, "work.json"), "utf8")
  ).work.map(([id]) => id);
  expect(workIds).toEqual(weekIds);
});
