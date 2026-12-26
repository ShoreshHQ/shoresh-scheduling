/**
 * The made-up camps a visitor of the preview chooses from have a regular day that ends at 4:00 PM (Greg,
 * 2026-12-25), so a new one, or a changed time, can't drift from it.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appCamps } from "../app/camps.ts";

const START_OF_DAY = "09:00";
const END_OF_DAY = "16:00";

describe("the camps on the preview's first page", () => {
  const madeUp = appCamps().filter(({ key }) => key !== "blank");

  it("include the Small and Medium camps", () => {
    const keys = madeUp.map(({ key }) => key);
    assert.ok(keys.includes("small") && keys.includes("medium"));
  });

  // Every one but Start From Blank: a camp offered with no times fails here too.
  for (const { name, file } of madeUp) {
    it(`${name}: its regular day ends at 4:00 PM`, () => {
      const times = file.camp.seasons[0]?.setup.timeBlocks ?? [];
      assert.equal(
        times
          .map(({ endTime }) => endTime)
          .sort()
          .at(-1),
        END_OF_DAY
      );
    });

    it(`${name}: so does every special day's own schedule, 9:00 to 4:00`, () => {
      const setup = file.camp.seasons[0]?.setup;
      assert.ok(setup && setup.specialDays.length > 0);
      for (const { name: day, plan } of setup.specialDays) {
        const times = plan?.blocks ?? [];
        assert.ok(times.length > 0, day);
        assert.equal(
          times.map(({ startTime }) => startTime).sort()[0],
          START_OF_DAY,
          day
        );
        assert.equal(
          times
            .map(({ endTime }) => endTime)
            .sort()
            .at(-1),
          END_OF_DAY,
          day
        );
      }
    });
  }
});
