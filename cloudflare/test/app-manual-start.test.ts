/**
 * Manual Build's week started blank or from another week, on the app's page (app/door/manual-start.ts,
 * copy-week.ts, week-sources.ts). What is expected is what ManualWeekStartTest expects.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { RowChange } from "../../screens/records/setup.ts";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/camp.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  tab,
  OPEN_SEASON
} from "./app-doors.ts";

const CAMP = fileOf(campWithTimes("medium"));
const ONE = { programId: "p2", weekId: "w2" };
const TWO = { programId: "p2", weekId: "w3" };
const MONDAY = "2026-07-06";
const [SWIM, ARCHERY, CANOE, CHUGIM] = [
  "A:a0",
  "A:a1",
  "A:a4",
  "E:a0K5g00000Chug1"
];
const NOT_FOUND =
  "That schedule was not found, or you do not have access to it.";

interface DayView {
  readonly dateValue: string;
  readonly blocks: readonly unknown[];
  readonly groups: readonly { readonly id: string; readonly name: string }[];
  readonly items: readonly {
    readonly kind: string;
    readonly id: string | null;
    readonly name: string;
  }[];
  readonly rows: readonly string[];
  readonly locks: readonly string[];
}
interface Draft {
  readonly schedule: {
    readonly schedule: { readonly id: string };
    readonly status: string;
    readonly days: readonly DayView[];
  };
  readonly leftOut: readonly string[];
  readonly notPlaced: readonly string[];
  readonly startedBySomeoneElse: boolean;
}
interface Source {
  readonly id: string;
  readonly weekName: string;
  readonly name: string;
  readonly isVersion: boolean;
  readonly isPublished: boolean;
  readonly savedAt: string | null;
  readonly namedByPublish: boolean;
}

let camp: CampInTab;
let storage: Storage;
const open = (kept: Storage): void => {
  storage = kept;
  camp = campInThisTab(CAMP, storage);
  answerWith(doorOver(camp));
};
const setup = async (...rows: readonly object[]): Promise<void> => {
  await camp.changeSetup(() => ({ rows: rows as RowChange[] }), {
    of: OPEN_SEASON
  });
};
const blank = (week: object = ONE): Promise<Draft> =>
  ask("ManualBuildController.startBlankWeek", week) as Promise<Draft>;
const from = (sourceId: unknown, week: object = TWO): Promise<Draft> =>
  ask("ManualBuildController.startFromWeek", {
    ...week,
    sourceId
  }) as Promise<Draft>;
const draftOf = (week: object): Promise<Draft> =>
  ask("ManualBuildController.getDraft", week) as Promise<Draft>;
const sources = (week: object, screen = "ManualBuild"): Promise<Source[]> =>
  ask(
    screen === "ManualBuild"
      ? "ManualBuildController.getWeekSources"
      : "WeekApplyController.getWeekSources",
    week
  ) as Promise<Source[]>;

/** One group's day as slots, "" where it is Open. */
const row = ({ schedule }: Draft, d: number, group: string): string[] => {
  const day = schedule.days[d];
  assert.ok(day);
  const g = day.groups.findIndex(({ id }) => id === group);
  let held = "";
  return (day.rows[g] ?? "").split(",").map((cell) => {
    if (cell === "^") {
      return `^${held}`;
    }
    const item = day.items[Number(cell) - 1];
    held = item === undefined ? "" : `${item.kind}:${item.id ?? item.name}`;
    return held;
  });
};
/** Puts one activity in a week that is started, by hand. */
const put = async (
  group: string,
  first: number,
  after: readonly string[],
  { day = MONDAY, week = "w2", before = after.map(() => "") } = {}
): Promise<void> => {
  const { conflicts } = (await ask("ManualBuildController.saveSlots", {
    scheduleId: `manual-p2-${week}`,
    edits: [
      {
        runs: [
          {
            day,
            groupId: group,
            firstBlockId: `b${String(first)}`,
            blockIds: after.map((_, i) => `b${String(first + i)}`),
            before,
            after
          }
        ]
      }
    ]
  })) as { conflicts: number[] };
  assert.deepEqual(conflicts, []);
};
const refused = (message: string) => (error: unknown) => {
  assert.equal((error as { body: { message: string } }).body.message, message);
  return true;
};
const the = async (
  kind: "groups" | "activities" | "weeks",
  id: string
): Promise<object> => {
  const found = (await camp.setup(OPEN_SEASON))[kind].find(
    (one) => one.id === id
  );
  assert.ok(found);
  return found;
};
/** A mark that something is off in Session 2. */
const off = (what: object): object => ({
  do: "add",
  kind: "weekExceptions",
  row: {
    id: "we-new",
    activity: null,
    location: null,
    group: null,
    fixedActivity: null,
    recurringActivity: null,
    week: "w3",
    ...what
  }
});

