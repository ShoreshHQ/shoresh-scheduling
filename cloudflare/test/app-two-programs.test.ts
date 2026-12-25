/**
 * A season with two programs on the app's page: each program's week opens, holds only its own bunks and
 * time blocks, and says what the other does where they share a place (PROG-4.1 to 4.3). What is expected
 * is what GeneratedOtherProgramsTest expects of Salesforce.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { TEEN_ROWS, TEENS } from "../app/camps/two-programs.ts";
import { ask, OPEN_SEASON } from "./app-doors.ts";
import {
  CANOE,
  DAYS,
  NOTES,
  ONE,
  openWeeks,
  PROGRAM,
  SWIM,
  TWO,
  type Screen,
  type WeekId,
  type Weeks
} from "./app-weeks.ts";

interface Use {
  readonly dateValue: string;
  readonly startTime: string;
  readonly endTime: string;
  readonly locationId: string | null;
  readonly activityId: string | null;
  readonly groups: number;
  readonly names: readonly string[];
}
type Rows = readonly Readonly<Record<string, unknown>>[];

const [MONDAY, TUESDAY] = DAYS[ONE];
const DOCK = "loc3";

let main: Weeks;
let teens: Weeks;

beforeEach(async () => {
  main = await openWeeks();
  await main.setup(...TEEN_ROWS);
  teens = main.of(TEENS);
});

const inputs = (programId: string): Promise<Record<string, unknown>> =>
  ask("GeneratedScheduleController.getInputs", {
    programId,
    weekId: ONE
  }) as Promise<Record<string, unknown>>;
const drafted = (programId: string): Promise<Record<string, unknown>> =>
  ask("ManualBuildController.getDraft", {
    programId,
    weekId: ONE
  }) as Promise<Record<string, unknown>>;
const othersOf = async (programId: string): Promise<Use[]> =>
  (await inputs(programId))["otherPrograms"] as Use[];
const idsOf = (rows: unknown): unknown[] =>
  (rows as Rows).map((row) => row["Id"] ?? row["id"]);

/** One screen's week, published as it is now. */
async function publish(
  weeks: Weeks,
  screen: Screen,
  week: WeekId = ONE
): Promise<void> {
  const controller =
    screen === "Manual"
      ? "ManualBuildController"
      : "GeneratedScheduleController";
  const scheduleId = weeks.draft(screen, week);
  const { revisions, published } = (await ask(`${controller}.previewPublish`, {
    scheduleId
  })) as { revisions: string; published: { id: string } | null };
  const done = (await ask(`${controller}.publish`, {
    scheduleId,
    seenRevisions: revisions,
    seenPublishedId: published?.id ?? null
  })) as { published: object | null };
  assert.notEqual(done.published, null);
}

const TEEN_SWIM = {
  dateValue: MONDAY,
  startTime: "08:30",
  endTime: "09:15",
  locationId: DOCK,
  activityId: null,
  groups: 3,
  names: ["Teen Swim"]
};

