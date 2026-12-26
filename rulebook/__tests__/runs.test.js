// The rulebook's run cases (rulebook/js/runs.js): each camp at each amount of work it holds.
import { canonical } from "../js/canonical";
import { builtRunCases, runOf } from "../js/runs";

it.each(
  builtRunCases().flatMap((c) =>
    c.runs.map((run) => [`${c.id}, work ${run.work}`, c.camp, run])
  )
)("%s", (_, camp, run) => {
  expect(canonical(runOf(camp, run.work))).toBe(canonical(run));
});
