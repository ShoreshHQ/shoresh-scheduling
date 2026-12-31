/**
 * Last year's schedules brought in as setup and saved weeks, their Undo, the second time round and the
 * questions left for later (app/door/import/import-setup.ts), asked as the screen asks it, over the medium
 * made-up camp. The rules are the Apex tests' of the same calls (ImportSetupSavesTest, ImportPlanCheckTest,
 * ImportSameVersionTest, ImportSupersededCellsTest, ImportReviewTest, ImportElectivesTest); the sentences
 * are the ones Salesforce says, stated here by hand.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/shared/camp.ts";
import {
  OPEN_SEASON,
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  hereIn,
  tab
} from "./app-doors.ts";
import { generated } from "./engine.ts";
import {
  byHand,
  named,
  says,
  setup,
  undid,
  undo,
  type Fields,
  type Read,
  type Saved
} from "./import-asks.ts";

const MEDIUM = fileOf(campWithTimes("medium"));
let camp: CampInTab;
let storage: Storage;
interface Season {
  setup: Record<string, object[]> & { season: { numberedDays: boolean } };
}
interface Kept {
  camp: { seasons: Season[]; schedules: object[] };
}
const open = (change: (all: Season["setup"]) => void): void => {
  const file = JSON.parse(
    decodeURIComponent(MEDIUM.slice(MEDIUM.indexOf(",") + 1))
  ) as Kept;
  const [season] = file.camp.seasons;
  assert.ok(season);
  change(season.setup);
  // The built week is a test's own to make: what it uses would keep what these take away.
  file.camp.schedules = [];
  camp = campInThisTab(
    `data:application/json,${encodeURIComponent(JSON.stringify(file))}`,
    storage
  );
  answerWith(doorOver(camp));
};
const NOTHING_CHANGED = (): undefined => undefined;
beforeEach(() => {
  storage = tab();
  open(NOTHING_CHANGED);
});

interface SetupSaved extends Saved {
  readonly leftAsIs: readonly string[];
  readonly openNotKept: number;
}
interface Standing {
  readonly untouched: readonly string[];
  readonly inUse: Readonly<Record<string, string>>;
  readonly versionUses: Readonly<Record<string, readonly Fields[]>>;
}
const review = async (): Promise<Read> =>
  (await ask("ImportController.getLastYearToReview", {
    seasonId: "season",
    campId: "camp"
  })) as Read;
const send = async (plan: object): Promise<SetupSaved> =>
  (await ask("ImportController.saveSetup", {
    plan: JSON.stringify({ seasonId: "season", ...plan })
  })) as SetupSaved;
const save = async (plan: object): Promise<SetupSaved> =>
  send({ seen: (await review()).seen, files: "last year.xlsx", ...plan });
const standing = async (): Promise<Standing> =>
  (await ask("ImportController.getImported", {
    seasonId: "season"
  })) as Standing;
const refused = async (plan: object, why: string | RegExp): Promise<void> => {
  const before = JSON.stringify(await setup());
  await assert.rejects(save(plan), says(why));
  assert.equal(JSON.stringify(await setup()), before);
};
const UNREADABLE = "The import could not be read. Start it again.";
const NOT_HERE =
  "The import refers to something that is not in this season. Start it again.";
const CHANGED = /^Changed by someone else since you opened the file/;

const activity = (name: string, more: Fields = {}): Fields => ({
  key: `A|${name}`,
  id: null,
  name,
  length: 1,
  min: 1,
  max: 2,
  groupsAtOnce: 1,
  locationKey: null,
  who: [],
  sortOrder: 20,
  ...more
});
const fixed = (name: string, more: Fields = {}): Fields => ({
  key: `F|${name}`,
  id: null,
  programKey: "PM",
  name,
  blockKey: "B|1",
  length: 1,
  locationKey: null,
  ...more
});
/** Every day the camp runs but Monday, which nothing set up needs. */
const FOUR_DAYS = ["Tuesday", "Wednesday", "Thursday", "Friday"];
const YAK_RIDE = "A|Yak Ride";
/** A second program with everything a file can hold in it, each new row naming others by key. */
const WHOLE = {
  programs: [
    {
      key: "PM",
      id: null,
      name: "Evening Camp",
      days: ["Wednesday", "Monday"],
      sortOrder: 2
    }
  ],
  timeBlocks: [1, 2, 3].map((n) => ({
    key: `B|${String(n)}`,
    id: null,
    programKey: "PM",
    name: `Late ${String(n)}`,
    start: `${String(16 + n)}:00`,
    end: `${String(16 + n)}:45`,
    partOfDay: "Afternoon",
    sortOrder: n
  })),
  divisions: [
    { key: "D|Owls", id: null, programKey: "PM", name: "Owls", sortOrder: 1 }
  ],
  groups: [
    {
      key: "G|Barn",
      id: null,
      divisionKey: "D|Owls",
      name: "Barn Owls",
      availability: "AfternoonOnly",
      sortOrder: 1
    },
    {
      key: "G|Snowy",
      id: null,
      divisionKey: "D|Owls",
      name: "Snowy Owls",
      sortOrder: 2
    }
  ],
  locations: [{ key: "L|Yard", id: null, name: "Yak Yard", groupsThatFit: 2 }],
  activities: [
    activity("Yak Ride", {
      length: 2,
      min: 1,
      max: 3,
      groupsAtOnce: 2,
      sameDivision: true,
      locationKey: "L|Yard",
      who: ["D|Owls", "g00"],
      offWeeks: ["w2"]
    })
  ],
  fixedActivities: [
    fixed("Supper", {
      blockKey: "B|2",
      length: 2,
      earlyDay: "Monday",
      earlyBlocks: 1
    })
  ],
  recurringActivities: [
    fixed("Campfire", {
      key: "R|Campfire",
      blockKey: "B|1",
      days: ["Wednesday"],
      who: ["G|Barn"],
      locationKey: "L|Yard"
    })
  ],
  electiveSets: [
    {
      key: "S|Late",
      id: null,
      name: "Late Choices",
      days: ["Monday"],
      blockKey: "B|1",
      lastBlockKey: "B|2",
      who: ["G|Snowy"]
    },
    { key: "S|None", id: null, name: "No Time", who: ["G|Snowy"] }
  ],
  offerings: [
    {
      key: "O|1",
      id: null,
      name: "Yak Ride",
      setKey: "S|Late",
      activityKey: YAK_RIDE
    }
  ]
};
const EVERYTHING = {
  Program: 1,
  TimeBlock: 3,
  Division: 1,
  Group: 2,
  Location: 1,
  Activity: 1,
  WeekException: 1,
  FixedActivity: 1,
  RecurringActivity: 1,
  ElectiveSet: 2,
  Offering: 1
};

