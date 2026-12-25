/**
 * Changes made by hand, kept: what every place must do (screens/records/test/by-hand-cases.ts), on
 * the camp's own store in the real Worker, and on the stand-in the open week's tests use.
 */
import { after, before, describe, it } from "node:test";
import { byHandCases } from "../../screens/records/test/by-hand-cases.ts";
import { campUnderTest, startPlace, type Place } from "./place.ts";

describe("changes made by hand, in the camp's own store", () => {
  let place: Place;
  before(async () => {
    place = await startPlace();
  });
  after(() => place.stop());
  for (const [name, run] of Object.entries(byHandCases)) {
    it(name, async () => {
      await run(await campUnderTest(place));
    });
  }
});