describe("a week of either of two programs", () => {
  it("holds its own bunks and time blocks and no other's, on both screens", async () => {
    await main.start("Manual", ONE);
    await teens.start("Manual", ONE);
    for (const [program, bunks, blocks, recurring] of [
      [PROGRAM, /^g\d\d$/, 6, ["rec1", "rec2"]],
      [TEENS, /^teen-\d$/, 2, ["teen-swim"]]
    ] as const) {
      const built = await inputs(program);
      const byHand = await drafted(program);
      const days = [
        ...(built["days"] as Rows),
        ...(byHand["schedule"] as { days: Rows }).days
      ];
      assert.ok(days.length > 0);
      for (const day of days) {
        assert.equal((day["blocks"] as Rows).length, blocks);
        assert.ok(idsOf(day["groups"]).every((id) => bunks.test(String(id))));
      }
      for (const rows of [built["groups"], byHand["groupRecords"]]) {
        assert.ok(idsOf(rows).length > 0);
        assert.ok(idsOf(rows).every((id) => bunks.test(String(id))));
      }
      assert.equal(idsOf(built["timeBlocks"]).length, blocks);
      for (const rows of [
        built["recurringActivities"],
        byHand["recurringActivityRecords"]
      ]) {
        assert.deepEqual(idsOf(rows).toSorted(), recurring);
      }
    }
  });

  it("says what the other has where setup puts it, on both screens", async () => {
    assert.deepEqual(await othersOf(PROGRAM), [TEEN_SWIM]);
    await main.start("Manual", ONE);
    assert.deepEqual((await drafted(PROGRAM))["otherPrograms"], [TEEN_SWIM]);
    // Main's lunches at the Dining Hall, and its recurring activities where they have a place.
    const theirs = await othersOf(TEENS);
    assert.ok(theirs.length >= 5);
    assert.ok(theirs.every(({ names }) => !names.includes("Teen Swim")));
    assert.ok(theirs.some(({ names }) => names.includes("Lunch")));
  });
});

it("a special day of the whole camp says both programs' names as they are now, in either's week", async () => {
  const { id } = (await ask("SetupTablesController.saveRow", {
    record: { sobjectType: "SpecialDay__c", Season__c: "season", Name: "Zoo" }
  })) as { id: string };
  await ask("SpecialPlacingController.putOnDay", {
    request: { specialDayId: id, weekId: ONE, day: "Monday", answer: null }
  });
  await main.change("fixedActivities", "fix1", { name: "Picnic" });
  await main.change("groups", "teen-1", { name: "Oldest" });
  for (const program of [PROGRAM, TEENS]) {
    const said = JSON.stringify((await inputs(program))["specials"]);
    assert.match(said, /"Picnic"/);
    assert.doesNotMatch(said, /"Lunch"|"Teen 1"/);
  }
});

interface Shown {
  readonly name: string;
  readonly gone: boolean;
}
interface Special {
  readonly specialDayId: string;
  readonly plan: {
    readonly groups: readonly Shown[];
    readonly items: readonly Shown[];
  };
  readonly whole: Special["plan"] | null;
}

it("a special day marks as removed only what no program has any more, on every screen", async () => {
  const { id } = (await ask("SetupTablesController.saveRow", {
    record: { sobjectType: "SpecialDay__c", Season__c: "season", Name: "Zoo" }
  })) as { id: string };
  await ask("SpecialPlacingController.putOnDay", {
    request: { specialDayId: id, weekId: ONE, day: "Monday", answer: null }
  });
  // Put on it by hand: Main's Lunch, for a group of the Teens; and one activity that is then deleted.
  const { schedule } = (await ask("SpecialScheduleController.openPlan", {
    itemId: id
  })) as {
    schedule: {
      days: readonly [{ blocks: Rows; groups: Rows; rows: readonly string[] }];
    };
  };
  const [day] = schedule.days;
  const at = day.blocks.length - 2;
  const teen = day.groups.findIndex((one) => one["id"] === "teen-1");
  const open = day.rows[teen]?.split(",").slice(at);
  assert.deepEqual(open, ["", ""]);
  await main.setup({
    do: "add",
    kind: "activities",
    row: {
      ...(await main.camp.setup(OPEN_SEASON)).activities[0],
      id: "kites",
      name: "Kites"
    }
  });
  await ask("SpecialScheduleController.saveCells", {
    itemId: id,
    edits: [
      {
        runs: [
          {
            groupId: "teen-1",
            blockIds: idsOf(day.blocks).slice(at),
            before: ["", ""],
            after: ["F:fix1", "A:kites"]
          }
        ]
      }
    ]
  });
  await main.setup({ do: "delete", kind: "activities", id: "kites" });
  await main.start("Manual", ONE);
  await teens.start("Manual", ONE);
  for (const weeks of [main, teens]) {
    const program = weeks === main ? PROGRAM : TEENS;
    const shown = (await ask("SchedulesController.openSchedule", {
      scheduleId: weeks.draft("Manual", ONE)
    })) as { specials: { days: Special[] } };
    for (const { specials } of [
      (await inputs(program)) as { specials: { days: Special[] } },
      (await drafted(program)) as { specials: { days: Special[] } },
      shown
    ]) {
      const [zoo] = specials.days;
      assert.ok(zoo);
      for (const plan of [zoo.plan, zoo.whole ?? zoo.plan]) {
        const gone = [...plan.groups, ...plan.items].filter((one) => one.gone);
        assert.deepEqual(
          gone.map(({ name }) => name),
          ["Kites"]
        );
        assert.ok(plan.items.some(({ name }) => name === "Lunch"));
      }
    }
  }
});