beforeEach(async () => {
  open(tab());
  await setup({
    do: "add",
    kind: "weeks",
    row: {
      ...(await the("weeks", "w2")),
      id: "w3",
      name: "Session 2",
      startDate: "2026-07-13",
      endDate: "2026-07-17"
    }
  });
  // Flag Raising is off in Week 1, and here too: both weeks' first time blocks are Open.
  await setup(off({ id: "we-flag", fixedActivity: "fix2" }));
});

describe("a blank week", () => {
  it("starts with setup's own times and nothing else, and is there after a reload", async () => {
    const started = await blank(TWO);
    assert.equal(started.startedBySomeoneElse, false);
    assert.equal(started.schedule.status, "Draft");
    assert.deepEqual([started.leftOut, started.notPlaced], [[], []]);
    assert.equal(started.schedule.days.length, 5);
    assert.deepEqual(
      new Set(
        started.schedule.days.flatMap(({ items }) =>
          items.map(({ kind }) => kind)
        )
      ),
      new Set(["F", "R", "E"])
    );
    assert.ok(started.schedule.days.every(({ locks }) => locks.length === 0));
    open(storage);
    assert.deepEqual((await draftOf(TWO)).schedule.days, started.schedule.days);
  });

  it("says what had no room, a line each", async () => {
    const [chugim] = (await camp.setup(OPEN_SEASON)).electiveSets;
    // Chugim meets on Wednesday, moved here to when every bunk has Lunch.
    await setup({
      do: "change",
      kind: "electiveSets",
      row: { ...chugim, timeBlock: "b4" }
    });
    const { notPlaced } = await blank();
    // Every group at camp that day in the afternoon, and no other.
    assert.deepEqual(
      notPlaced,
      [
        "Acorns",
        "Badgers",
        "Cardinals",
        "Dragonflies",
        "Eagles",
        "Foxes",
        "Herons",
        "Kestrels"
      ].map((group) => `Chugim · ${group} · Day 3`)
    );
  });

  it("someone started already is opened as they left it", async () => {
    await blank();
    await put("g00", 0, [ARCHERY]);
    const again = await blank();
    assert.equal(again.startedBySomeoneElse, true);
    assert.equal(row(again, 0, "g00")[0], ARCHERY);
  });

  // Roots leads the Schedules pile with the card holding the schedule: a week built by hand is
  // Manual Build's, a blank start holds nothing, and Generated Schedule is not led by either.
  it("is Manual Build's on Roots once something is placed by hand, and nothing before", async () => {
    const roots = async () =>
      (await ask("RootsController.getTable")) as Record<string, unknown>;
    await blank();
    const before = await roots();
    assert.deepEqual(before["builtWeekIds"], []);
    assert.equal(before["manualPlaced"], false);
    await put("g00", 0, [ARCHERY]);
    const after = await roots();
    assert.deepEqual(after["builtWeekIds"], ["w2"]);
    assert.equal(after["manualPlaced"], true);
    assert.equal(after["generatedPlaced"], false);
    assert.equal(after["generated"], null);
    assert.notEqual(after["manual"], null);
  });

  it("is only ever started once, when two ask together", async () => {
    const both = await Promise.all([blank(), blank()]);
    assert.deepEqual(both.map((one) => one.startedBySomeoneElse).sort(), [
      false,
      true
    ]);
  });

  it("isn't started in a week or program that isn't there", async () => {
    await assert.rejects(blank({ ...ONE, weekId: "gone" }));
    await assert.rejects(blank({ ...ONE, programId: "gone" }));
  });

  it("isn't shown as started when the tab is full", async () => {
    let full = false;
    open(tab(() => full));
    full = true;
    await assert.rejects(
      blank(),
      refused(
        "This browser didn't keep it. Make some room on this device, then try again."
      )
    );
    full = false;
    assert.equal((await draftOf(ONE)) as unknown, null);
  });
});

