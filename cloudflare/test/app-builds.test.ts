/**
 * What a build may save by setup as it is when it is saved, on the app's page (app/door/built-by-setup.ts):
 * what GeneratedChecks, GeneratedCellRules, GeneratedClosures and GeneratedStartOver refuse.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { ask } from "./app-doors.ts";
import {
  ARCHERY,
  LUNCH,
  ONE,
  openWeeks,
  SWIM,
  type Weeks
} from "./app-weeks.ts";

let weeks: Weeks;
const refused = (message: string) => (error: unknown) => {
  assert.equal((error as { body: { message: string } }).body.message, message);
  return true;
};
const UNREADABLE =
  "That change could not be read. Reload the page and try again.";
const MONDAY = [0, "g00", 1] as const;
const swim = { at: MONDAY, holds: "a0" };
const monday = (): Promise<string[]> => weeks.row("Generated", ONE, 0, "g00");

beforeEach(async () => {
  weeks = await openWeeks();
  await weeks.start("Generated", ONE);
});

describe("a build sent from before setup changed", () => {
  const offOnMonday = {
    do: "add",
    kind: "offTimes",
    row: { id: "ot9", activity: "a0", day: "Monday", timeBlock: "b1" }
  };
  const cases: readonly [string, () => Promise<void>, string][] = [
    [
      "an activity marked off",
      () => weeks.off(ONE, { activity: "a0" }),
      "Swim is closed in Week 1."
    ],
    [
      "an activity whose place closed",
      async () => {
        const { activities } = await weeks.camp.setup(ONE);
        const place = activities.find(({ id }) => id === "a0")?.location;
        await weeks.off(ONE, { location: place });
      },
      "Lake Dock is closed in Week 1."
    ],
    [
      "an activity that doesn't run then now",
      () => weeks.setup(offOnMonday),
      "Swim doesn't run in Period 2 on Day 1."
    ],
    [
      "a deleted activity",
      () => weeks.setup({ do: "delete", kind: "activities", id: "a0" }),
      "That activity was not found. It may have been deleted."
    ],
    [
      "a group away now",
      () => weeks.off(ONE, { group: "g00" }),
      "Acorns isn't at camp in Week 1."
    ],
    [
      "a group here in the afternoon alone now",
      () => weeks.change("groups", "g00", { availability: "AfternoonOnly" }),
      "Acorns isn't at camp in Period 2."
    ]
  ];
  for (const [what, change, why] of cases) {
    it(`isn't saved with ${what} newly placed, nor any of it`, async () => {
      const revision = await weeks.seen("Generated", ONE);
      const before = await weeks.camp.weeks();
      await change();
      for (const action of ["Rebuild", "TryAnother", "FillOpen"]) {
        await assert.rejects(
          weeks.build(ONE, { ...swim, revision, action }),
          refused(why)
        );
      }
      assert.deepEqual(await weeks.camp.weeks(), before);
      assert.deepEqual(await weeks.versions("Generated", ONE), []);
      // Without it, the same build is saved: setup moving on doesn't stop it.
      const built = await weeks.build(ONE, {
        revision,
        at: [0, "g01", 1],
        holds: "a1"
      });
      assert.equal(built.conflict, false);
      assert.equal((await weeks.row("Generated", ONE, 0, "g01"))[1], ARCHERY);
    });
  }

  it("is held to setup as it is in its own turn, not when it was sent", async () => {
    const revision = await weeks.seen("Generated", ONE);
    const { save } = weeks.camp.records;
    const { records } = weeks.camp as { records: { save: typeof save } };
    // Setup's change is ahead of it in line, though it was sent when there was none.
    records.save = async (...sent) => {
      records.save = save;
      const marked = weeks.off(ONE, { activity: "a0" });
      const saved = save(...sent);
      await marked;
      return saved;
    };
    const built = await weeks.build(ONE, { ...swim, revision });
    assert.equal(built.conflict, true);
    assert.equal((await monday())[1], "");
    await assert.rejects(
      weeks.build(ONE, { ...swim, revision }),
      refused("Swim is closed in Week 1.")
    );
  });

  it("keeps a leftover, locked or not, and may clear one", async () => {
    await weeks.put("Generated", ONE, MONDAY, [SWIM]);
    await weeks.off(ONE, { activity: "a0" });
    assert.equal((await weeks.build(ONE)).conflict, false);
    assert.equal((await monday())[1], `${SWIM}*`);
    await weeks.lock(ONE, { action: "Unlock", groupId: "g00" });
    assert.equal((await weeks.build(ONE)).conflict, false);
    assert.equal((await monday())[1], SWIM);
    const cleared = await weeks.build(ONE, { at: MONDAY, holds: null });
    assert.equal(cleared.conflict, false);
    assert.equal((await monday())[1], "");
  });

  it("keeps a locked leftover and checks anything put over it by the lock rule, not by what setup now closes", async () => {
    await weeks.put("Generated", ONE, MONDAY, [SWIM]);
    await weeks.off(ONE, { activity: "a0" });
    await assert.rejects(
      weeks.build(ONE, { at: MONDAY, holds: "a1" }),
      refused(
        "That didn't work, and nothing was changed. Reload the page and try again."
      )
    );
    assert.equal((await monday())[1], `${SWIM}*`);
  });

  it("checks the later blocks of a long activity too, not only the first", async () => {
    await weeks.change("groups", "g00", { availability: "MorningOnly" });
    const revision = await weeks.seen("Generated", ONE);
    // With mornings only Acorns isn't at camp in Period 5; a two-block activity from Period 4 runs into it.
    await assert.rejects(
      weeks.build(ONE, { at: [0, "g00", 3], holds: "a4", span: 2, revision }),
      refused("Acorns isn't at camp in Period 5.")
    );
    assert.equal((await monday())[3], "");
  });

  it("is a conflict, not a refusal, when the week itself was saved since", async () => {
    const revision = await weeks.seen("Generated", ONE);
    await weeks.put("Generated", ONE, [1, "g00", 1], [ARCHERY]);
    await weeks.off(ONE, { activity: "a0" });
    const { conflict } = await weeks.build(ONE, { ...swim, revision });
    assert.equal(conflict, true);
  });
});

it("Fill the open cells changes only cells that were Open", async () => {
  assert.equal((await weeks.build(ONE, swim)).conflict, false);
  const before = await weeks.camp.weeks();
  for (const holds of ["a1", null]) {
    await assert.rejects(
      weeks.build(ONE, { action: "FillOpen", at: MONDAY, holds }),
      refused(UNREADABLE)
    );
  }
  assert.deepEqual(await weeks.camp.weeks(), before);
  const filled = await weeks.build(ONE, {
    action: "FillOpen",
    at: [0, "g00", 2],
    holds: "a1"
  });
  assert.equal(filled.conflict, false);
  assert.deepEqual((await monday()).slice(1, 3), [SWIM, ARCHERY]);
});

it("Start over can't take out or move a fixed activity", async () => {
  const before = await weeks.camp.weeks();
  const revision = await weeks.seen("Generated", ONE);
  assert.equal((await monday())[4], LUNCH);
  const days = (await weeks.days("Generated", ONE)) ?? [];
  const [, , , , lunch] = (days[0]?.rows[0] ?? "").split(",");
  for (const row of [",,,,,", `,,,${lunch ?? ""},,`]) {
    await assert.rejects(
      ask("GeneratedScheduleController.saveWeek", {
        request: {
          programId: "p2",
          weekId: ONE,
          scheduleId: weeks.draft("Generated", ONE),
          revision,
          action: "StartOver",
          option: 1,
          days: days.map(({ dateValue, items, rows }, d) => ({
            dateValue,
            items: items.map(({ kind, id, name }) => ({ kind, id, name })),
            rows: d === 0 ? rows.with(0, row) : rows
          })),
          engineNotes: null
        }
      }),
      refused(UNREADABLE)
    );
  }
  assert.deepEqual(await weeks.camp.weeks(), before);
  assert.deepEqual(await weeks.versions("Generated", ONE), []);
});
