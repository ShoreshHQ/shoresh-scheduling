// A cell kept empty isn't listed as Open to fill, whichever mark keeps it (LOCK-4.6, G4 §31).
import { buildTerms } from "c/terms";
import getInputs from "@salesforce/apex/GeneratedScheduleController.getInputs";
import { loadWeek, locksOf } from "c/generatedWeek";
import { checkDays } from "../counter";
import { PROGRAM, SCHEDULE, SMALL, WEEK, camp } from "./data/camp";

it.each(["1", "2", "3"])(
  "an empty cell marked %s isn't Open; the one beside it is",
  async (mark) => {
    getInputs.mockResolvedValue(camp({ ...SMALL, scheduleId: SCHEDULE }));
    const loaded = await loadWeek(PROGRAM, WEEK);
    const { days } = loaded.input;
    const openOn = (row) =>
      checkDays(
        loaded,
        { terms: buildTerms([]) },
        days,
        locksOf([{ ...days[0], locks: [row, ",,,"] }])
      ).checked.openCells.length;
    expect(openOn(",,,")).toBeGreaterThan(1);
    expect(openOn(`,,${mark},`)).toBe(openOn(",,,") - 1);
  }
);