describe("a week started from another", () => {
  beforeEach(async () => {
    await blank();
    await put("g00", 0, [ARCHERY]);
  });

  it("starts as it, matched by weekday, whole placements and elective sets too", async () => {
    await put("g01", 2, [CANOE, `^${CANOE}`]);
    await put("g02", 0, [CHUGIM]);
    await put("g03", 5, [SWIM], { day: "2026-07-10" });
    const before = await draftOf(ONE);
    const started = await from("manual-p2-w2");
    assert.equal(started.startedBySomeoneElse, false);
    assert.deepEqual(started.leftOut, []);
    assert.equal(started.schedule.days[0]?.dateValue, "2026-07-13");
    assert.equal(row(started, 0, "g00")[0], ARCHERY);
    assert.deepEqual(row(started, 0, "g01").slice(2, 4), [CANOE, `^${CANOE}`]);
    assert.equal(row(started, 0, "g02")[0], CHUGIM);
    assert.equal(row(started, 4, "g03")[5], SWIM);
    assert.deepEqual(
      started.schedule.days[0].items
        .filter(({ kind }) => kind === "A")
        .map(({ name }) => name)
        .sort(),
      ["Archery", "Canoeing"]
    );
    open(storage);
    assert.deepEqual((await draftOf(TWO)).schedule.days, started.schedule.days);
    // The week it came from is as it was, and is another schedule.
    assert.deepEqual(await draftOf(ONE), before);
  });

  it("leaves out what is off, away or deleted, each with why, in the camp's words (CLOSE-4.2)", async () => {
    await put("g01", 0, [SWIM]);
    await put("g02", 5, [CANOE]);
    const { id: pottery } = (await ask("ManualBuildController.addActivity", {
      scheduleId: "manual-p2-w2",
      name: "Pottery"
    })) as { id: string };
    await put("g03", 0, [`A:${pottery}`]);
    await setup(
      off({ activity: "a1" }),
      off({ id: "we-new-2", group: "g01" }),
      {
        do: "change",
        kind: "groups",
        row: { ...(await the("groups", "g02")), availability: "MorningOnly" }
      },
      { do: "delete", kind: "activities", id: pottery }
    );
    const started = await from("manual-p2-w2");
    assert.deepEqual([...started.leftOut].sort(), [
      "Archery · Acorns · Day 1: not running this Session",
      "Canoeing · Cardinals · Day 1: not at camp then",
      // Setup itself puts Chugim on Day 3; the group is away, so it can't go either.
      "Chugim · Badgers · Day 3: not at camp this Session",
      "Pottery · Dragonflies · Day 1: deleted from setup",
      "Swim · Badgers · Day 1: not at camp this Session"
    ]);
    for (const { rows, items } of started.schedule.days) {
      assert.ok(rows.length > 0 && items.every(({ kind }) => kind !== "A"));
    }
  });

  it("leaves out an activity whose place is closed that week", async () => {
    await setup(off({ location: "loc4" }));
    assert.deepEqual((await from("manual-p2-w2")).leftOut, [
      "Archery · Acorns · Day 1: not running this Session"
    ]);
  });

  it("goes by its own season's setup, when the screens open on another", async () => {
    await put("g00", 1, [SWIM]);
    await setup(off({ activity: "a1" }));
    const [now] = await camp.seasons();
    await ask("SeasonSetupController.copySeason", {
      seasonId: now?.season.id,
      newName: "Next summer",
      newStartDate: "2027-07-05"
    });
    assert.notEqual((await camp.setup(OPEN_SEASON)).season.id, now?.season.id);
    const [source] = await sources(TWO);
    assert.equal(source?.id, "manual-p2-w2");
    const started = await from(source.id);
    assert.equal(row(started, 0, "g00")[1], SWIM);
    assert.deepEqual(started.leftOut, [
      "Archery · Acorns · Day 1: not running this Session"
    ]);
  });

  it("never puts one over a set time of its own, whole or in part", async () => {
    await put("g01", 3, [CANOE, `^${CANOE}`], { before: ["", "F:fix1"] });
    const started = await from("manual-p2-w2");
    assert.deepEqual(started.leftOut, [
      "Canoeing · Badgers · Day 1: Lunch is there"
    ]);
    assert.deepEqual(row(started, 0, "g01").slice(3, 5), ["", "F:fix1"]);
  });

  it("lists a day it doesn't have, not each thing on it", async () => {
    await put("g00", 1, [SWIM]);
    await setup({
      do: "change",
      kind: "weeks",
      row: { ...(await the("weeks", "w3")), startDate: "2026-07-14" }
    });
    assert.deepEqual((await from("manual-p2-w2")).leftOut, [
      "Day 1: not in this Session"
    ]);
  });

  it("matches a second Monday to the second, and lists one it hasn't", async () => {
    await setup({
      do: "change",
      kind: "weeks",
      row: { ...(await the("weeks", "w3")), endDate: "2026-07-21" }
    });
    await blank(TWO);
    await put("g00", 0, [SWIM], { week: "w3", day: "2026-07-13" });
    await put("g00", 0, [ARCHERY], { week: "w3", day: "2026-07-20" });
    await setup({
      do: "add",
      kind: "weeks",
      row: {
        ...(await the("weeks", "w2")),
        id: "w4",
        name: "Session 3",
        startDate: "2026-07-27",
        endDate: "2026-07-31"
      }
    });
    await setup(off({ id: "we-four", fixedActivity: "fix2", week: "w4" }));
    const started = await from("manual-p2-w3", { ...TWO, weekId: "w4" });
    assert.equal(row(started, 0, "g00")[0], SWIM);
    assert.equal(started.leftOut.length, 1);
    assert.match(
      started.leftOut[0] ?? "",
      /^Day \d+ 7\/20\/2026: not in this Session$/
    );
  });

  it("tells two groups of one name apart in what it lists, by setup's names now (DIV-1.4, WEEK-6.21)", async () => {
    await setup(
      off({ activity: "a1" }),
      {
        do: "change",
        kind: "groups",
        row: { ...(await the("groups", "g09")), name: "Acorns" }
      },
      {
        do: "change",
        kind: "activities",
        row: { ...(await the("activities", "a1")), name: "Bows" }
      }
    );
    assert.deepEqual((await from("manual-p2-w2")).leftOut, [
      "Bows · Acorns (Lower Camp) · Day 1: not running this Session"
    ]);
  });

  it("someone started already gets nothing copied into it", async () => {
    await blank(TWO);
    const started = await from("manual-p2-w2");
    assert.equal(started.startedBySomeoneElse, true);
    assert.deepEqual(started.leftOut, []);
    assert.equal(row(started, 0, "g00")[0], "");
  });

  it("starts only from this program's Manual Build, a version or a published schedule", async () => {
    const { revision, days } = (await ask(
      "GeneratedScheduleController.getInputs",
      ONE
    )) as { revision: string; days: DayView[] };
    await ask("GeneratedScheduleController.saveWeek", {
      request: {
        ...ONE,
        scheduleId: null,
        revision,
        action: "Generate",
        option: 1,
        days: days.map(({ dateValue, items, rows }) => ({
          dateValue,
          items: items.map(({ kind, id, name }) => ({ kind, id, name })),
          rows
        })),
        engineNotes: null
      }
    });
    for (const id of ["p2", "generated-p2-w2", undefined]) {
      await assert.rejects(from(id), refused(NOT_FOUND));
    }
    await assert.rejects(
      from("manual-p2-w2", { ...TWO, programId: "other" }),
      refused(NOT_FOUND)
    );
    assert.equal((await draftOf(TWO)) as unknown, null);
  });

  it("can start from its versions and what is published, and the list offers each", async () => {
    const version = (await ask("ManualBuildController.saveVersion", {
      scheduleId: "manual-p2-w2",
      name: "Plan"
    })) as string;
    const { revisions } = (await ask("ManualBuildController.previewPublish", {
      scheduleId: "manual-p2-w2"
    })) as { revisions: string };
    const { published } = (await ask("ManualBuildController.publish", {
      scheduleId: "manual-p2-w2",
      seenRevisions: revisions,
      seenPublishedId: null
    })) as { published: { id: string } };
    const offered = await sources(TWO);
    assert.deepEqual(
      offered.map(({ id, isVersion, isPublished, weekName }) => [
        id,
        isVersion,
        isPublished,
        weekName
      ]),
      [
        ["manual-p2-w2", false, false, "Week 1"],
        [published.id, false, true, "Week 1"],
        [version, true, false, "Week 1"]
      ]
    );
    assert.deepEqual(
      offered.map(({ savedAt, namedByPublish }) => [
        savedAt === null,
        namedByPublish
      ])[2],
      [false, false]
    );
    // Its own week's published schedule and versions, not its own draft; Generated Schedule's
    // list leaves its whole week out.
    assert.deepEqual(
      (await sources(ONE)).map(({ id }) => id),
      [published.id, version]
    );
    assert.deepEqual(await sources(ONE, "Generated"), []);
    assert.deepEqual(
      (await sources(TWO, "Generated")).map(({ id }) => id),
      [published.id, version]
    );
    await put("g00", 0, [""], { before: [ARCHERY] });
    assert.equal(row(await from(version), 0, "g00")[0], ARCHERY);
    assert.equal(
      row(await from(published.id, ONE), 0, "g00")[0],
      "",
      "its own week was started, so it stays as it is"
    );
  });
});