/** One day of a week as the screen reads it: this activity in the first of these groups' cells. */
const grid = (items: readonly unknown[], rows: readonly string[]): object => ({
  b: [
    ["b0", "Period 1", "08:00", "08:45"],
    ["b1", "Period 2", "09:00", "09:45"]
  ],
  g: [
    ["g00", "Acorns"],
    ["g01", "Badgers"]
  ],
  i: items,
  r: rows
});
const lastWeek = (
  day: object,
  more: Fields = {}
): { readonly versions: readonly object[] } => ({
  versions: [
    {
      programKey: "p2",
      weekId: "w2",
      name: "Imported from last year.xlsx",
      days: [{ date: "2026-07-06", grid: day }],
      ...more
    }
  ]
});
const OLD = "Yaks";
const oldKey = `A|${OLD}`;
const ONE_DAY = grid(
  [
    ["A", oldKey, OLD],
    ["A", "a0", "Swim"]
  ],
  ["1,^", "2,1"]
);
const ONE_DAY_OF_SWIM = grid([["A", "a0", "Swim"]], ["1,", ","]);
const schedules = () => camp.kept("schedules");

describe("the imported week a build is held to (GEN-8.19)", () => {
  interface Imported {
    readonly name: string;
    readonly days: readonly Fields[];
  }
  const heldTo = async (weekId = "w2"): Promise<Imported | null> => {
    const { engine } = (await ask("GeneratedScheduleController.getInputs", {
      programId: "p2",
      weekId
    })) as { engine: { imported: Imported | null } };
    return engine.imported;
  };

  it("is the one brought in last for that program and week, until its import is undone", async () => {
    open((all) => {
      const [week] = all["weeks"] as [object];
      all["weeks"] = [week, { ...week, id: "w3", name: "Week 2" }];
    });
    assert.equal(await heldTo(), null);
    await save(lastWeek(ONE_DAY_OF_SWIM, { name: "First" }));
    const { importId } = await save(
      lastWeek(grid([["A", "a0", "Swim"]], ["1,1", ","]), { name: "Second" })
    );
    const held = await heldTo();
    assert.equal(held?.name, "Second");
    assert.deepEqual(
      held.days.map(({ dateValue, rows }) => [dateValue, rows]),
      [["2026-07-06", ["1,1", ","]]]
    );
    assert.equal(await heldTo("w3"), null);
    // Another program's, brought in later, is not this one's. Only its week is kept here: a season
    // with two programs in setup doesn't open its weeks in this copy yet.
    const imported = schedules().find(({ name }) => name === "Second");
    assert.ok(imported);
    const teens = {
      ...imported,
      id: "teens-week",
      program: "teens",
      name: "Theirs"
    };
    camp.keep([{ kind: "schedules", id: teens.id, row: teens }]);
    assert.equal(schedules().at(-1)?.id, teens.id);
    assert.equal((await heldTo())?.name, "Second");
    camp.keep([{ kind: "schedules", id: teens.id, row: null }]);
    await undo(importId);
    assert.equal((await heldTo())?.name, "First");
  });

  it("leaves an undone import its record, as on Salesforce, without what its items held", async () => {
    const { importId } = await save({ activities: [activity(OLD)] });
    const record = (): Fields | undefined =>
      (camp.kept("imports") as unknown as Fields[]).find(
        ({ id }) => id === importId
      );
    const { made, left } = record() as { made: object[]; left: object[] };
    assert.equal(left.length, 1);
    await undo(importId);
    assert.deepEqual(record()?.["made"], made);
    assert.notEqual(record()?.["undoneAt"], null);
    assert.deepEqual(record()?.["left"], []);
  });

  it("is never a version a person saved, and marks what was deleted since", async () => {
    await save({ activities: [activity(OLD)], ...lastWeek(ONE_DAY) });
    const [kept] = schedules() as { id: string }[];
    assert.ok(kept);
    camp.keep([
      {
        kind: "schedules",
        id: "mine",
        row: { ...kept, id: "mine", name: "Mine", origin: "Manual" }
      }
    ]);
    assert.equal((await heldTo())?.name, "Imported from last year.xlsx");
    const { id } = named((await camp.setup(OPEN_SEASON)).activities, OLD);
    const items = async (): Promise<unknown[]> =>
      ((await heldTo())?.days[0]?.["items"] as Fields[]).map((one) => [
        one["name"],
        one["gone"]
      ]);
    assert.deepEqual(await items(), [
      [OLD, false],
      ["Swim", false]
    ]);
    await camp.changeSetup(
      () => ({ rows: [{ do: "delete", kind: "activities", id }] }),
      { of: OPEN_SEASON }
    );
    assert.deepEqual(await items(), [
      [OLD, true],
      ["Swim", false]
    ]);
  });
});

