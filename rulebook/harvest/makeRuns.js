/**
 * Answers cases/runs.json again (rulebook/README.md, "A run case"): each case's camp built at each
 * amount of work its runs name. To add a case, add its line with { id, from, protocol, camp,
 * runs: [{ "work": n }, ...] } and run `npm run rulebook:runs`; never run by CI, which only checks
 * the file (__tests__/runs.test.js).
 */
import { canonical } from "../js/canonical";
import { RUNS, runCases, runOf } from "../js/runs";

const fs = require("fs");

it("makes the rulebook's run cases", () => {
  const lines = runCases().map((c) =>
    canonical(
      c.refused
        ? c
        : { ...c, runs: c.runs.map(({ work }) => runOf(c.camp, work)) }
    )
  );
  fs.writeFileSync(RUNS, `{"cases":[\n${lines.join(",\n")}\n]}\n`);
});
