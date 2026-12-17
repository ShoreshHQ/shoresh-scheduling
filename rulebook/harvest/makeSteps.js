/**
 * Makes the rulebook's step cases (rulebook/README.md, "A step case") from its week cases: each
 * week case's camp is built once more with a step watcher (js/steps.js), and every state it
 * passed through is written to cases/steps/<the week file>.json. Run by `npm run rulebook:steps`
 * after the week cases change; never by CI, which only checks them (__tests__/steps-*.test.js).
 */
import { canonical } from "../js/canonical";
import { stepsOf } from "../js/steps";

const fs = require("fs");
const path = require("path");

const WEEK = path.join(__dirname, "..", "cases", "week");
const OUT = path.join(__dirname, "..", "cases", "steps");

it("makes the rulebook's step cases", () => {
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
      canonical({ id: c.id, steps: stepsOf(c.camp) })
    );
    fs.writeFileSync(
      path.join(OUT, file),
      `{"week":"week/${file}","cases":[\n${lines.join(",\n")}\n]}\n`
    );
  }
});