describe("a whole setup saved", () => {
  it("adds every kind, each naming the others, and Undo takes all of it away", async () => {
    const before = JSON.stringify(await setup());
    const { added, changed, importId } = await save(WHOLE);
    assert.deepEqual(added, EVERYTHING);
    assert.deepEqual(changed, {});
    const now = await camp.setup(OPEN_SEASON);
    const program = named(now.programs, "Evening Camp");
    assert.deepEqual(program.days, ["Monday", "Wednesday"]);
    const [late1, late2, late3] = now.timeBlocks.filter(
      (one) => one.program === program.id
    );
    assert.deepEqual(
      [late1?.name, late1?.startTime, late1?.endTime, late1?.partOfDay],
      ["Late 1", "17:00", "17:45", "Afternoon"]
    );
    const owls = named(now.divisions, "Owls");
    assert.deepEqual([owls.program, owls.noDivision], [program.id, false]);
    const barn = named(now.groups, "Barn Owls");
    const snowy = named(now.groups, "Snowy Owls");
    assert.deepEqual(
      [barn.division, barn.availability, snowy.availability],
      [owls.id, "AfternoonOnly", "AllDay"]
    );
    const yard = named(now.locations, "Yak Yard");
    assert.equal(yard.groupsThatFit, 2);
    const ride = named(now.activities, "Yak Ride");
    assert.deepEqual(
      {
        location: ride.location,
        length: ride.length,
        min: ride.timesPerWeekMin,
        max: ride.timesPerWeekMax,
        atOnce: ride.groupsAtOnce,
        same: ride.sameDivisionOnly
      },
      { location: yard.id, length: 2, min: 1, max: 3, atOnce: 2, same: true }
    );
    assert.deepEqual(
      now.eligibilities
        .filter((one) => one.activity === ride.id)
        .map(({ division, group }) => division ?? group)
        .sort(),
      [owls.id, "g00"].sort()
    );
    assert.equal(
      now.weekExceptions.find((one) => one.activity === ride.id)?.week,
      "w2"
    );
    const supper = named(now.fixedActivities, "Supper");
    assert.deepEqual(
      [
        supper.program,
        supper.timeBlock,
        supper.lastTimeBlock,
        supper.earlyDay,
        supper.earlyBlocks
      ],
      [program.id, late2?.id, late3?.id, "Monday", 1]
    );
    const fire = named(now.recurringActivities, "Campfire");
    assert.deepEqual(
      [fire.timeBlock, fire.days, fire.location],
      [late1?.id, ["Wednesday"], yard.id]
    );
    const late = named(now.electiveSets, "Late Choices");
    assert.deepEqual(
      [late.timeBlock, late.lastTimeBlock, late.days],
      [late1?.id, late2?.id, ["Monday"]]
    );
    const who = now.whoRows
      .filter(({ group }) => group === barn.id || group === snowy.id)
      .map((one) => [one.recurringActivity, one.electiveSet, one.group]);
    // The set that shows no time is for no one in particular.
    assert.deepEqual(
      new Set(who.map(String)),
      new Set([
        String([fire.id, null, barn.id]),
        String([null, late.id, snowy.id])
      ])
    );
    const offering = now.offerings.find((one) => one.electiveSet === late.id);
    assert.deepEqual(
      [offering?.activity, offering?.proposed, offering?.seats],
      [ride.id, true, null]
    );
    open(NOTHING_CHANGED);
    // Who, and the offering's row, go uncounted or with what they belong to.
    undid(await undo(importId), { removed: 15 });
    assert.equal(JSON.stringify(await setup()), before);
  });

  it("changes only what it says of what is there, and Undo puts it back", async () => {
    const before = JSON.stringify(await setup());
    const { added, changed, importId } = await save({
      programs: [{ key: "p2", id: "p2", name: "Other", days: FOUR_DAYS }],
      timeBlocks: [{ key: "b5", id: "b5", start: "9:50", end: "9:55" }],
      groups: [{ key: "g00", id: "g00", divisionKey: "div2" }],
      activities: [{ key: "a3", id: "a3", length: 2, max: 9 }],
      fixedActivities: [{ id: "fix2", blockKey: "b1", length: 1 }]
    });
    assert.deepEqual(added, {});
    assert.deepEqual(changed, {
      Program: 1,
      TimeBlock: 1,
      Group: 1,
      Activity: 1,
      FixedActivity: 1,
      Week: 1
    });
    const now = await camp.setup(OPEN_SEASON);
    const [program] = now.programs;
    assert.deepEqual([program?.name, program?.days], ["Day Camp", FOUR_DAYS]);
    const moved = now.timeBlocks.find(({ id }) => id === "b5");
    assert.deepEqual([moved?.startTime, moved?.endTime], ["09:50", "09:55"]);
    assert.equal(named(now.groups, "Acorns").division, "div2");
    const third = now.activities.find(({ id }) => id === "a3");
    assert.equal(third?.length, 2);
    assert.notEqual(third.timesPerWeekMax, 9);
    assert.equal(named(now.fixedActivities, "Flag Raising").timeBlock, "b1");
    undid(await undo(importId), { restored: 6 });
    assert.equal(JSON.stringify(await setup()), before);
  });

  it("keeps a person's own early day when the change names none", async () => {
    open((all) => {
      all["fixedActivities"] = (all["fixedActivities"] ?? []).map((one) => ({
        ...one,
        ...("id" in one &&
          one.id === "fix1" && { earlyDay: "Friday", earlyBlocks: 1 })
      }));
    });
    const change = { id: "fix1", blockKey: "b4", length: 1 };
    await save({ fixedActivities: [change] });
    const lunch = async (): Promise<unknown[]> => {
      const { earlyDay, earlyBlocks } = named(
        (await camp.setup(OPEN_SEASON)).fixedActivities,
        "Lunch"
      );
      return [earlyDay, earlyBlocks];
    };
    assert.deepEqual(await lunch(), ["Friday", 1]);
    await save({
      fixedActivities: [{ ...change, earlyDay: "Monday", earlyBlocks: 2 }]
    });
    assert.deepEqual(await lunch(), ["Monday", 2]);
  });

  it("says days by number when the file does, and Undo says them by name again", async () => {
    open((all) => {
      all.season.numberedDays = false;
    });
    const numbered = async (): Promise<boolean> =>
      (await camp.setup(OPEN_SEASON)).season.numberedDays;
    await save({ numberDays: false });
    assert.equal(await numbered(), false);
    const { changed, importId } = await save({ numberDays: true });
    assert.deepEqual(changed, { Season: 1 });
    assert.equal(await numbered(), true);
    undid(await undo(importId), { restored: 1 });
    assert.equal(await numbered(), false);
  });

  it("fills an empty season's weeks first, and last year's week and a week off name one", async () => {
    open((all) => {
      all["weeks"] = [];
      all["weekExceptions"] = [];
    });
    const { added, importId } = await save({
      fillWeeks: [{ start: "2026-07-06", name: "Opening", days: "" }],
      activities: [activity(OLD, { offWeeks: ["Week:2026-07-06"] })],
      ...lastWeek(ONE_DAY, { weekId: null, weekKey: "Week:2026-07-06" })
    });
    assert.deepEqual(added, {
      Week: 1,
      Activity: 1,
      WeekException: 1,
      Version: 1
    });
    const [week] = (await camp.setup(OPEN_SEASON)).weeks;
    assert.equal(schedules()[0]?.week, week?.id);
    undid(await undo(importId), { removed: 3 });
    assert.deepEqual(schedules(), []);
    assert.deepEqual((await camp.setup(OPEN_SEASON)).weeks, []);
  });

  it("keeps weeks it fills in as filled, though a program's days change with them (WEEK-2.7)", async () => {
    open((all) => {
      all["weeks"] = [];
      all["weekExceptions"] = [];
    });
    const { weeksFollowed } = await save({
      fillWeeks: [{ start: "2026-07-06", name: "Opening", days: "" }],
      programs: [{ key: "p2", id: "p2", days: FOUR_DAYS }]
    });
    assert.equal(weeksFollowed, null);
    const [week] = (await camp.setup(OPEN_SEASON)).weeks;
    assert.equal(week?.startDate, "2026-07-06");
  });

  it("has a new activity off in every week it names, once each", async () => {
    open((all) => {
      const [week] = all["weeks"] as [object];
      all["weeks"] = [week, { ...week, id: "w3", name: "Week 2" }];
    });
    const { added } = await save({
      activities: [activity(OLD, { offWeeks: ["w2", "w3", "w2"] })]
    });
    assert.deepEqual(added, { Activity: 1, WeekException: 2 });
    const now = await camp.setup(OPEN_SEASON);
    assert.deepEqual(
      now.weekExceptions
        .filter((one) => one.activity === named(now.activities, OLD).id)
        .map(({ week }) => week)
        .sort(),
      ["w2", "w3"]
    );
  });

  it("is for each bunk and division it names once, however often it names it", async () => {
    await save({
      activities: [activity(OLD, { who: ["div1", "g00", "div1", "g00"] })]
    });
    const now = await camp.setup(OPEN_SEASON);
    assert.deepEqual(
      now.eligibilities
        .filter((one) => one.activity === named(now.activities, OLD).id)
        .map(({ division, group }) => division ?? group)
        .sort(),
      ["div1", "g00"]
    );
  });

  it("keeps names without the spaces around them, as Salesforce does", async () => {
    const spaced = (one: Fields): Fields => ({
      ...one,
      name: ` ${String(one["name"])}\t`
    });
    await save({
      ...Object.fromEntries(
        Object.entries(WHOLE).map(([list, rows]) => [
          list,
          (rows as Fields[]).map(spaced)
        ])
      ),
      ...lastWeek(ONE_DAY_OF_SWIM, { name: "  Imported from x.csv " })
    });
    const now = await camp.setup(OPEN_SEASON);
    for (const name of [
      "Evening Camp",
      "Late 1",
      "Owls",
      "Barn Owls",
      "Yak Yard",
      "Yak Ride",
      "Supper",
      "Campfire",
      "Late Choices"
    ]) {
      assert.ok(JSON.stringify(now).includes(`"name":"${name}"`), name);
    }
    assert.equal(schedules()[0]?.name, "Imported from x.csv");
  });

  it("keeps a week it filled in that a schedule made since is of", async () => {
    open((all) => {
      all["weeks"] = [];
      all["weekExceptions"] = [];
    });
    const { importId } = await save({
      fillWeeks: [{ start: "2026-07-06", name: "Opening", days: "" }]
    });
    const [week] = (await camp.setup(OPEN_SEASON)).weeks;
    assert.ok(week);
    camp.keep([
      {
        kind: "schedules",
        id: "mine",
        row: {
          id: "mine",
          program: "p2",
          week: week.id,
          status: "Version",
          origin: "Manual",
          name: "Mine",
          revision: 1,
          option: null,
          notes: null,
          days: []
        }
      }
    ]);
    undid(await undo(importId), { keptInUse: [week.name] });
  });

  it("makes a holder for a group in no division, which Undo takes with it (DIV-1.1)", async () => {
    const { importId } = await save({
      divisions: [
        {
          key: "D|Loner",
          id: null,
          programKey: "p2",
          name: "Loner",
          noDivision: true
        }
      ],
      groups: [{ key: "G|L", id: null, divisionKey: "D|Loner", name: "Loner" }]
    });
    const { groups, divisions } = await camp.setup(OPEN_SEASON);
    const { division } = named(groups, "Loner");
    assert.equal(divisions.find(({ id }) => id === division)?.noDivision, true);
    await undo(importId);
    assert.ok(
      !(await camp.setup(OPEN_SEASON)).divisions.some(
        ({ id }) => id === division
      )
    );
  });

  it("leaves the weeks when a week it brings in has a day they would lose", async () => {
    const { weeks } = await camp.setup(OPEN_SEASON);
    const { weeksFollowed } = await save({
      programs: [{ id: "p2", days: FOUR_DAYS }],
      ...lastWeek(grid([["A", "a0", "Swim"]], ["1,", ","]))
    });
    assert.equal(
      weeksFollowed,
      "The Sessions were left as they are: Week 1 has a schedule on a day it would no longer have. Change them on Sessions."
    );
    assert.deepEqual((await camp.setup(OPEN_SEASON)).weeks, weeks);
  });

  it("lets the weeks follow a program's new days", async () => {
    const { weeksFollowed, importId } = await save({
      programs: [{ key: "p2", id: "p2", days: FOUR_DAYS }]
    });
    assert.match(String(weeksFollowed), /Week 1/);
    assert.equal(
      (await camp.setup(OPEN_SEASON)).weeks[0]?.startDate,
      "2026-07-07"
    );
    await undo(importId);
    assert.equal(
      (await camp.setup(OPEN_SEASON)).weeks[0]?.startDate,
      "2026-07-06"
    );
  });
});

