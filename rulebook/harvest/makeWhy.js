/**
 * Makes the rulebook's step 9 cases (rulebook/README.md, "A step 9 case") from its week cases:
 * each week case's camp is built once more with a step watcher (js/steps.js watchedBuild), and
 * what step 9 was given and said is written to cases/why/<the week file>.json. Run by
 * `npm run rulebook:why` after the week cases change; never by CI, which only checks them
 * (__tests__/why-*.test.js).
 */
import { canonical } from "../js/canonical";
import { watchedBuild } from "../js/steps";

const fs = require("fs");
const path = require("path");

const WEEK = path.join(__dirname, "..", "cases", "week");
const OUT = path.join(__dirname, "..", "cases", "why");

it("makes the rulebook's step 9 cases", () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  for (const file of fs
    .readdirSync(WEEK)
    .filter((f) => f.endsWith(".json"))
    .sort()) {
    const { cases } = JSON.parse(
      fs.readFileSync(path.join(WEEK, file), "utf8")
    );
    const lines = cases.map((c) =>
      canonical({ id: c.id, why: watchedBuild(c.camp).why })
    );
    fs.writeFileSync(
      path.join(OUT, file),
      `{"week":"week/${file}","cases":[\n${lines.join(",\n")}\n]}\n`
    );
  }
});
