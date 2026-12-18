/**
 * Makes cases/progress.json (rulebook/README.md, "A progress case"): for each week case, the
 * points its Generate tells the screen (js/progress.js), every point for the cases in FULL. Run by
 * `npm run rulebook:progress` after the week cases change; never by CI, which only checks it
 * (__tests__/progress-*.test.js).
 */
import { canonical } from "../js/canonical";
import { FULL, progressOf } from "../js/progress";

const fs = require("fs");
const path = require("path");

const WEEK = path.join(__dirname, "..", "cases", "week");
const OUT = path.join(__dirname, "..", "cases", "progress.json");

it("makes the rulebook's progress cases", () => {
  const lines = [];
  for (const file of fs
    .readdirSync(WEEK)
    .filter((f) => f.endsWith(".json"))
    .sort()) {
    const { cases } = JSON.parse(
      fs.readFileSync(path.join(WEEK, file), "utf8")
    );
    for (const c of cases) {
      lines.push(
        canonical({ id: c.id, ...progressOf(c.camp, FULL.includes(c.id)) })
      );
    }
  }
  fs.writeFileSync(OUT, `{"cases":[\n${lines.join(",\n")}\n]}\n`);
});