describe("a setup that isn't what the screen sends", () => {
  const programs = (more: Fields): object => ({
    programs: [{ ...WHOLE.programs[0], ...more }]
  });
  const block = (more: Fields): object => ({
    timeBlocks: [{ ...WHOLE.timeBlocks[0], programKey: "p2", ...more }]
  });
  const REFUSED: readonly [string, object][] = [
    ["no name", programs({ name: "  " })],
    ["no such day", programs({ days: ["Someday"] })],
    ["days in words", programs({ days: "Monday" })],
    ["a key twice", { programs: [WHOLE.programs[0], WHOLE.programs[0]] }],
    [
      "a row changed twice",
      { activities: [1, 2].map((length) => ({ id: "a3", length })) }
    ],
    ["no length", { activities: [activity("X", { length: 0 })] }],
    ["too long", { activities: [activity("X", { length: 100 })] }],
    ["part of a block", { activities: [activity("X", { length: 1.5 })] }],
    ["a length in words", { activities: [activity("X", { length: "2" })] }],
    ["too few", { activities: [activity("X", { min: -1 })] }],
    ["too many", { activities: [activity("X", { max: 100 })] }],
    ["no group at once", { activities: [activity("X", { groupsAtOnce: 0 })] }],
    [
      "too many places",
      { locations: [{ key: "L", name: "X", groupsThatFit: 10_000 }] }
    ],
    ["an order too high", programs({ sortOrder: 10_000 })],
    [
      "an early day of none",
      { fixedActivities: [fixed("X", { earlyBlocks: 0 })] }
    ],
    ["times that run back", block({ start: "10:00", end: "09:00" })],
    ["no end", block({ end: null })],
    ["no clock", block({ start: "ten" })],
    ["past midnight", block({ end: "24:30" })],
    ["a place changed", { locations: [{ id: "loc0", name: "X" }] }],
    ["a set changed", { electiveSets: [{ id: "a0K5g00000Chug1", name: "X" }] }],
    ["an answer of nothing", { remember: [{ key: "k" }] }],
    ["a list of words", { activities: ["Swim"] }]
  ];
  for (const [why, plan] of REFUSED) {
    it(`saves none of it: ${why}`, () =>
      refused({ locations: WHOLE.locations, ...plan }, UNREADABLE));
  }

  it("says which time block ends at midnight", async () => {
    await refused(
      block({ name: "Night Hike", end: "24:00" }),
      "“Night Hike” ends at midnight, and a time block ends by 11:59 PM. Nothing was imported."
    );
    await refused(
      { timeBlocks: [{ id: "b5", start: "23:00", end: "24:00" }] },
      "A time block ends at midnight, and a time block ends by 11:59 PM. Nothing was imported."
    );
  });

  it("names nothing outside the season", async () => {
    for (const plan of [
      { activities: [activity("X", { locationKey: "elsewhere" })] },
      { activities: [activity("X", { locationKey: "g00" })] },
      { activities: [activity("X", { who: ["a0"] })] },
      { activities: [activity("X", { offWeeks: ["g00"] })] },
      { activities: [{ id: "elsewhere", length: 2 }] },
      { divisions: [{ key: "D", name: "X", programKey: null }] },
      lastWeek(ONE_DAY),
      lastWeek(grid([], ["", ""]), { weekId: "elsewhere" })
    ]) {
      await refused(plan, NOT_HERE);
    }
    await assert.rejects(
      send({ ...WHOLE, seasonId: "other", seen: (await review()).seen }),
      says(/^That season was not found/)
    );
  });

  it("saves nothing when a rule of the camp's refuses one row", () =>
    refused(
      {
        ...WHOLE,
        ...lastWeek(grid([], ["", ""])),
        locations: [...WHOLE.locations, { key: "L|Gym", name: "Gym" }]
      },
      /Gym/
    ));

  it("saves nothing once the setup, a schedule or an import isn't as it was read", async () => {
    const { seen } = await review();
    camp.keep([
      {
        kind: "schedules",
        id: "v1",
        row: {
          id: "v1",
          program: "p2",
          week: "w2",
          status: "Version",
          origin: "Generated",
          name: "Mine",
          revision: 1,
          option: null,
          notes: null,
          days: []
        }
      }
    ]);
    await assert.rejects(send({ ...WHOLE, seen }), says(CHANGED));
    const again = await review();
    await byHand("Location", "loc1", { Name: "Gym" }, { Name: "Big Gym" });
    await assert.rejects(send({ ...WHOLE, seen: again.seen }), says(CHANGED));
    await assert.rejects(send(WHOLE), says(CHANGED));
  });

  it("saves nothing over a change made while it was worked out", async () => {
    const { seen } = await review();
    const saving = send({ ...WHOLE, seen });
    const change = byHand(
      "Location",
      "loc1",
      { Name: "Gym" },
      { Name: "Big Gym" }
    );
    const [saved] = await Promise.allSettled([saving, change]);
    const names = (await camp.setup(OPEN_SEASON)).locations.map(
      ({ name }) => name
    );
    assert.ok(names.includes("Big Gym"));
    assert.equal(names.includes("Yak Yard"), saved.status === "fulfilled");
  });

  it("saves nothing over a change that got in just ahead of it", async (t) => {
    const { seen } = await review();
    const { subtle } = globalThis.crypto;
    const digest = subtle.digest.bind(subtle);
    // The camp is read, its stamp is being worked out, and just then someone saves.
    t.mock.method(
      subtle,
      "digest",
      async (...how: Parameters<typeof digest>) => {
        t.mock.restoreAll();
        const made = await digest(...how);
        await byHand("Location", "loc1", { Name: "Gym" }, { Name: "Big Gym" });
        return made;
      }
    );
    await assert.rejects(send({ ...WHOLE, seen }), says(CHANGED));
    const { locations } = await camp.setup(OPEN_SEASON);
    assert.ok(!locations.some(({ name }) => name === "Yak Yard"));
  });

  it("keeps none of it when the tab is full", async () => {
    storage = tab((_, text) => text.includes("Yak"));
    open(NOTHING_CHANGED);
    await refused(
      { activities: [activity(OLD)], ...lastWeek(ONE_DAY) },
      /^This browser didn't keep it/
    );
    assert.deepEqual(schedules(), []);
    assert.equal((await review()).lastImport, null);
  });
});

