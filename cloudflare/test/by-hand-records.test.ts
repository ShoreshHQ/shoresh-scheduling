/**
 * Changes made by hand, kept: what every place must do (screens/records/test/by-hand-cases.ts), on
 * the camp's own store in the real Worker, and on the stand-in the open week's tests use.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type {
  BuiltWeekSave,
  HandEdit,
  OpenedWeek,
  Run
} from "../../screens/records/records.ts";
import { marksIn, slotsIn } from "../../screens/records/slots.ts";
import {
  byHandCases,
  shorterBuildCases
} from "../../screens/records/test/by-hand-cases.ts";
import { recordsOnTheWeb } from "../../screens/records/web.ts";
import { OWNER, SCHEDULER } from "../local/server.ts";
import { handCamp, TUESDAY } from "./by-hand.ts";
import { generated } from "./engine.ts";
import { campUnderTest, startPlace, weekOf, type Place } from "./place.ts";

describe("changes made by hand, in the camp's own store", () => {
  let place: Place;
  before(async () => {
    place = await startPlace();
  });
  after(() => place.stop());
  for (const [name, run] of Object.entries({
    ...byHandCases,
    ...shorterBuildCases
  })) {
    it(name, async () => {
      await run(await campUnderTest(place));
    });
  }

  it("who made a change by hand, or a lock, is kept with it", async () => {
    const camp = handCamp();
    const local = place.camp();
    await local.put(camp);
    await local.run({
      query: `INSERT INTO "person" VALUES (?, 'scheduler')`,
      values: [SCHEDULER]
    });
    const { url, access } = place.server();
    const other = recordsOnTheWeb(url, (address, init) => {
      const headers = new Headers(init.headers);
      headers.set("cf-access-jwt-assertion", access.signIn(SCHEDULER));
      return local.send(address, { ...init, headers });
    });
    const kept = async (): Promise<unknown> =>
      (
        await local.run({
          query: `SELECT "savedBy" FROM "schedule"`,
          values: []
        })
      )
        .flatMap(({ rows }) => rows)
        .map((row) => row["savedBy"]);
    const opened = await local.records.read(weekOf(camp));
    assert.ok("answer" in opened);
    const { seen, schedule } = opened.answer;
    const placed = await other.save({
      ...weekOf(camp),
      what: "handEdit",
      seen,
      runs: [
        {
          date: schedule.days[0]?.date ?? "",
          group: "g00",
          timeBlocks: ["b1"],
          before: [""],
          after: ["A:art"],
          locked: [""],
          leaves: null
        }
      ],
      items: [{ kind: "A", id: "art", name: "Art" }]
    });
    assert.ok("answer" in placed, JSON.stringify(placed));
    assert.deepEqual(await kept(), [SCHEDULER]);
    const locked = {
      ...weekOf(camp),
      what: "locks",
      seen: placed.answer.seen,
      lock: true,
      date: null,
      group: "g00",
      timeBlock: null
    } as const;
    assert.ok("answer" in (await local.records.save(locked)));
    assert.deepEqual(await kept(), [OWNER]);
  });

  it("a day with a cell changed by hand is kept as one an older Shoresh can't read, through a build too; any other as it always was", async () => {
    const camp = handCamp();
    const local = place.camp();
    await local.put(camp);
    const read = async (): Promise<OpenedWeek> => {
      const reply = await local.records.read(weekOf(camp));
      assert.ok("answer" in reply, JSON.stringify(reply));
      return reply.answer;
    };
    const after = async (
      change: HandEdit | BuiltWeekSave
    ): Promise<unknown[]> => {
      const reply = await local.records.save(change);
      assert.ok("answer" in reply, JSON.stringify(reply));
      const [kept] = await local.run({
        query: `SELECT "format", "locks" FROM "scheduleDay" ORDER BY "date" LIMIT 2`,
        values: []
      });
      return (kept?.rows ?? []).map(({ format, locks }) => [
        format,
        (JSON.parse(String(locks)) as string[])[0] ?? null
      ]);
    };
    const edit = async (
      now: string,
      leaves: Run["leaves"] = null
    ): Promise<HandEdit> => {
      const { seen, schedule } = await read();
      const [day] = schedule.days;
      assert.ok(day);
      return {
        ...weekOf(camp),
        what: "handEdit",
        seen,
        runs: [
          {
            date: day.date,
            group: "g00",
            timeBlocks: ["b1"],
            before: slotsIn(day, 0).slice(1, 2),
            after: [now],
            locked: marksIn(day, 0).slice(1, 2),
            leaves
          }
        ],
        items: [{ kind: "A", id: "art", name: "Art" }]
      };
    };
    const [, tuesday] = await after(await edit("A:art"));
    const [locked] = await after(await edit("A:art", ["1"]));
    assert.equal((locked as unknown[])[0], 1);
    await local.run({
      query: `UPDATE "scheduleDay" SET "format" = 2, "locks" = ? WHERE "date" = ?`,
      values: [
        JSON.stringify([",2,,,", ",,,,", ",,,,", ",,,,"]),
        (await read()).schedule.days[0]?.date ?? ""
      ]
    });
    const byHand = await after(await edit("", ["2"]));
    assert.equal((byHand[0] as unknown[])[0], 2);
    assert.match(String((byHand[0] as unknown[])[1]), /^,2,/);
    assert.deepEqual(byHand[1], tuesday, "the other day is as it was");
    assert.deepEqual(
      (await after(generated(await read(), 2)))[0],
      byHand[0],
      "a build leaves the marks and what they are written as"
    );
    const both = (await after(await edit("", ["3"])))[0] as unknown[];
    assert.equal(both[0], 2);
    assert.match(String(both[1]), /^,3,/);
    assert.equal(((await after(await edit("", [""])))[0] as unknown[])[0], 1);
  });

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
      locked: [""],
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
