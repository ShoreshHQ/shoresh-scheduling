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