describe("last year's week", () => {
  it("is kept as a version, each cell naming its row, and goes with Undo", async () => {
    const plan = { activities: [activity(OLD)], ...lastWeek(ONE_DAY) };
    const { added, importId } = await save(plan);
    assert.deepEqual(added, { Activity: 1, Version: 1 });
    const [version, ...more] = schedules();
    assert.equal(more.length, 0);
    const yaks = named((await camp.setup(OPEN_SEASON)).activities, OLD);
    assert.deepEqual(
      [version?.program, version?.week, version?.status, version?.origin],
      ["p2", "w2", "Version", "Imported"]
    );
    assert.equal(version?.name, "Imported from last year.xlsx");
    assert.deepEqual(version.days, [
      {
        date: "2026-07-06",
        blocks: [
          { id: "b0", name: "Period 1", startTime: "08:00", endTime: "08:45" },
          { id: "b1", name: "Period 2", startTime: "09:00", endTime: "09:45" }
        ],
        groups: [
          { id: "g00", name: "Acorns" },
          { id: "g01", name: "Badgers" }
        ],
        items: [
          { kind: "A", id: yaks.id, name: OLD },
          { kind: "A", id: "a0", name: "Swim" }
        ],
        rows: ["1,^", "2,1"],
        locks: []
      }
    ]);
    // Saved versions says when it was saved, and no reason: a person didn't.
    const [known, ...others] = camp.kept("scheduleFacts");
    assert.equal(others.length, 0);
    assert.deepEqual(known, {
      id: version.id,
      savedAt: known?.savedAt,
      reason: null,
      publishedAt: null
    });
    assert.ok(Math.abs(Date.now() - Date.parse(known.savedAt ?? "")) < 60_000);
    open(NOTHING_CHANGED);
    // The week it brought in is its own, so it keeps nothing the import made.
    undid(await undo(importId), { removed: 1 });
    assert.deepEqual(schedules(), []);
    assert.deepEqual(camp.kept("scheduleFacts"), []);
  });

  it("isn't kept twice, unless a cell, its name or its week differs", async () => {
    const day = grid([["A", "a0", "Swim"]], ["1,", ","]);
    await save(lastWeek(day));
    const { added } = await save(lastWeek(day));
    assert.deepEqual(added, {});
    assert.equal(schedules().length, 1);
    await save(lastWeek(grid([["A", "a0", "Swim"]], [",1", ","])));
    await save(lastWeek(day, { name: "Imported from other.xlsx" }));
    assert.equal(schedules().length, 3);
  });

  it("comes in beside a copy of it that a person saved", async () => {
    await save(lastWeek(ONE_DAY_OF_SWIM));
    const [one] = schedules();
    assert.ok(one);
    camp.keep([
      { kind: "schedules", id: one.id, row: { ...one, origin: "Manual" } }
    ]);
    await save(lastWeek(ONE_DAY_OF_SWIM));
    assert.equal(schedules().length, 2);
  });

  it("has its name cut as long as a version's may be", async () => {
    await save(lastWeek(grid([], ["", ""]), { name: "x".repeat(90) }));
    assert.equal(schedules()[0]?.name, "x".repeat(80));
  });

  it("is refused, and nothing kept, with a time block or a group in it twice (INGEST-4.20)", async () => {
    const day = {
      b: [
        ["b0", "Period 1", "08:00", "08:45"],
        ["b1", "Period 2", "09:00", "09:45"]
      ],
      g: [
        ["g00", "Acorns"],
        ["g01", "Badgers"]
      ],
      i: [["A", "a0", "Swim"]],
      r: ["1,", ",1"]
    };
    const [[firstBlock], [firstGroup]] = [day.b, day.g];
    for (const twice of [
      { ...day, b: [firstBlock, firstBlock] },
      // The same one again, though it has another name and time.
      { ...day, b: [firstBlock, ["b0", "Early", "08:00", "08:20"]] },
      { ...day, g: [firstGroup, firstGroup] },
      { ...day, g: [firstGroup, ["g00", "Oaks"]] }
    ]) {
      await refused(
        lastWeek(twice),
        "This schedule can't be saved as it is here. Reload the page."
      );
      assert.deepEqual(schedules(), []);
    }
    await save(lastWeek(day));
    assert.equal(schedules().length, 1);
  });

  it("is refused when it isn't a week", async () => {
    for (const day of [
      grid([["Z", "a0", "Swim"]], ["1,", ","]),
      grid([], ["one", ""]),
      { ...grid([], []), b: "all" },
      { ...grid([], []), g: [["", "No one"]] },
      { ...grid([], []), b: ["b0"] }
    ]) {
      await refused(lastWeek(day), UNREADABLE);
    }
    await refused(lastWeek(ONE_DAY_OF_SWIM, { weekKey: "w2" }), UNREADABLE);
    assert.deepEqual(schedules(), []);
  });

  it("that a person has named stays, with what it uses", async () => {
    const { importId } = await save({
      activities: [activity(OLD)],
      ...lastWeek(ONE_DAY)
    });
    const [version] = schedules();
    assert.ok(version);
    camp.keep([
      {
        kind: "schedules",
        id: version.id,
        row: { ...version, name: "Our best week" }
      }
    ]);
    undid(await undo(importId), {
      keptEdited: ["Our best week"],
      keptInUse: [OLD]
    });
    assert.equal(schedules().length, 1);
  });
});

