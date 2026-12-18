/**
 * Makes cases/work.json (rulebook/README.md, "The run's work"): for each week case, how many rule
 * checks today's engine counts over the whole Generate (generateWeek's ruleChecks, every build
 * and the floor's seeding). Run by `npm run rulebook:work` after the week cases change; never by
 * CI, which only checks it (js/weeks.js runWeekCases).
 */
import { generateWeek } from "c/engine";
import { engineInput, inSeason } from "../js/adapter";

const fs = require("fs");
const path = require("path");

const WEEK = path.join(__dirname, "..", "cases", "week");
const OUT = path.join(__dirname, "..", "cases", "work.json");

it("makes the rulebook's run work counts", () => {
  const lines = [];
  for (const file of fs
    .readdirSync(WEEK)
    .filter((f) => f.endsWith(".json"))
    .sort()) {
    const { cases } = JSON.parse(
      fs.readFileSync(path.join(WEEK, file), "utf8")
    );
    for (const c of cases) {
      const result = inSeason(c.camp, () => generateWeek(engineInput(c.camp)));
      lines.push(JSON.stringify([c.id, result.ruleChecks]));
    }
  }
  fs.writeFileSync(OUT, `{"work":[\n${lines.join(",\n")}\n]}\n`);
});
