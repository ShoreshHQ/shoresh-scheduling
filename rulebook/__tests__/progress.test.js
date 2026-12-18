// The rulebook's progress cases (rulebook/README.md, "A progress case"): every week case's camp,
// built with a watcher, must tell the screen exactly the points its progress case holds.
import { canonical } from "../js/canonical";
import { FULL, progressOf } from "../js/progress";

const fs = require("fs");
const path = require("path");

const CASES = path.join(__dirname, "..", "cases");
const camps = new Map(
  fs
    .readdirSync(path.join(CASES, "week"))
    .filter((f) => f.endsWith(".json"))
    .flatMap(
      (f) =>
        JSON.parse(fs.readFileSync(path.join(CASES, "week", f), "utf8")).cases
    )
    .map((c) => [c.id, c.camp])
);
const { cases } = JSON.parse(
  fs.readFileSync(path.join(CASES, "progress.json"), "utf8")
);

it("holds one progress case per week case, and every case in FULL point by point", () => {
  expect(cases.map((c) => c.id).sort()).toEqual([...camps.keys()].sort());
  expect(cases.filter((c) => c.points).map((c) => c.id)).toEqual(
    cases.map((c) => c.id).filter((id) => FULL.includes(id))
  );
});

it.each(cases.map((c) => [c.id, c]))("%s", (id, c) => {
  const want = { ...c };
  delete want.id;
  expect(canonical(progressOf(camps.get(id), Boolean(c.points)))).toBe(
    canonical(want)
  );
});