describe("the same camp's files a second time", () => {
  const first = async (more: object = {}): Promise<string> => {
    await save({
      activities: [activity(OLD, { who: ["div1"] })],
      fixedActivities: [
        fixed("Snack", { programKey: "p2", blockKey: "b1", key: "F" })
      ],
      ...more
    });
    return named((await camp.setup(OPEN_SEASON)).activities, OLD).id;
  };

  it("knows what earlier imports brought in and no one has changed", async () => {
    assert.deepEqual(await standing(), {
      untouched: [],
      inUse: {},
      versionUses: {}
    });
    const id = await first();
    const snack = named(
      (await camp.setup(OPEN_SEASON)).fixedActivities,
      "Snack"
    ).id;
    const ids = async (): Promise<string[]> =>
      [...(await standing()).untouched].sort();
    assert.deepEqual(await ids(), [id, snack].sort());
    open(NOTHING_CHANGED);
    assert.deepEqual(await ids(), [id, snack].sort());
    // Another import's change to it is still an import's.
    const { importId } = await save({ activities: [{ id, length: 2 }] });
    assert.deepEqual(await ids(), [id, snack].sort());
    // Put back by a person's Undo, it is the person's.
    await undo(importId);
    assert.deepEqual(await ids(), [snack]);
  });

  it("counts a change to anything it holds as the person's own", async () => {
    const id = await first();
    const isUntouched = async (): Promise<boolean> =>
      (await standing()).untouched.includes(id);
    assert.ok(await isUntouched());
    await byHand(
      "Activity",
      id,
      { Priority__c: "Low" },
      { Priority__c: "High" }
    );
    assert.equal(await isUntouched(), false);
    // A later import that changes it doesn't make it the import's again.
    await save({ activities: [{ id, length: 2 }] });
    assert.equal(await isUntouched(), false);
  });

  it("counts who it is for as the person's own, once changed", async () => {
    const id = await first();
    const now = await camp.setup(OPEN_SEASON);
    const [row] = now.eligibilities.filter((one) => one.activity === id);
    assert.ok(row);
    await camp.changeSetup(
      () => ({
        rows: [{ do: "delete", kind: "eligibilities", id: row.id }]
      }),
      { of: OPEN_SEASON }
    );
    assert.equal((await standing()).untouched.includes(id), false);
  });

  it("says what still uses one, by the first reason there is", async () => {
    const id = await first();
    const reason = async (): Promise<string | undefined> =>
      (await standing()).inUse[id];
    assert.equal(await reason(), undefined);
    await camp.changeSetup(
      () => ({
        rows: [
          {
            do: "add",
            kind: "offerings",
            row: {
              id: "of9",
              electiveSet: "a0K5g00000Chug1",
              activity: id,
              seats: null,
              noSeatLimit: false,
              minimumToRun: null,
              proposed: true
            }
          }
        ]
      }),
      { of: OPEN_SEASON }
    );
    assert.equal(await reason(), "Yaks is in Chugim's choices");
    await byHand("Activity", "a3", { RainPlan__c: null }, { RainPlan__c: id });
    assert.equal(await reason(), "Yaks is Dance's rain plan");
  });

  it("says a schedule that uses one, but an import's own week apart", async () => {
    const id = await first(lastWeek(ONE_DAY));
    const [version] = schedules();
    assert.ok(version);
    const { inUse, versionUses } = await standing();
    assert.deepEqual(inUse, {});
    assert.deepEqual(versionUses, {
      [id]: [
        {
          scheduleId: version.id,
          dayId: `${version.id}|2026-07-06`,
          programId: "p2",
          weekId: "w2",
          name: "Imported from last year.xlsx"
        }
      ]
    });
    camp.keep([
      {
        kind: "schedules",
        id: "mine",
        row: { ...version, id: "mine", origin: "Manual", name: "Mine" }
      }
    ]);
    assert.deepEqual((await standing()).inUse, { [id]: "Yaks is on Mine" });
  });

  it("leaves out an update made unasked to what a person changed since", async () => {
    const id = await first();
    const update = { id, name: OLD, length: 2, auto: true };
    const { leftAsIs, changed } = await save({ activities: [update] });
    assert.deepEqual([leftAsIs, changed], [[], { Activity: 1 }]);
    await byHand(
      "Activity",
      id,
      { Priority__c: "Low" },
      { Priority__c: "High" }
    );
    const again = await save({
      activities: [
        { ...update, length: 3 },
        { id: "a3", length: 2, name: "Not the import's", auto: true }
      ],
      locations: WHOLE.locations
    });
    assert.deepEqual(again.leftAsIs, [OLD, "Not the import's"]);
    assert.deepEqual([again.added, again.changed], [{ Location: 1 }, {}]);
    // Chosen by the person, it is changed whoever changed it last.
    const chosen = await save({ activities: [{ id, length: 3 }] });
    assert.deepEqual([chosen.leftAsIs, chosen.changed], [[], { Activity: 1 }]);
  });

  it("takes out what the person chose, with its cells in the week it brings in again", async () => {
    const id = await first(lastWeek(ONE_DAY));
    const before = JSON.stringify([await setup(), schedules()]);
    const { removed, importId } = await save({
      removals: [{ id, name: OLD }],
      ...lastWeek(grid([["A", "a0", "Swim"]], ["1,", ","]))
    });
    assert.deepEqual(removed, { Activity: 1 });
    const now = await camp.setup(OPEN_SEASON);
    assert.ok(!now.activities.some((one) => one.id === id));
    assert.ok(!now.eligibilities.some((one) => one.activity === id));
    const [old] = schedules();
    assert.deepEqual(
      [old?.days[0]?.items, old?.days[0]?.rows],
      [[{ kind: "A", id: "a0", name: "Swim" }], [",", "1,"]]
    );
    assert.deepEqual((await standing()).untouched.includes(id), false);
    open(NOTHING_CHANGED);
    undid(await undo(importId), { restored: 2 });
    assert.equal(JSON.stringify([await setup(), schedules()]), before);
  });

  it("brings one taken out back with a rain plan that was made outdoors since", async () => {
    const id = await first(lastWeek(ONE_DAY));
    const { removed, importId } = await save({
      activities: [activity("Tea Party")],
      removals: [{ id, name: OLD }],
      ...lastWeek(grid([["A", "a0", "Swim"]], ["1,", ","]))
    });
    assert.deepEqual(removed, { Activity: 1 });
    const [taken] = camp
      .kept("imports")
      .flatMap(({ changed }) => changed.filter(({ what }) => what === "out"));
    assert.ok(taken?.what === "out");
    // As an import that had given it a rain plan would have kept it.
    camp.keep(
      camp.kept("imports").map((one) => ({
        kind: "imports",
        id: one.id,
        row: {
          ...one,
          changed: one.changed.map((change) =>
            change.what === "out"
              ? { ...change, row: { ...change.row, rainPlan: "a3" } }
              : change
          )
        }
      }))
    );
    await byHand("Activity", "a3", { Outdoor__c: false }, { Outdoor__c: true });
    const { gone } = await undo(importId);
    assert.deepEqual(gone, []);
    assert.equal(
      named((await camp.setup(OPEN_SEASON)).activities, OLD).rainPlan,
      "a3"
    );
  });

  it("leaves a week as it is, and names it, when it was changed or deleted since", async () => {
    const id = await first(lastWeek(ONE_DAY));
    const remove = async (): Promise<string> =>
      (
        await save({
          removals: [{ id, name: OLD }],
          ...lastWeek(grid([["A", "a0", "Swim"]], ["1,", ","]))
        })
      ).importId;
    const importId = await remove();
    const [old] = schedules();
    assert.ok(old);
    const [day] = old.days;
    assert.ok(day);
    const kept = JSON.stringify(camp.kept("imports"));
    camp.keep([
      {
        kind: "schedules",
        id: old.id,
        row: { ...old, days: [{ ...day, rows: ["1,", "1,"] }] }
      }
    ]);
    undid(await undo(importId), {
      restored: 1,
      keptEdited: ["Imported from last year.xlsx"]
    });
    assert.ok(kept.includes("cells"));
    storage = tab();
    open(NOTHING_CHANGED);
    const other = await first(lastWeek(ONE_DAY));
    const { importId: later } = await save({
      removals: [{ id: other, name: OLD }],
      ...lastWeek(grid([], [",", ","]))
    });
    camp.keep([
      { kind: "schedules", id: String(schedules()[0]?.id), row: null }
    ]);
    undid(await undo(later), {
      restored: 1,
      gone: ["Imported from last year.xlsx"]
    });
  });

  it("takes out nothing that is a person's, or that something uses", async () => {
    const id = await first(lastWeek(ONE_DAY));
    const removal = { removals: [{ id, name: OLD }] };
    await refused(
      { removals: [{ id: "a3", name: "Swim Lessons" }] },
      "Swim Lessons was made or changed by hand, so this import does not remove it. Nothing was saved."
    );
    await refused(
      { removals: [{}] },
      "An item was made or changed by hand, so this import does not remove it. Nothing was saved."
    );
    // Its week isn't brought in again, so its cells there are a use.
    await refused(
      removal,
      "Yaks is on Imported from last year.xlsx, so it can't be removed. Nothing was saved."
    );
    await byHand("Activity", "a3", { RainPlan__c: null }, { RainPlan__c: id });
    await refused(
      { ...removal, ...lastWeek(grid([], [",", ","])) },
      "Yaks is Dance's rain plan, so it can't be removed. Nothing was saved."
    );
  });

  it("won't take out what is off in a week, or in the week it brings in now", async () => {
    await save({
      activities: [activity("Kites", { offWeeks: ["w2"] }), activity("Chess")]
    });
    const { activities } = await camp.setup(OPEN_SEASON);
    const { id: kites } = named(activities, "Kites");
    await refused(
      { removals: [{ id: kites, name: "Kites" }] },
      "Kites is off in Week 1, so it can't be removed. Nothing was saved."
    );
    const { id } = named(activities, "Chess");
    await refused(
      {
        removals: [{ id, name: "Chess" }],
        ...lastWeek(grid([["A", id, "Chess"]], ["1,", ","]))
      },
      "Chess is on Imported from last year.xlsx, so it can't be removed. Nothing was saved."
    );
  });

  it("puts one back without who it was for, once that is gone", async () => {
    await save({
      divisions: [
        { key: "D|Owls", id: null, programKey: "p2", name: "Owls" },
        { key: "D|Elks", id: null, programKey: "p2", name: "Elks" }
      ],
      activities: [activity(OLD, { who: ["D|Owls", "D|Elks"] })]
    });
    const { activities, divisions } = await camp.setup(OPEN_SEASON);
    const { id } = named(activities, OLD);
    const { importId } = await save({ removals: [{ id, name: OLD }] });
    await ask("SeasonSetupController.deleteRecord", {
      recordId: named(divisions, "Owls").id
    });
    undid(await undo(importId), { restored: 1 });
    assert.deepEqual(
      (await camp.setup(OPEN_SEASON)).eligibilities
        .filter((one) => one.activity === id)
        .map(({ division }) => division),
      [named(divisions, "Elks").id]
    );
  });

  it("won't take out what a built week uses", async () => {
    const id = await first();
    const WEEK = { programId: "p2", weekId: "w2" };
    const { revision } = (await ask(
      "GeneratedScheduleController.getInputs",
      WEEK
    )) as { revision: string };
    const { days, notes } = generated(await hereIn(camp).opened(), 1);
    await ask("GeneratedScheduleController.saveWeek", {
      request: {
        ...WEEK,
        revision,
        scheduleId: null,
        action: "Generate",
        option: 1,
        days: days.map(({ date, ...day }) => ({ ...day, dateValue: date })),
        engineNotes: JSON.stringify(notes)
      }
    });
    await refused(
      { removals: [{ id, name: OLD }] },
      "Yaks is on Generated Schedule, so it can't be removed. Nothing was saved."
    );
  });
});

