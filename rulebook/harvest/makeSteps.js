/**
 * Makes the rulebook's step cases (rulebook/README.md, "A step case") from its week cases: each
 * week case's camp is built once more with a step watcher (js/steps.js), and every state it
 * passed through is written to cases/steps/<the week file>.json. Run by `npm run rulebook:steps`
 * after the week cases change; never by CI, which only checks them (__tests__/steps-*.test.js).
 *
 * Only the steps ported to Rust are kept (RULEBOOK_STEPS, comma-separated; PORTED_STEPS by default):
 * the PR that ports a step adds it and makes them again, full state per step.
 */
const ONLY = (process.env.RULEBOOK_STEPS || PORTED_STEPS.join(","))
  .split(",")
  .map((s) => s.trim());
if (ONLY.some((s) => !STEPS.includes(s))) {
  throw new Error(`RULEBOOK_STEPS names a step that isn't one of ${STEPS}`);
}
import { canonical } from "../js/canonical";
import { PORTED_STEPS, STEPS, stepsOf } from "../js/steps";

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
      canonical({ id: c.id, steps: stepsOf(c.camp, ONLY) })
    );
    fs.writeFileSync(
      path.join(OUT, file),
      `{"week":"week/${file}","cases":[\n${lines.join(",\n")}\n]}\n`
    );
  }
});
