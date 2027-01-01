/**
 * When the app's camps' set times meet (app/camps/) against the preview's own weeks, which have them
 * placed: Setup would otherwise say one thing and the schedule another.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { campWithTimes, withNoTimes } from "../app/camps.ts";
import { trialCamps } from "../build/trial-camps.ts";
import { campInThisTab, fileOf, hereIn, tab } from "./app-doors.ts";

describe("the app's camps' set times", () => {
  for (const { key } of trialCamps()) {
    it(`give the ${key} camp the very week its file has, laid down from its setup`, async () => {
      const camp = campWithTimes(key);
      const { schedule } = await hereIn(
        campInThisTab(fileOf(camp), tab())
      ).opened();
      const away = new Set(camp.weekExceptions.map(({ group }) => group));
      /** What each group has, cell by cell, and which cells are locked. */
      const said = (days: typeof schedule.days, date: string): object => {
        const day = days.find((one) => one.date === date);
        return Object.fromEntries(
          (day?.groups ?? []).flatMap(({ id, name }, g) => {
            const locks = (day?.locks[g] ?? "").split(",");
            return away.has(id)
              ? []
              : [
                  [
                    name,
                    (day?.rows[g] ?? "")
                      .split(",")
                      .map(
                        (cell, b) =>
                          `${day?.items[Number(cell) - 1]?.name ?? cell}${locks[b] === "1" ? " locked" : ""}`
                      )
                  ]
                ];
          })
        );
      };
      const dates = camp.schedule.days.map(({ date }) => date);
      assert.deepEqual(
        schedule.days.map(({ date }) => date),
        dates
      );
      for (const date of dates) {
        assert.deepEqual(
          said(schedule.days, date),
          said(camp.schedule.days, date),
          date
        );
      }
    });
  }

  it("stop the build when one isn't said", () => {
    const camp = campWithTimes("medium");
    assert.deepEqual(withNoTimes(camp), []);
    assert.deepEqual(
      withNoTimes({ ...camp, recurringTimes: [] }),
      camp.recurringActivities.map(({ name }) => name)
    );
  });
});