describe("what is left for later", () => {
  const OPEN = [
    { key: "kind|Lunch", title: "What is Lunch?" },
    { key: "kind|Nap", title: "What is Nap?" }
  ];
  const FILES = JSON.stringify([{ name: "last year.xlsx", sheets: [] }]);
  const files = (importId: unknown): Promise<unknown> =>
    ask("ImportController.getOpenFiles", { importId });
  const ANSWERED =
    "Those questions were answered or undone since. Open Import Last Year again from Roots.";

  it("keeps the questions and the files as read, until another import or Undo", async () => {
    const { importId, openNotKept } = await save({
      locations: WHOLE.locations,
      open: OPEN,
      fileData: FILES
    });
    assert.equal(openNotKept, 0);
    open(NOTHING_CHANGED);
    const { lastImport } = await review();
    assert.deepEqual(JSON.parse(String(lastImport?.["Open__c"])), OPEN);
    assert.equal(await files(importId), FILES);
    await assert.rejects(files("other"), says(ANSWERED));
    await undo(importId);
    await assert.rejects(files(importId), says(ANSWERED));
    assert.deepEqual(camp.kept("importFiles"), []);
    const again = await save({ open: OPEN, fileData: FILES });
    await ask("ImportController.saveList", {
      plan: JSON.stringify({
        seasonId: "season",
        seen: (
          (await ask("ImportController.getSetupToReview", {
            seasonId: "season",
            campId: "camp"
          })) as Read
        ).seen,
        records: [{ kind: "Location", key: "L", fields: { Name: "Pitch" } }]
      })
    });
    await assert.rejects(files(again.importId), says(ANSWERED));
    assert.deepEqual(camp.kept("importFiles"), []);
  });

  it("keeps no files when nothing is open, and says when they can't be read", async () => {
    const done = await save({ fileData: FILES });
    assert.deepEqual(camp.kept("importFiles"), []);
    assert.equal((await review()).lastImport?.["Open__c"], undefined);
    await assert.rejects(files(done.importId), says(ANSWERED));
    const { importId } = await save({ open: OPEN });
    await assert.rejects(
      files(importId),
      says(
        "The files of that import can't be read. Import them again from Roots."
      )
    );
  });

  it("keeps as many questions as fit, and says how many didn't", async () => {
    const long = Array.from({ length: 3 }, (_, i) => ({
      key: String(i),
      title: "x".repeat(60_000)
    }));
    const { openNotKept } = await save({ open: long });
    assert.equal(openNotKept, 1);
    const text = String((await review()).lastImport?.["Open__c"]);
    assert.equal((JSON.parse(text) as unknown[]).length, 2);
    assert.ok(text.length <= 131_072);
  });

  it("keeps questions up to the last letter there is room for", async () => {
    const MOST = 131_072;
    const two = (length: number): object[] => {
      const start = [
        { key: "a", title: "" },
        { key: "b", title: "x" }
      ];
      const title = "x".repeat(length - JSON.stringify(start).length);
      return [{ key: "a", title }, start[1] ?? {}];
    };
    assert.equal((await save({ open: two(MOST) })).openNotKept, 0);
    assert.equal((await save({ open: two(MOST + 1) })).openNotKept, 1);
  });

  it("remembers the answers, and forgets the one left out", async () => {
    const answers = async (): Promise<unknown[]> =>
      (
        (await ask("ImportController.getAnswers", {
          campId: "camp"
        })) as { key: string; answer: string }[]
      ).map(({ key, answer }) => [key, answer]);
    await save({ remember: [{ key: "kind|Lunch", answer: "fixed" }] });
    assert.deepEqual(await answers(), [["kind|Lunch", "fixed"]]);
    await save({ forget: ["kind|Lunch"] });
    assert.deepEqual(await answers(), []);
  });

  it("marks what it guessed of what it made, for a person to look at", async () => {
    await save({
      ...WHOLE,
      guessed: [
        { key: YAK_RIDE, fields: ["often", "who", "invented"] },
        { key: "L|Yard", fields: ["fits"] },
        { key: "G|Barn", fields: ["division"] },
        // The camp's own, and nothing at all.
        { key: "a0", fields: ["often"] },
        { key: null, fields: ["often"] }
      ]
    });
    const now = await camp.setup(OPEN_SEASON);
    const ride = named(now.activities, "Yak Ride").id;
    const yard = named(now.locations, "Yak Yard").id;
    const barn = named(now.groups, "Barn Owls").id;
    const kept = camp
      .kept("learned")
      .map(({ guess, answer }) => [guess, answer]);
    assert.deepEqual(kept, [
      [`${ride}|often`, "1-3"],
      [`${ride}|who`, "day camp/acorns|evening camp/owls"],
      [`${yard}|fits`, "2"],
      [`${barn}|division`, "Owls"]
    ]);
    const questions = camp.kept("learned").map(({ question }) => question);
    assert.equal(
      questions[3],
      `guessed|season|Group|Evening Camp|Barn Owls|division|${barn}`
    );
  });

  it("remembers a guess that a group is in no division as none, not as its holder's name (DIV-1.1)", async () => {
    await save({
      divisions: [
        {
          key: "D|Loner",
          id: null,
          programKey: "p2",
          name: "Loner",
          noDivision: true
        }
      ],
      groups: [{ key: "G|L", id: null, divisionKey: "D|Loner", name: "Loner" }],
      guessed: [{ key: "G|L", fields: ["division"] }]
    });
    assert.deepEqual(
      camp.kept("learned").map(({ answer }) => answer),
      [""]
    );
  });

  it("says when it is too big to be undone", () =>
    refused(
      {
        locations: Array.from({ length: 9000 }, (_, i) => ({
          key: `L${String(i)}`,
          name: `P${String(i)}`,
          groupsThatFit: 1
        }))
      },
      "This import is too big to be undone later, so nothing was saved. Import its weeks a few at a time."
    ));
});
