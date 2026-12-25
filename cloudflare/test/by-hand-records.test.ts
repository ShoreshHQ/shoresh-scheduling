/**
 * Changes made by hand, kept: what every place must do (screens/records/test/by-hand-cases.ts), on
 * the camp's own store in the real Worker, and on the stand-in the open week's tests use.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type {
  HandEdit,
  OpenedWeek,
  Run
} from "../../screens/records/records.ts";
import { byHandCases } from "../../screens/records/test/by-hand-cases.ts";
import { handCamp, TUESDAY } from "./by-hand.ts";
import { campUnderTest, startPlace, weekOf, type Place } from "./place.ts";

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

  it("a move between two days, cut off after the first: neither day is changed", async () => {
    const camp = handCamp();
    const local = place.camp();
    await local.put(camp);
    const read = async (): Promise<OpenedWeek> => {
      const reply = await local.records.read(weekOf(camp));
      assert.ok("answer" in reply, JSON.stringify(reply));
      return reply.answer;
    };
    const before = await read();
    const run = (d: number, was: string, now: string): Run => ({
      date: before.schedule.days[d]?.date ?? "",
      group: "g00",
      timeBlocks: ["b1"],
      before: [was],
      after: [now],
      locked: [false],
      leaves: null
    });
    const edit = (...runs: Run[]): HandEdit => ({
      ...weekOf(camp),
      what: "handEdit",
      seen: before.seen,
      runs,
      items: [{ kind: "A", id: "art", name: "Art" }]
    });
    const placed = await local.records.save(edit(run(0, "", "A:art")));
    assert.ok("answer" in placed, JSON.stringify(placed));
    const unlocked = await local.records.save({
      ...weekOf(camp),
      what: "locks",
      seen: placed.answer.seen,
      lock: false,
      date: null,
      group: "g00",
      timeBlock: null
    });
    assert.ok("answer" in unlocked, JSON.stringify(unlocked));
    const there = await read();
    // Monday is written; then the database fails at Tuesday.
    await local.run({
      query: `CREATE TRIGGER "breaks" BEFORE UPDATE ON "scheduleDay"
              WHEN NEW."date" = '${TUESDAY}' BEGIN SELECT RAISE(ABORT, 'cut off'); END`,
      values: []
    });
    const move = edit(run(0, "A:art", ""), run(1, "", "A:art"));
    assert.deepEqual(await local.records.save(move), {
      failure: { kind: "unexplained" }
    });
    assert.deepEqual(await read(), there);
    await local.run({ query: `DROP TRIGGER "breaks"`, values: [] });
    assert.ok("answer" in (await local.records.save(move)));
  });
});
