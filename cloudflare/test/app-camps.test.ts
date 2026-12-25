/**
 * When the app's camps' set times meet (app/camps/) against the trial's own weeks, which have them
 * placed: Setup would otherwise say one thing and the schedule another.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appCamp } from "../app/camps.ts";
import { withNoTimes } from "../app/door/set-times.ts";
import { trialCamps } from "../build/trial-camps.ts";
import { dayOfWeek } from "../../screens/records/generate.ts";

describe("the app's camps' set times", () => {
  for (const { key } of trialCamps()) {
    it(`are where the ${key} camp's week has them, for whom it has them`, () => {
      const camp = appCamp(key);
      const meets = {
        F: camp.fixedTimes.map((one) => ({ ...one, days: camp.program.days })),
        R: camp.recurringTimes,
        E: camp.electiveTimes
      };
      const isFor = (id: string, group: string): boolean => {
        const who = camp.coverages.filter(
          (one) => one.recurringActivity === id || one.electiveSet === id
        );
        const division = camp.groups.find((one) => one.id === group)?.division;
        return (
          who.length === 0 ||
          who.some((one) => one.group === group || one.division === division)
        );
      };
      const blocks = camp.timeBlocks.map(({ id }) => id);
      for (const one of [...camp.fixedTimes, ...camp.recurringTimes]) {
        const from = blocks.indexOf(one.timeBlock ?? "");
        assert.equal(
          blocks[from + (one.length ?? 1) - 1],
          one.lastTimeBlock,
          `${one.id}'s last time block`
        );
      }
      let placed = 0;
      for (const day of camp.schedule.days) {
        for (const [g, row] of day.rows.entries()) {
          for (const [b, cell] of row.split(",").entries()) {
            const item = day.items[Number(cell) - 1];
            if (!item || !(item.kind in meets)) {
              continue;
            }
            placed += 1;
            const at = meets[item.kind as keyof typeof meets].find(
              ({ id }) => id === item.id
            );
            const where = `${item.name}, ${day.date}, ${String(day.groups[g]?.name)}`;
            assert.ok(at, where);
            assert.equal(at.timeBlock, day.blocks[b]?.id, where);
            assert.ok(at.days.includes(dayOfWeek(day.date)), where);
            assert.ok(isFor(at.id, day.groups[g]?.id ?? ""), where);
          }
        }
      }
      assert.ok(placed > 0);
    });
  }

  it("stop the build when one isn't said", () => {
    const camp = appCamp("medium");
    assert.deepEqual(withNoTimes(camp), []);
    assert.deepEqual(
      withNoTimes({ ...camp, recurringTimes: [] }),
      camp.recurringActivities.map(({ name }) => name)
    );
  });
});