it("an event says another program's activity in it as it is named now, and not as removed", async () => {
  // Its editor refuses a fixed activity, so the schedule is written as a file could bring it.
  await main.setup({
    do: "add",
    kind: "specialEvents",
    row: {
      id: "fair",
      name: "Fair",
      notes: null,
      location: null,
      sortOrder: null,
      plan: {
        revision: 1,
        blocks: [
          { id: "fair-b", name: "Noon", startTime: "12:15", endTime: "13:15" }
        ],
        groups: [{ id: "tent", name: "Tent" }],
        items: [{ kind: "F", id: "fix1", name: "Lunch" }],
        rows: ["1"]
      }
    }
  });
  await teens.start("Manual", ONE);
  await teens.put("Manual", ONE, [0, "teen-1", 1], ["S:fair"]);
  await main.change("fixedActivities", "fix1", { name: "Picnic" });
  const { specials } = (await ask("SchedulesController.openSchedule", {
    scheduleId: teens.draft("Manual", ONE)
  })) as { specials: { events: Pick<Special, "plan">[] } };
  assert.deepEqual(
    specials.events.map(({ plan }) =>
      [...plan.groups, ...plan.items].map(({ name, gone }) => [name, gone])
    ),
    [
      [
        ["Tent", false],
        ["Picnic", false]
      ]
    ]
  );
});

describe("a published week of the other program", () => {
  beforeEach(async () => {
    await teens.start("Manual", ONE);
    await teens.put("Manual", ONE, [0, "teen-1", 1], [CANOE]);
  });

  it("counts by its own cells on its days once published, and never as a draft", async () => {
    assert.deepEqual(await othersOf(PROGRAM), [TEEN_SWIM]);
    await publish(teens, "Manual");
    const canoeing = {
      dateValue: MONDAY,
      startTime: "12:15",
      endTime: "13:15",
      locationId: DOCK,
      activityId: CANOE.slice(2),
      groups: 1,
      names: ["Canoeing"]
    };
    assert.deepEqual(await othersOf(PROGRAM), [TEEN_SWIM, canoeing]);
    // Changed since, its draft says nothing until it is published again.
    await teens.put("Manual", ONE, [1, "teen-2", 1], [CANOE]);
    assert.deepEqual(await othersOf(PROGRAM), [TEEN_SWIM, canoeing]);
    main.reload();
    assert.deepEqual(await othersOf(PROGRAM), [TEEN_SWIM, canoeing]);
    await publish(teens, "Manual");
    assert.deepEqual(await othersOf(PROGRAM), [
      TEEN_SWIM,
      canoeing,
      { ...canoeing, dateValue: TUESDAY }
    ]);
  });

  it("counts in its own week only", async () => {
    await teens.start("Manual", TWO);
    await publish(teens, "Manual", TWO);
    assert.deepEqual(await othersOf(PROGRAM), [TEEN_SWIM]);
  });

  it("published while this one is open: this one's save is still taken, as in Salesforce", async () => {
    await main.start("Generated", ONE);
    const seen = await main.seen("Generated", ONE);
    await publish(teens, "Manual");
    assert.equal(await main.seen("Generated", ONE), seen);
    const saved = await main.build(ONE, { revision: seen, notes: NOTES });
    assert.equal(saved.conflict, false);
  });
});

