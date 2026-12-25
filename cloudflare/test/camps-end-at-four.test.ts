/**
 * The made-up camps a visitor of the preview chooses from have a regular day that ends at 4:00 PM (Greg,
 * 2026-12-25), so a new one, or a changed time, can't drift from it.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appCamps } from "../app/camps.ts";

const END_OF_DAY = "16:00";

describe("the camps on the preview's first page", () => {
  const withTimes = appCamps().flatMap(({ key, name, file }) => {
    const setup = file.camp.seasons[0]?.setup;
    return setup === undefined || setup.timeBlocks.length === 0
      ? []
      : [{ key, name, setup }];
  });

  it("include the Small and Medium camps, which come with times", () => {
    assert.deepEqual(
      withTimes.map(({ key }) => key),
      ["small", "medium"]
    );
  });

  for (const { name, setup } of withTimes) {
    it(`${name}: its regular day ends at 4:00 PM`, () => {
      assert.equal(
        setup.timeBlocks
          .map(({ endTime }) => endTime)
          .sort()
          .at(-1),
        END_OF_DAY
      );
    });
  }
});
