// A cell no build fills isn't one to fill, whichever mark keeps it; one a person cleared says so in
// the Why list (LOCK-4.2, LOCK-4.6, G4 §31).
import { buildTerms } from "c/terms";
import getInputs from "@salesforce/apex/GeneratedScheduleController.getInputs";
import { loadWeek, locksOf } from "c/generatedWeek";
import { checkDays, counterWeek } from "../counter";
import { PROGRAM, SCHEDULE, SMALL, WEEK, camp } from "./data/camp";

it.each([
  ["1", []],
  ["2", ["Bunk 1 · Monday · Period 2: Cleared by hand"]],
  ["3", []]
])(
  "an empty cell marked %s is never counted as to fill; the Why list says %j",
  async (mark, lines) => {
    getInputs.mockResolvedValue(camp({ ...SMALL, scheduleId: SCHEDULE }));
    const loaded = await loadWeek(PROGRAM, WEEK);
    const { days } = loaded.input;
    const checkedWith = (row) =>
      checkDays(
        loaded,
        { terms: buildTerms([]) },
        days,
        locksOf([{ ...days[0], locks: [row, ",,,"] }])
      ).checked;
    const [bare, marked] = [checkedWith(",,,"), checkedWith(`,,${mark},`)];
    const toFill = ({ openCells }) => openCells.filter((c) => !c.kept).length;
    expect(toFill(bare)).toBeGreaterThan(1);
    expect(toFill(marked)).toBe(toFill(bare) - 1);
    expect(marked.cells.total).toBe(bare.cells.total - 1);
    expect(marked.openCells.filter((c) => c.kept).map((c) => c.text)).toEqual(
      lines
    );
  }
);

it("the counter an AI reads says the same: the cleared cell with why, the locked one left out", async () => {
  const inputs = camp({ ...SMALL, scheduleId: SCHEDULE });
  inputs.days[0].locks = [",,2,1", ",,,"];
  getInputs.mockResolvedValue(inputs);
  const loaded = await loadWeek(PROGRAM, WEEK);
  const { checked } = counterWeek(loaded, { terms: buildTerms([]) });
  const [monday] = loaded.input.days;
  expect(
    checked.openCells
      .filter(
        (c) =>
          c.dateValue === monday.dateValue && c.groupId === monday.groups[0].id
      )
      .map((c) => [c.text, c.kept])
  ).toEqual([
    ["Bunk 1 · Monday · Period 1", false],
    ["Bunk 1 · Monday · Period 2: Cleared by hand", true]
  ]);
});