for (const screen of ["Generated", "Manual"] as const) {
  describe(`${screen}: beside the other program`, () => {
    const LOCKED = screen === "Generated" ? "*" : "";
    beforeEach(async () => {
      await main.start(screen, ONE);
      await main.put(screen, ONE, [0, "g00", 1], [SWIM]);
    });

    it("an edit by hand is kept where the other already is", async () => {
      assert.equal((await main.row(screen, ONE, 0, "g00"))[1], SWIM + LOCKED);
      assert.deepEqual(await othersOf(PROGRAM), [TEEN_SWIM]);
    });

    it("is applied to another week, and the other program's week is left alone", async () => {
      await teens.start(screen, TWO);
      const before = await teens.days(screen, TWO);
      const scheduleId = main.draft(screen, ONE);
      const { seen } = (await ask("WeekApplyController.previewApply", {
        scheduleId,
        weekId: TWO,
        seenRevisions: null
      })) as { seen: string };
      const done = (await ask("WeekApplyController.applyToWeek", {
        scheduleId,
        weekId: TWO,
        seen
      })) as { applied: boolean };
      assert.equal(done.applied, true);
      assert.equal((await main.row(screen, TWO, 0, "g00"))[1], SWIM + LOCKED);
      assert.deepEqual(await teens.days(screen, TWO), before);
    });

    it("is published, named and restored, each program its own", async () => {
      const controller =
        screen === "Manual"
          ? "ManualBuildController"
          : "GeneratedScheduleController";
      await teens.start(screen, ONE);
      const theirs = await teens.days(screen, ONE);
      const scheduleId = main.draft(screen, ONE);
      const versionId = await ask(`${controller}.saveVersion`, {
        scheduleId,
        name: "With a swim"
      });
      await ask("SchedulesController.renameSchedule", {
        scheduleId: versionId,
        name: "Swimming"
      });
      assert.deepEqual(
        (await main.versions(screen, ONE)).map(({ name }) => name),
        ["Swimming"]
      );
      assert.deepEqual(await teens.versions(screen, ONE), []);
      if (screen === "Generated") {
        await main.lock(ONE, { action: "Unlock", groupId: "g00" });
      }
      await main.put(screen, ONE, [0, "g00", 1], [CANOE]);
      const restore = async (weeks: Weeks): Promise<unknown> =>
        ask(`${controller}.restoreVersion`, {
          scheduleId: weeks.draft(screen, ONE),
          versionId,
          seenRevisions: await weeks.seen(screen, ONE)
        });
      await assert.rejects(restore(teens));
      await restore(main);
      assert.equal(
        (await main.row(screen, ONE, 0, "g00"))[1]?.replace("*", ""),
        SWIM
      );
      await publish(main, screen);
      assert.deepEqual(await teens.days(screen, ONE), theirs);
      const swims = (await othersOf(TEENS)).filter(
        ({ activityId }) => activityId === SWIM.slice(2)
      );
      assert.deepEqual(
        swims.map(({ dateValue, startTime, groups }) => [
          dateValue,
          startTime,
          groups
        ]),
        [[MONDAY, "09:00", 1]]
      );
    });

    it("has nothing of the other's to update to match setup", async () => {
      await teens.start(screen, ONE);
      for (const weeks of [main, teens]) {
        const { changes, problem } = (await ask(
          "SetupMatchController.getSetupChanges",
          {
            scheduleId: weeks.draft(screen, ONE)
          }
        )) as { changes: object[]; problem: string | null };
        assert.equal(problem, null);
        assert.deepEqual(changes, []);
      }
    });
  });
}
