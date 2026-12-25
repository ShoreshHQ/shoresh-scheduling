/**
 * Lists brought in on the setup screens, their Undo and the answers they leave (app/door/imports.ts),
 * asked as today's screens ask it, over the medium made-up camp. The rules are the Apex tests' of the
 * same calls (ImportListSavesTest, ImportUndoTest, ImportUndoBuiltWeeksTest); the sentences are the
 * ones Salesforce says, stated here by hand.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/camp.ts";
import { answerRow, keptAnswer } from "../app/door/learned-book.ts";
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

const CAMP = campWithTimes("medium");
const MEDIUM = fileOf(CAMP);
let camp: CampInTab;
let storage: Storage;

interface Sent {
  readonly kind: string;
  readonly key?: string;
  readonly id?: string;
  readonly fields?: Fields;
  readonly refs?: Fields;
  readonly who?: readonly string[];
  readonly seen?: { readonly fields?: Fields; readonly refs?: Fields };
  readonly remove?: boolean;
}
const review = async (): Promise<Read> =>
  (await ask("ImportController.getSetupToReview", {
    seasonId: "season",
    campId: "camp"
  })) as Read;
const sendPlan = async (plan: object): Promise<Saved> =>
  (await ask("ImportController.saveList", {
    plan: JSON.stringify({ seasonId: "season", ...plan })
  })) as Saved;
const save = async (
  records: readonly Sent[],
  more: object = {}
): Promise<Saved> =>
  sendPlan({
    seen: (await review()).seen,
    files: "list.csv",
    records,
    ...more
  });
const place = (name: string, more: Partial<Sent> = {}): Sent => ({
  kind: "Location",
  key: `Location:${name}`,
  fields: { Name: name, GroupsThatFit__c: 2 },
  ...more
});
const activity = (name: string, more: Partial<Sent> = {}): Sent => ({
  kind: "Activity",
  key: `Activity:${name}`,
  fields: { Name: name, Length__c: 1 },
  ...more
});
/** A saved version of Week 1 with one cell, as Publish or a person kept it. */
const keepVersion = (
  id: string,
  {
    program = "p2",
    date,
    block = { id: "b0", name: "Period 1" },
    group = { id: "g00", name: "Acorns" },
    items = [{ kind: "A", id: "a5", name: "Woodshop" }],
    rows = ["1"]
  }: {
    readonly program?: string;
    readonly date: string;
    readonly block?: { readonly id: string; readonly name: string };
    readonly group?: { readonly id: string; readonly name: string };
    readonly items?: readonly {
      readonly kind: "A" | "E";
      readonly id: string;
      readonly name: string;
    }[];
    readonly rows?: readonly string[];
  }
): void => {
  camp.keep([
    {
      kind: "schedules",
      id,
      row: {
        id,
        program,
        week: "w2",
        status: "Version",
        origin: "Generated",
        name: "Mine",
        revision: 1,
        option: null,
        notes: null,
        days: [
          {
            date,
            blocks: [{ ...block, startTime: "08:00", endTime: "08:45" }],
            groups: [group],
            items,
            rows,
            locks: []
          }
        ]
      }
    }
  ]);
};
/** Generates Week 1, as its button does. */
const generateWeek = async (): Promise<void> => {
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
};
const UNREADABLE = "The import could not be read. Start it again.";
const NOT_HERE =
  "The import refers to something that is not in this season. Start it again.";
const CHANGED =
  "Changed by someone else since you opened the file: the review now shows the setup as it is. Look it over and save again.";

const opened = (): void => {
  camp = campInThisTab(MEDIUM, storage);
  answerWith(doorOver(camp));
};
interface SetupInFile {
  readonly season: { endDate: string };
  weeks: { id: string }[];
  weekExceptions: object[];
}
/** The same camp, its file changed first. */
const openedWith = (change: (setup: SetupInFile) => void): void => {
  const file = JSON.parse(
    decodeURIComponent(MEDIUM.slice(MEDIUM.indexOf(",") + 1))
  ) as { camp: { seasons: { setup: SetupInFile }[]; schedules: object[] } };
  const [season] = file.camp.seasons;
  assert.ok(season);
  change(season.setup);
  file.camp.schedules = [];
  camp = campInThisTab(
    `data:application/json,${encodeURIComponent(JSON.stringify(file))}`,
    storage
  );
  answerWith(doorOver(camp));
};
const twoWeeks = (): void => {
  openedWith((setup) => {
    setup.season.endDate = "2026-07-17";
    setup.weeks.push({
      ...setup.weeks[0],
      ...{
        id: "w3",
        name: "Week 2",
        startDate: "2026-07-13",
        endDate: "2026-07-17"
      }
    });
  });
};
const noWeeks = (): void => {
  openedWith((setup) => {
    setup.weeks = [];
    setup.weekExceptions = [];
  });
};
beforeEach(() => {
  storage = tab();
  opened();
});

describe("a list saved", () => {
  it("adds a place with its new type, and is the season's last import", async () => {
    const saved = await save([
      {
        kind: "LocationType",
        key: "LocationType:Field",
        fields: { Name: "Field" }
      },
      place("Ball Field", {
        fields: { Name: "Ball Field", GroupsThatFit__c: 3, Area__c: "  " },
        refs: { LocationType__c: "LocationType:Field" }
      })
    ]);
    assert.deepEqual(saved.added, { LocationType: 1, Location: 1 });
    assert.deepEqual(saved.changed, {});
    const { locations } = await camp.setup(OPEN_SEASON);
    const { groupsThatFit, area } = named(locations, "Ball Field");
    assert.deepEqual([groupsThatFit, area], [3, null]);
    const [type] = camp.kept("locationTypes");
    assert.equal(type?.name, "Field");
    assert.equal(
      camp.kept("setupMore").find(({ locationType }) => locationType !== null)
        ?.locationType,
      type.id
    );
    opened();
    const { lastImport } = await review();
    assert.equal(lastImport?.["Id"], saved.importId);
    assert.equal(lastImport["Files__c"], "list.csv");
  });

  it("adds activities with who can do them, and a rain plan further down the same list", async () => {
    const saved = await save([
      activity("Kayaking", {
        refs: { RainPlan__c: "Activity:Chess", Location__c: "loc1" },
        who: ["div1", "g05", "g05"]
      }),
      activity("Chess")
    ]);
    assert.deepEqual(saved.added, { Activity: 2 });
    const { activities, eligibilities } = await camp.setup(OPEN_SEASON);
    const canoeing = named(activities, "Kayaking");
    assert.equal(canoeing.rainPlan, named(activities, "Chess").id);
    assert.equal(canoeing.location, "loc1");
    assert.deepEqual(
      eligibilities
        .filter((one) => one.activity === canoeing.id)
        .map(({ division, group }) => division ?? group)
        .sort(),
      ["div1", "g05"]
    );
    undid(await undo(saved.importId), { removed: 2 });
  });

  it("puts back all it did, whatever it did", async () => {
    const before = await setup();
    const [off] = CAMP.offTimes;
    const mark = CAMP.weekExceptions.find((one) => one.activity !== null);
    assert.ok(off && mark);
    const swim = CAMP.activities.find(({ id }) => id === "a0");
    const block = CAMP.timeBlocks[0];
    assert.ok(swim && block);
    const saved = await save([
      {
        kind: "Location",
        id: "loc1",
        fields: { Notes__c: "Ask first" },
        seen: { fields: { Notes__c: null } }
      },
      { kind: "StaffMember", key: "s", fields: { Name: "Coach New" } },
      {
        kind: "Division",
        key: "Division:p2:Teens",
        fields: { Name: "Teens" },
        refs: { Program__c: "p2" }
      },
      {
        kind: "Division",
        key: "NoDivision:p2:CIT",
        fields: { Name: "CIT", NoDivision__c: true },
        refs: { Program__c: "p2" }
      },
      {
        kind: "Group",
        key: "Group:CIT",
        fields: { Name: "CIT" },
        refs: { Division__c: "NoDivision:p2:CIT" }
      },
      {
        kind: "Group",
        id: "g00",
        refs: { Division__c: "Division:p2:Teens" },
        seen: { refs: { Division__c: "div1" } }
      },
      {
        kind: "TimeBlock",
        key: "t",
        fields: { Name: "", StartTime__c: "16:00", EndTime__c: "16:45" },
        refs: { Program__c: "p2" }
      },
      {
        kind: "TimeBlock",
        id: "b0",
        fields: { EndTime__c: "08:50" },
        seen: { fields: { EndTime__c: (8 * 60 + 45) * 60_000 } }
      },
      {
        kind: "Activity",
        id: "a0",
        fields: { Outdoor__c: false },
        refs: { RainPlan__c: null },
        who: ["div2"],
        seen: { fields: { Outdoor__c: true }, refs: { RainPlan__c: "a3" } }
      },
      {
        kind: "FixedActivity",
        key: "f",
        fields: { Name: "Snack" },
        refs: { Program__c: "p2", TimeBlock__c: "b0", Location__c: null }
      },
      {
        kind: "FixedActivity",
        id: "fix1",
        refs: { TimeBlock__c: "t" },
        seen: { refs: { TimeBlock__c: "b4" } }
      },
      {
        kind: "RecurringActivity",
        id: "rec1",
        fields: { Monday__c: true },
        who: ["g05"],
        seen: { fields: { Monday__c: false } }
      },
      { kind: "ElectiveSet", key: "e", fields: { Name: "Hobbies" } },
      {
        kind: "Offering",
        key: "o",
        fields: { Seats__c: 5 },
        refs: { ElectiveSet__c: "e", Activity__c: "a2" }
      },
      {
        kind: "WeekException",
        key: "w",
        refs: { Week__c: "w2", Location__c: "loc1" }
      },
      { kind: "WeekException", id: mark.id, remove: true },
      {
        kind: "ActivityOffTime",
        key: "x",
        fields: { Day__c: "Tuesday" },
        refs: { Activity__c: "a2", TimeBlock__c: "b1" }
      },
      { kind: "ActivityOffTime", id: off.id, remove: true }
    ]);
    assert.deepEqual(saved.added, {
      StaffMember: 1,
      Division: 2,
      Group: 1,
      TimeBlock: 1,
      FixedActivity: 1,
      ElectiveSet: 1,
      Offering: 1,
      WeekException: 1
    });
    assert.deepEqual(saved.changed, {
      Location: 1,
      Group: 1,
      TimeBlock: 1,
      Activity: 3,
      FixedActivity: 1,
      RecurringActivity: 1
    });
    assert.deepEqual(saved.removed, { ActivityOffTime: 1 });
    const { timeBlocks, fixedActivities } = await camp.setup(OPEN_SEASON);
    const late = named(timeBlocks, "4:00 PM – 4:45 PM");
    assert.equal(late.partOfDay, "Afternoon");
    assert.equal(named(fixedActivities, "Lunch").lastTimeBlock, late.id);
    opened();
    undid(await undo(saved.importId), { removed: 9, restored: 10 });
    // Who rows are made again, so they are compared by who they name.
    const plain = (all: unknown): unknown =>
      JSON.parse(
        JSON.stringify(all).replaceAll(
          /[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/g,
          "new"
        )
      );
    const noIds = (all: unknown): string =>
      JSON.stringify(plain(all), (key, value: unknown) =>
        (key.startsWith("Eligibilities") ||
          key.startsWith("Coverages") ||
          key.startsWith("ActivityEligib")) &&
        Array.isArray(value)
          ? (value as Fields[])
              .map((one) => JSON.stringify({ ...one, Id: null }))
              .sort()
          : value
      );
    assert.equal(noIds(await setup()), noIds(before));
    assert.equal((await review()).lastImport, null);
  });

  it("puts a group back into no division in a holder of its own", async () => {
    const { importId: first } = await save([
      {
        kind: "Division",
        key: "h",
        fields: { Name: "CIT", NoDivision__c: true },
        refs: { Program__c: "p2" }
      },
      {
        kind: "Group",
        key: "c",
        fields: { Name: "CIT" },
        refs: { Division__c: "h" }
      }
    ]);
    const cit = named((await camp.setup(OPEN_SEASON)).groups, "CIT");
    const { importId } = await save([
      {
        kind: "Group",
        id: cit.id,
        refs: { Division__c: "div1" },
        seen: { refs: { Division__c: cit.division } }
      }
    ]);
    assert.ok(
      !(await camp.setup(OPEN_SEASON)).divisions.some(
        ({ noDivision }) => noDivision
      )
    );
    undid(await undo(importId), { restored: 1 });
    const { groups, divisions } = await camp.setup(OPEN_SEASON);
    const holder = divisions.find(
      ({ id }) => id === named(groups, "CIT").division
    );
    assert.deepEqual(
      [holder?.noDivision, holder?.name, holder?.program],
      [true, "CIT", "p2"]
    );
    await assert.rejects(
      undo(first),
      says("Only the last import can be undone.")
    );
  });

  it("works in the small camp too", async () => {
    camp = campInThisTab(fileOf(campWithTimes("small")), storage);
    answerWith(doorOver(camp));
    const before = await setup();
    const { importId } = await save([
      place("Pitch", { key: "p" }),
      activity("Cricket", { refs: { Location__c: "p" }, who: ["div2"] })
    ]);
    undid(await undo(importId), { removed: 2 });
    assert.deepEqual(await setup(), before);
  });

  it("takes a time block's part of day as the file has it, and works it out when it has none", async () => {
    const block = (Name: string, more: Fields): Sent => ({
      kind: "TimeBlock",
      key: Name,
      fields: { Name, StartTime__c: "16:00", EndTime__c: "16:45", ...more },
      refs: { Program__c: "p2" }
    });
    await save([block("One", { PartOfDay__c: "Morning" }), block("Two", {})]);
    const { timeBlocks } = await camp.setup(OPEN_SEASON);
    assert.equal(named(timeBlocks, "One").partOfDay, "Morning");
    assert.equal(named(timeBlocks, "Two").partOfDay, "Afternoon");
  });

  it("adds no second mark for a week an item is off already, and one for another week", async () => {
    twoWeeks();
    const off = (week: string): Sent => ({
      kind: "WeekException",
      key: `WeekException:g06:${week}`,
      refs: { Week__c: week, Group__c: "g06" }
    });
    const { added, importId } = await save([off("w2"), off("w3")]);
    assert.deepEqual(added, { WeekException: 1 });
    undid(await undo(importId), { removed: 1 });
    assert.equal(
      (await camp.setup(OPEN_SEASON)).weekExceptions.length,
      CAMP.weekExceptions.length
    );
  });

  it("moves the weeks with a program's new days, and Undo puts both back", async () => {
    const { weeks: before } = await camp.setup(OPEN_SEASON);
    const { weeksFollowed, changed, importId } = await save([
      {
        kind: "Program",
        id: "p2",
        fields: { Monday__c: false },
        seen: { fields: { Monday__c: true } }
      }
    ]);
    assert.equal(weeksFollowed, "Week 1 now runs Tuesday to Friday.");
    assert.deepEqual(changed, { Program: 1, Week: 1 });
    assert.equal(
      (await camp.setup(OPEN_SEASON)).weeks[0]?.startDate,
      "2026-07-07"
    );
    undid(await undo(importId), { restored: 2 });
    assert.deepEqual((await camp.setup(OPEN_SEASON)).weeks, before);
  });

  it("leaves the weeks, and says so, when a schedule or a saved version has a day they would lose", async () => {
    const LEFT =
      "The Sessions were left as they are: Week 1 has a schedule on a day it would no longer have. Change them on Sessions.";
    const { weeks: before } = await camp.setup(OPEN_SEASON);
    const noMonday: Sent = {
      kind: "Program",
      id: "p2",
      fields: { Monday__c: false },
      seen: { fields: { Monday__c: true } }
    };
    keepVersion("v1", { date: "2026-07-06" });
    const { weeksFollowed, changed, importId } = await save([noMonday]);
    assert.equal(weeksFollowed, LEFT);
    assert.deepEqual(changed, { Program: 1 });
    assert.deepEqual((await camp.setup(OPEN_SEASON)).weeks, before);
    undid(await undo(importId), { restored: 1 });
    assert.deepEqual((await camp.setup(OPEN_SEASON)).weeks, before);
    camp.keep([{ kind: "schedules", id: "v1", row: null }]);
    await generateWeek();
    assert.equal((await save([noMonday])).weeksFollowed, LEFT);
    assert.deepEqual((await camp.setup(OPEN_SEASON)).weeks, before);
  });
});

describe("a list is refused whole, and nothing of it is kept", () => {
  const refused = async (
    work: Promise<unknown>,
    sentence: string | RegExp
  ): Promise<void> => {
    await assert.rejects(work, says(sentence));
    const { lastImport } = await review();
    assert.equal(lastImport, null);
    assert.ok(!JSON.stringify(await setup()).includes("Brand New"));
    assert.deepEqual(camp.kept("learned"), []);
  };
  const good = place("Brand New");
  const answers = { remember: [{ key: "similar|a", answer: "b" }] };
  const swim = (more: Partial<Sent>): Sent => ({
    kind: "Activity",
    id: "a0",
    ...more
  });

  it("when the plan is nothing a screen sends", async () => {
    for (const plan of ["", "[]", "{", "null", 5]) {
      await refused(ask("ImportController.saveList", { plan }), UNREADABLE);
    }
    const { seen } = await review();
    for (const records of [
      [5],
      [{ kind: "Season", id: "season", fields: { Name: "X" } }],
      [{ kind: "Week", key: "w", fields: { Name: "X" } }],
      [{ kind: "constructor" }],
      [{ kind: "Location", key: "x", fields: { Name: 5 } }],
      [
        {
          kind: "Location",
          key: "x",
          fields: { Name: "X", GroupsThatFit__c: "2" }
        }
      ],
      [{ kind: "Location", key: "x", fields: { Name: "X", SortOrder__c: 2 } }],
      [
        {
          kind: "Location",
          key: "x",
          fields: { Name: "X", LocationType__c: "y" }
        }
      ],
      [
        {
          kind: "Location",
          key: "x",
          fields: { Name: "X" },
          refs: { Name: "y" }
        }
      ],
      [
        {
          kind: "TimeBlock",
          key: "x",
          fields: { StartTime__c: "nine" },
          refs: { Program__c: "p2" }
        }
      ],
      [{ kind: "ActivityOffTime", id: "nowhere", remove: true }],
      [{ kind: "WeekException", id: "loc1", remove: true }],
      [{ kind: "WeekException", id: "we1", refs: { Week__c: "w2" } }]
    ]) {
      await refused(
        sendPlan({ seen, ...answers, records: [good, ...records] }),
        UNREADABLE
      );
    }
    await refused(
      sendPlan({
        seen,
        records: [good],
        remember: [{ key: " ", answer: "b" }]
      }),
      UNREADABLE
    );
    await refused(
      sendPlan({ seen, records: [good], remember: [{ key: "a" }] }),
      UNREADABLE
    );
  });

  it("when it would rename what is there, or change what it may only add", async () => {
    const seen = {
      fields: { Name: "Swim" },
      refs: { Division__c: "x", Program__c: "p2", Activity__c: "a1" }
    };
    for (const one of [
      swim({ fields: { Name: "Swimming" }, seen }),
      { kind: "Division", id: "div1", fields: { Name: "Lower" }, seen },
      {
        kind: "ElectiveSet",
        id: "a0K5g00000Chug1",
        fields: { Name: "X" },
        seen
      },
      { kind: "TimeBlock", id: "b0", refs: { Program__c: "p2" }, seen },
      { kind: "Offering", id: "of1", refs: { Activity__c: "a2" }, seen }
    ]) {
      await refused(save([good, one], answers), UNREADABLE);
    }
    const twice = {
      kind: "Location",
      id: "loc1",
      fields: { Area__c: "A" },
      seen: { fields: { Area__c: "Main Building" } }
    };
    await refused(save([good, twice, twice], answers), UNREADABLE);
  });

  it("when it names what isn't in the season, or is another kind of thing", async () => {
    for (const one of [
      activity("X", { refs: { Location__c: "Location:Nowhere" } }),
      activity("X", { refs: { Location__c: "a1" } }),
      activity("X", {
        refs: {
          Location__c: "Location:Brand New",
          RainPlan__c: "Location:Brand New"
        }
      }),
      activity("X", { who: ["loc1"] }),
      swim({ id: "nobody", fields: { Outdoor__c: true } }),
      swim({ id: "loc1", fields: { Outdoor__c: true } })
    ]) {
      await refused(save([good, one], answers), NOT_HERE);
    }
    await refused(
      sendPlan({
        seasonId: "other",
        seen: (await review()).seen,
        records: [good]
      }),
      "That season was not found, or you do not have access to it."
    );
  });

  it("by the camp's own rules, in their words", async () => {
    for (const [one, sentence] of [
      [place("  "), "Something required is blank. Fill it in and save again."],
      [place("x".repeat(81)), /Something typed is too long/],
      [
        place("Tent", { fields: { Name: "Tent", GroupsThatFit__c: 0 } }),
        '"Tent": Must be 1 or more.'
      ],
      [
        { kind: "LocationType", key: "l", fields: { Name: "" } },
        "Something required is blank. Fill it in and save again."
      ],
      [
        {
          kind: "TimeBlock",
          key: "t",
          fields: { Name: "Late", StartTime__c: "23:00", EndTime__c: "24:00" },
          refs: { Program__c: "p2" }
        },
        '"Late": The end time must be after the start time.'
      ]
    ] as const) {
      await refused(save([good, one], answers), sentence);
    }
  });

  it("when someone else changed the setup since it was reviewed", async () => {
    const { seen } = await review();
    await byHand(
      "Location",
      "loc1",
      { Area__c: "Main Building" },
      { Area__c: "Hill" }
    );
    await refused(sendPlan({ seen, records: [good] }), CHANGED);
    await refused(sendPlan({ records: [good] }), CHANGED);
    // The stamp is new, but what the review showed of this row isn't what it holds.
    const area = (wanted: string, was: unknown): Sent => ({
      kind: "Location",
      id: "loc1",
      fields: { Area__c: wanted },
      seen: { fields: { Area__c: was } }
    });
    await refused(save([good, area("Lake", "Main Building")]), CHANGED);
    await refused(
      save([good, { ...area("Lake", ""), seen: { fields: {} } }]),
      "These screens can't save that."
    );
    // Someone else having made the very same change is no reason to refuse.
    assert.deepEqual((await save([area("Hill", "Main Building")])).changed, {
      Location: 1
    });
  });

  it("when something changes while it waits its turn", async (t) => {
    const { seen } = await review();
    const { subtle } = globalThis.crypto;
    const digest = subtle.digest.bind(subtle);
    // The setup is read, its stamp is being worked out, and just then someone saves.
    t.mock.method(
      subtle,
      "digest",
      async (...how: Parameters<typeof digest>) => {
        t.mock.restoreAll();
        const made = await digest(...how);
        await byHand(
          "Location",
          "loc1",
          { Area__c: "Main Building" },
          { Area__c: "Hill" }
        );
        return made;
      }
    );
    await refused(sendPlan({ seen, records: [good] }), CHANGED);
    assert.equal(
      named((await camp.setup(OPEN_SEASON)).locations, "Gym").area,
      "Hill"
    );
  });

  it("when an answer or an import came since it was reviewed", async () => {
    const { seen } = await review();
    const [row] = [answerRow({ id: "learned-1", question: "q", answer: "a" })];
    camp.keep([keptAnswer(row)]);
    await assert.rejects(sendPlan({ seen, records: [good] }), says(CHANGED));
    const early: Sent = {
      kind: "Group",
      id: "g00",
      fields: { Availability__c: "MorningOnly" },
      seen: { fields: { Availability__c: "AllDay" } }
    };
    // Once first, so that setup reads back exactly alike the second time.
    await undo((await save([early])).importId);
    const [{ seen: before }, asItWas] = [await review(), await setup()];
    await undo((await save([early])).importId);
    // The setup is as it was, but the last import isn't.
    assert.deepEqual(await setup(), asItWas);
    await assert.rejects(
      sendPlan({ seen: before, records: [good] }),
      says(CHANGED)
    );
  });

  it("when what it would write over is too long to be undone later", async () => {
    const notes = (text: string, was: string | null): Sent[] =>
      CAMP.activities.map(({ id }) => ({
        kind: "Activity",
        id,
        fields: { Notes__c: text },
        seen: { fields: { Notes__c: was } }
      }));
    const [long, other] = ["a".repeat(32_000), "b".repeat(32_000)];
    const { importId } = await save(notes(long, null));
    await assert.rejects(
      save(notes(other, long)),
      says(/^This list is too long to be undone later/)
    );
    assert.equal((await review()).lastImport?.["Id"], importId);
  });

  it("when it holds what this copy can't keep yet, naming each", async () => {
    await refused(
      save([
        good,
        { kind: "SpecialDay", key: "d", fields: { Name: "Color War" } },
        { kind: "SpecialEvent", key: "e", fields: { Name: "Carnival <b>" } }
      ]),
      "This copy can't keep special days or special events yet. Leave out “Color War”, “Carnival <b>”, and save again."
    );
  });

  it("when it is too long to be undone later", async () => {
    const many = Array.from({ length: 9000 }, (_, i) =>
      place(`Brand New ${String(i)}`)
    );
    await refused(
      save(many),
      "This list is too long to be undone later, so nothing was saved. Split it into two files and import each one."
    );
  });

  it("when the tab has no room for all of it", async () => {
    let isFull = false;
    storage = tab(() => isFull);
    opened();
    const { seen } = await review();
    isFull = true;
    await refused(
      sendPlan({ seen, records: [good], ...answers }),
      "This browser didn't keep it. Make some room on this device, then try again."
    );
    isFull = false;
    const { importId } = await save([good]);
    isFull = true;
    await assert.rejects(
      undo(importId),
      says(
        "Nothing was undone. This browser didn't keep it. Make some room on this device, then try again."
      )
    );
    assert.equal((await review()).lastImport?.["Id"], importId);
    assert.ok(JSON.stringify(await setup()).includes("Brand New"));
  });
});

describe("a camp worksheet", () => {
  const worksheet = async (plan: object): Promise<Saved> =>
    (await ask("ImportController.saveWorkbook", {
      plan: JSON.stringify({
        seasonId: "season",
        seen: (await review()).seen,
        files: "camp.xlsx",
        records: [],
        ...plan
      })
    })) as Saved;
  const word = (
    term: string,
    Singular__c: string,
    Plural__c: string,
    seen: string
  ): object => ({
    kind: "CampLabel",
    term,
    fields: { Singular__c, Plural__c },
    seen
  });
  const words = async (): Promise<unknown> =>
    Object.fromEntries(
      (await camp.setup(OPEN_SEASON)).campWords.map(({ term, singular }) => [
        term,
        singular
      ])
    );
  const FILL = [{ start: "2026-07-06", name: "Opening", days: "" }];

  it("fills an empty season's weeks, with items off in them, and Undo empties it", async () => {
    noWeeks();
    const { added, importId } = await worksheet({
      fillWeeks: FILL,
      records: [
        place("Pitch"),
        {
          kind: "WeekException",
          key: "x",
          refs: { Week__c: "Week:2026-07-06", Location__c: "Location:Pitch" }
        }
      ]
    });
    assert.deepEqual(added, { Week: 1, Location: 1, WeekException: 1 });
    const { weeks, weekExceptions } = await camp.setup(OPEN_SEASON);
    assert.deepEqual(
      weeks.map(({ name, startDate, endDate }) => [name, startDate, endDate]),
      [["Opening", "2026-07-06", "2026-07-10"]]
    );
    assert.equal(weekExceptions[0]?.week, weeks[0]?.id);
    undid(await undo(importId), { removed: 3 });
    assert.deepEqual((await camp.setup(OPEN_SEASON)).weeks, []);
  });

  it("fills them by the days its own weeks run", async () => {
    noWeeks();
    await worksheet({
      fillWeeks: [
        { start: "2026-07-07", name: "Short", days: "Tuesday+Wednesday" }
      ]
    });
    const [week] = (await camp.setup(OPEN_SEASON)).weeks;
    assert.deepEqual(
      [week?.startDate, week?.endDate],
      ["2026-07-07", "2026-07-08"]
    );
  });

  it("fills nothing the review didn't show", async () => {
    await assert.rejects(
      worksheet({ fillWeeks: FILL }),
      says("The Sessions changed since you chose the file. Choose it again.")
    );
    noWeeks();
    for (const fillWeeks of [
      [{ ...FILL[0], start: "2026-07-07" }],
      [...FILL, { start: "2026-07-13", name: "Two" }],
      [{ ...FILL[0], start: "2026-07-11", days: "Saturday" }]
    ]) {
      await assert.rejects(
        worksheet({ fillWeeks }),
        says(
          "This season's dates changed after the file was read. Choose the file again."
        )
      );
    }
    for (const bad of [
      { ...FILL[0], days: "Someday" },
      { ...FILL[0], name: " " },
      { ...FILL[0], name: "x".repeat(81) }
    ]) {
      await assert.rejects(worksheet({ fillWeeks: [bad] }), says(UNREADABLE));
    }
    assert.deepEqual((await camp.setup(OPEN_SEASON)).weeks, []);
  });

  it("adds, renames and ends a week, but never moves its start, and a list has none", async () => {
    twoWeeks();
    const seen = {
      fields: {
        Name: "Week 2",
        StartDate__c: "2026-07-13",
        EndDate__c: "2026-07-17"
      }
    };
    const change = (fields: Fields): Sent => ({
      kind: "Week",
      id: "w3",
      fields,
      seen
    });
    const { changed, importId } = await worksheet({
      records: [change({ Name: "Closing", EndDate__c: "2026-07-16" })]
    });
    assert.deepEqual(changed, { Week: 1 });
    const { name, endDate } = (await camp.setup(OPEN_SEASON)).weeks[1] ?? {};
    assert.deepEqual([name, endDate], ["Closing", "2026-07-16"]);
    undid(await undo(importId), { restored: 1 });
    await assert.rejects(
      worksheet({ records: [change({ StartDate__c: "2026-07-14" })] }),
      says(UNREADABLE)
    );
    await assert.rejects(save([change({ Name: "Closing" })]), says(UNREADABLE));
  });

  it("keeps the weeks as it writes them, though the programs' days change with them (WEEK-2.7)", async () => {
    const noMonday: Sent = {
      kind: "Program",
      id: "p2",
      fields: { Monday__c: false },
      seen: { fields: { Monday__c: true } }
    };
    const weeksNow = async () =>
      (await camp.setup(OPEN_SEASON)).weeks.map((week) => [
        week.name,
        week.startDate,
        week.endDate
      ]);
    const before = await weeksNow();
    const ended: Sent = {
      kind: "Week",
      id: "w2",
      fields: { EndDate__c: "2026-07-09" },
      seen: { fields: { EndDate__c: "2026-07-10" } }
    };
    const added: Sent = {
      kind: "Week",
      key: "Week:Closing",
      fields: {
        Name: "Closing",
        StartDate__c: "2026-07-20",
        EndDate__c: "2026-07-22"
      }
    };
    twoWeeks();
    // One changed or added keeps them all: the save writes the season's weeks.
    const second = ["Week 2", "2026-07-13", "2026-07-17"];
    for (const [record, weeks] of [
      [ended, [["Week 1", "2026-07-06", "2026-07-09"], second]],
      [added, [...before, second, ["Closing", "2026-07-20", "2026-07-22"]]]
    ] as const) {
      const { weeksFollowed, importId } = await worksheet({
        records: [noMonday, record]
      });
      assert.equal(weeksFollowed, null);
      assert.deepEqual(await weeksNow(), weeks);
      await undo(importId);
      assert.deepEqual(await weeksNow(), [...before, second]);
    }
  });

  it("changes, adds and clears the camp's words, and Undo puts each back", async () => {
    const before = await words();
    const plan = {
      campWords: [
        word("Group", "Cabin", "Cabins", "Bunk / Bunks"),
        word("Division", "Unit", "Units", "Division / Divisions"),
        word("Week", "Week", "Weeks", "Session / Sessions")
      ]
    };
    const { added, changed, importId } = await worksheet(plan);
    assert.deepEqual(added, { CampLabel: 1 });
    assert.deepEqual(changed, { CampLabel: 2 });
    assert.deepEqual(await words(), { Group: "Cabin", Division: "Unit" });
    opened();
    undid(await undo(importId), { removed: 1, restored: 2 });
    assert.deepEqual(await words(), before);
    // One chosen again since stays the camp's, and is named.
    const again = await worksheet(plan);
    await ask("SeasonSetupController.saveCampLabels", {
      labels: [
        {
          term: "Group",
          singular: "Tent",
          plural: "Tents",
          seen: "Cabin / Cabins"
        },
        {
          term: "Week",
          singular: "Turn",
          plural: "Turns",
          seen: "Week / Weeks"
        },
        { term: "Division", singular: "", plural: "", seen: "Unit / Units" }
      ]
    });
    undid(await undo(again.importId), { keptEdited: ["Tent", "Turn"] });
    assert.deepEqual(await words(), { Group: "Tent", Week: "Turn" });
  });

  it("names a word it can't put back, cleared by hand since", async () => {
    const { importId } = await worksheet({
      campWords: [word("Group", "Cabin", "Cabins", "Bunk / Bunks")]
    });
    await ask("SeasonSetupController.saveCampLabels", {
      labels: [
        { term: "Group", singular: "", plural: "", seen: "Cabin / Cabins" }
      ]
    });
    undid(await undo(importId), { gone: ["Bunk"] });
    assert.deepEqual(await words(), { Week: "Session" });
  });

  it("saves none of it when a word can't be saved", async () => {
    const group = word("Group", "Cabin", "Cabins", "Bunk / Bunks");
    for (const campWords of [
      [word("Camper", " ", "x", "")],
      [word("Nothing", "a", "b", "")],
      [group, group],
      [{ ...group, fields: { Singular__c: "Cabin" } }],
      [
        {
          ...group,
          fields: { Singular__c: "Cabin", Plural__c: "Cabins", Camp__c: "x" }
        }
      ]
    ]) {
      await assert.rejects(
        worksheet({ records: [place("Brand New")], campWords }),
        says(UNREADABLE)
      );
    }
    await assert.rejects(
      worksheet({
        records: [place("Brand New")],
        campWords: [word("Group", "Cabin", "Cabins", "Tent")]
      }),
      says(/^Changed by someone else since you opened it: "Group" is now /)
    );
    // Words saved, and then a row refused: neither is kept.
    await assert.rejects(
      worksheet({ records: [place("")], campWords: [group] }),
      says(/required is blank/)
    );
    assert.deepEqual(await words(), { Group: "Bunk", Week: "Session" });
    assert.ok(!JSON.stringify(await setup()).includes("Brand New"));
  });

  it("says in its own words when it is too big to be undone", async () => {
    await assert.rejects(
      worksheet({
        records: Array.from({ length: 9000 }, (_, i) => place(`P${String(i)}`))
      }),
      says(
        "This worksheet is too big to be undone later, so nothing was saved. Import its sheets on their own screens."
      )
    );
  });
});

describe("the answers an import was given", () => {
  const known = async (): Promise<Fields[]> =>
    (await ask("ImportController.getAnswers", { campId: "camp" })) as Fields[];
  const happened = (): unknown[] =>
    camp
      .kept("learnedEvents")
      .map(({ what, question, answer }) => [what, question, answer]);

  it("are remembered, changed and forgotten with it, each saying so once", async () => {
    await save([place("One")], {
      remember: [
        { key: "q1", answer: "old" },
        { key: "q1", answer: "a", shape: "camp", suggested: true },
        { key: "q2", answer: "x".repeat(300), shape: "s".repeat(70) }
      ],
      autoApplied: [
        { key: "p", answer: "same" },
        { key: "", answer: "no" }
      ]
    });
    const [q1] = (await known()).filter(({ key }) => key === "q1");
    assert.deepEqual(
      [
        q1?.["answer"],
        q1?.["shape"],
        q1?.["fromSuggestion"],
        q1?.["byYou"],
        q1?.["fromLearned"]
      ],
      ["a", "camp", true, true, false]
    );
    assert.equal(
      String((await known()).find(({ key }) => key === "q2")?.["answer"])
        .length,
      255
    );
    assert.equal(
      String((await known()).find(({ key }) => key === "q2")?.["shape"]).length,
      64
    );
    const first = happened();
    assert.deepEqual(first.map((one) => (one as string[])[0]).sort(), [
      "answered",
      "answered",
      "auto"
    ]);
    // The same again changes nothing.
    await save([place("Two")], { remember: [{ key: "q1", answer: "a" }] });
    assert.deepEqual(happened(), first);
    assert.equal(
      (await known()).find(({ key }) => key === "q1")?.["savedAt"],
      q1?.["savedAt"]
    );
    await save([place("Three")], {
      remember: [{ key: "q1", answer: "b" }],
      forget: ["q2", "q2", "never asked", "q1"]
    });
    assert.deepEqual(
      (await known()).map(({ key, answer }) => [key, answer]),
      [["q1", "b"]]
    );
    assert.deepEqual(
      happened()
        .slice(first.length)
        .map((one) => (one as string[]).slice(0, 2))
        .sort(),
      [
        ["answered", "q1"],
        ["forgotten", "q2"]
      ]
    );
  });

  it("are never what Shoresh only guessed", async () => {
    camp.keep([
      keptAnswer(
        answerRow({ id: "g1", question: "g", answer: "5", guess: "loc1|x" })
      )
    ]);
    assert.deepEqual(await known(), []);
  });

  it("stay when it is undone, and are only this camp's", async () => {
    const { importId } = await save([place("One")], {
      remember: [{ key: "q1", answer: "a" }]
    });
    await undo(importId);
    assert.equal((await known()).length, 1);
    assert.deepEqual(
      await ask("ImportController.getAnswers", { campId: "other" }),
      []
    );
  });
});

describe("Undo", () => {
  const block = (more: Partial<Sent> = {}): Sent => ({
    kind: "TimeBlock",
    key: "t",
    fields: { Name: "Late", StartTime__c: "16:00", EndTime__c: "16:45" },
    refs: { Program__c: "p2" },
    ...more
  });

  it("is only of the last import, once", async () => {
    const { importId: one } = await save([place("One")]);
    const { importId: two } = await save([place("Two")]);
    await assert.rejects(
      undo(one),
      says("Only the last import can be undone.")
    );
    undid(await undo(two), { removed: 1 });
    const again = says("That import was already undone, or it was not found.");
    await assert.rejects(undo(two), again);
    await assert.rejects(undo("nothing"), again);
    // None earlier can be undone after it.
    await assert.rejects(
      undo(one),
      says("Only the last import can be undone.")
    );
  });

  it("keeps what was edited since, even only its capitals, and all it needs", async () => {
    const { importId } = await save([
      { kind: "LocationType", key: "lt", fields: { Name: "Field" } },
      place("Pitch", { key: "p", refs: { LocationType__c: "lt" } }),
      activity("Cricket", { refs: { Location__c: "p" } }),
      place("Spare")
    ]);
    const { id } = named((await camp.setup(OPEN_SEASON)).activities, "Cricket");
    await byHand("Activity", id, { Name: "Cricket" }, { Name: "CRICKET" });
    undid(await undo(importId), {
      removed: 1,
      keptEdited: ["CRICKET"],
      keptInUse: ["Pitch", "Field"]
    });
    const { activities, locations } = await camp.setup(OPEN_SEASON);
    assert.equal(
      named(activities, "CRICKET").location,
      named(locations, "Pitch").id
    );
  });

  it("keeps what something made by hand still uses", async () => {
    const { importId } = await save([
      place("Pitch"),
      activity("Cricket"),
      activity("Chess", { refs: { RainPlan__c: "Activity:Cricket" } }),
      {
        kind: "Division",
        key: "d",
        fields: { Name: "Teens" },
        refs: { Program__c: "p2" }
      },
      {
        kind: "Group",
        key: "g",
        fields: { Name: "Teen 1" },
        refs: { Division__c: "d" }
      },
      {
        kind: "Group",
        key: "g2",
        fields: { Name: "Teen 2" },
        refs: { Division__c: "d" }
      }
    ]);
    const { locations, activities, groups } = await camp.setup(OPEN_SEASON);
    await byHand(
      "Activity",
      "a5",
      { Location__c: null },
      { Location__c: named(locations, "Pitch").id }
    );
    await byHand(
      "Activity",
      "a10",
      { RainPlan__c: null },
      { RainPlan__c: named(activities, "Chess").id }
    );
    await camp.changeSetup(
      () => ({
        rows: [
          {
            do: "add",
            kind: "eligibilities",
            row: {
              id: "hand",
              activity: "a6",
              division: null,
              group: named(groups, "Teen 1").id
            }
          }
        ]
      }),
      { of: OPEN_SEASON }
    );
    // Teen 2 goes. Basketball's rain plan holds Chess, and Chess in turn Cricket.
    undid(await undo(importId), {
      removed: 1,
      keptInUse: ["Chess", "Pitch", "Cricket", "Teen 1", "Teens"]
    });
  });

  it("keeps an item's weeks and times with it, unsaid, when it stays", async () => {
    const { importId, changed } = await save([
      activity("Cricket", { key: "c", who: ["div1"] }),
      {
        kind: "WeekException",
        key: "w",
        refs: { Week__c: "w2", Activity__c: "c" }
      },
      {
        kind: "ActivityOffTime",
        key: "o",
        fields: { Day__c: "Monday" },
        refs: { Activity__c: "c", TimeBlock__c: "b1" }
      }
    ]);
    // It is new, so what belongs to it is no change to it.
    assert.deepEqual(changed, {});
    const { id } = named((await camp.setup(OPEN_SEASON)).activities, "Cricket");
    await byHand("Activity", id, { Length__c: 1 }, { Length__c: 2 });
    undid(await undo(importId), { keptEdited: ["Cricket"] });
    const now = await camp.setup(OPEN_SEASON);
    for (const rows of [now.weekExceptions, now.offTimes, now.eligibilities]) {
      assert.ok(rows.some((one) => one.activity === id));
    }
  });

  it("leaves and names a changed value or who list edited since, and one deleted since", async () => {
    const notes = (id: string): Sent => ({
      kind: "Location",
      id,
      fields: { Notes__c: "New" },
      seen: { fields: { Notes__c: null } }
    });
    const { importId } = await save([
      {
        kind: "Location",
        key: "x",
        fields: { Name: "X", GroupsThatFit__c: 1 }
      },
      notes("loc1"),
      {
        kind: "StaffMember",
        id: "s1",
        fields: { Notes__c: "New" },
        seen: { fields: { Notes__c: null } }
      },
      { kind: "RecurringActivity", id: "rec1", who: ["g05"] }
    ]);
    await byHand("Location", "loc1", { Notes__c: "New" }, { Notes__c: "Mine" });
    await ask("SeasonSetupController.deleteRecord", { recordId: "s1" });
    await camp.changeSetup(
      ({ whoRows }) => ({
        rows: whoRows
          .filter(({ recurringActivity }) => recurringActivity === "rec1")
          .map(
            (row) =>
              ({
                do: "change",
                kind: "whoRows",
                row: { ...row, group: "g06" }
              }) as const
          )
      }),
      { of: OPEN_SEASON }
    );
    undid(await undo(importId), {
      removed: 1,
      keptEdited: ["Gym", "Cabin Clean-Up"],
      gone: ["Coach Ash"]
    });
  });

  it("undoes nothing when what it must put back needs something that is gone", async () => {
    const { importId } = await save([
      place("Pitch"),
      {
        kind: "Activity",
        id: "a0",
        refs: { RainPlan__c: null, Location__c: "Location:Pitch" },
        seen: { refs: { RainPlan__c: "a3", Location__c: "loc3" } }
      },
      ...CAMP.activities
        .filter(({ id, location }) => location === "loc3" && id !== "a0")
        .map(({ id }) => ({
          kind: "Activity",
          id,
          refs: { Location__c: "Location:Pitch" },
          seen: { refs: { Location__c: "loc3" } }
        })),
      {
        kind: "RecurringActivity",
        id: "rec1",
        refs: { Location__c: null },
        seen: { refs: { Location__c: "loc3" } }
      }
    ]);
    await ask("SeasonSetupController.deleteRecord", { recordId: "loc3" });
    await assert.rejects(
      undo(importId),
      says(
        "Nothing was undone. Swim: couldn't put back what it was before. That was removed. Reload the page."
      )
    );
    assert.ok(
      (await camp.setup(OPEN_SEASON)).locations.some(
        ({ name }) => name === "Pitch"
      )
    );
  });

  it("puts a rain plan back that was made outdoors since", async () => {
    const { importId } = await save([
      {
        kind: "Activity",
        id: "a0",
        refs: { RainPlan__c: null },
        seen: { refs: { RainPlan__c: "a3" } }
      }
    ]);
    await byHand("Activity", "a3", { Outdoor__c: false }, { Outdoor__c: true });
    undid(await undo(importId), { restored: 1 });
    const { activities } = await camp.setup(OPEN_SEASON);
    assert.equal(named(activities, "Swim").rainPlan, "a3");
  });

  it("names a week an item can't be off again, and skips one it is off already", async () => {
    const marks = CAMP.weekExceptions
      .filter(({ activity: one, group }) => (one ?? group) !== null)
      .slice(0, 2);
    assert.equal(marks.length, 2);
    const { importId } = await save(
      marks.map(({ id }) => ({ kind: "WeekException", id, remove: true }))
    );
    const [again] = marks;
    assert.ok(again);
    await camp.changeSetup(
      () => ({
        rows: [
          {
            do: "add",
            kind: "weekExceptions",
            row: { ...again, id: "back", week: "w2" }
          }
        ]
      }),
      { of: OPEN_SEASON }
    );
    undid(await undo(importId), { restored: 1 });
    assert.equal(
      (await camp.setup(OPEN_SEASON)).weekExceptions.length,
      CAMP.weekExceptions.length
    );
  });

  it("keeps what a schedule made since uses, and where that is", async () => {
    const { importId } = await save([
      place("Pitch", { key: "p" }),
      place("Spare"),
      block(),
      block({
        key: "t2",
        fields: { Name: "Later", StartTime__c: "17:00", EndTime__c: "17:45" }
      }),
      activity("Cricket", {
        refs: { Location__c: "p", RainPlan__c: "Activity:Chess" }
      }),
      activity("Chess"),
      activity("Unused")
    ]);
    const { activities, timeBlocks } = await camp.setup(OPEN_SEASON);
    keepVersion("v1", {
      date: "2026-07-06",
      block: { id: named(timeBlocks, "Late").id, name: "Late" },
      items: [
        { kind: "A", id: named(activities, "Cricket").id, name: "Cricket" }
      ]
    });
    const result = await undo(importId);
    assert.deepEqual([...result.keptInUse].sort(), [
      "Chess",
      "Cricket",
      "Late",
      "Pitch"
    ]);
    assert.equal(result.removed, 3);
  });

  it("names what it took out when what that was of is gone", async () => {
    const mark = CAMP.weekExceptions.find((one) => one.activity !== null);
    const { importId } = await save([
      { kind: "ActivityOffTime", id: "ot3", remove: true },
      { kind: "WeekException", id: mark?.id ?? "", remove: true }
    ]);
    for (const recordId of ["a4", "w2"]) {
      await ask("SeasonSetupController.deleteRecord", { recordId });
    }
    undid(await undo(importId), { gone: ["Canoeing", "Woodshop (Week 1)"] });
  });

  it("puts back who one was for, but for one deleted since, and names it", async () => {
    const { importId } = await save([
      { kind: "RecurringActivity", id: "rec1", who: ["g05"] }
    ]);
    const was = CAMP.coverages.filter(
      ({ recurringActivity }) => recurringActivity === "rec1"
    );
    const [lost] = was;
    await ask("SeasonSetupController.deleteRecord", {
      recordId: lost?.group ?? lost?.division
    });
    undid(await undo(importId), { restored: 1, gone: ["Cabin Clean-Up"] });
    const now = (await camp.setup(OPEN_SEASON)).whoRows.filter(
      ({ recurringActivity }) => recurringActivity === "rec1"
    );
    assert.equal(now.length, was.length - 1);
  });

  it("keeps a group, an elective and a rain plan a schedule uses, whole", async () => {
    const { importId } = await save([
      {
        kind: "Group",
        key: "g",
        fields: { Name: "Yaks" },
        refs: { Division__c: "div1" }
      },
      activity("Chess"),
      {
        kind: "WeekException",
        key: "w",
        refs: { Week__c: "w2", Activity__c: "Activity:Chess" }
      },
      activity("Cricket", { refs: { RainPlan__c: "Activity:Chess" } }),
      activity("Kites"),
      {
        kind: "Offering",
        key: "o",
        fields: { Seats__c: 5 },
        refs: {
          ElectiveSet__c: "a0K5g00000Chug1",
          Activity__c: "Activity:Kites"
        }
      }
    ]);
    const { activities, groups } = await camp.setup(OPEN_SEASON);
    keepVersion("v1", {
      date: "2026-07-06",
      group: { id: named(groups, "Yaks").id, name: "Yaks" },
      items: [
        { kind: "A", id: named(activities, "Cricket").id, name: "x" },
        { kind: "E", id: "a0K5g00000Chug1", name: "Chugim" }
      ]
    });
    undid(await undo(importId), {
      keptInUse: ["Kites", "Chess", "Cricket", "Kites", "Yaks"]
    });
    assert.equal(
      (await camp.setup(OPEN_SEASON)).weekExceptions.length,
      CAMP.weekExceptions.length + 1
    );
  });

  it("keeps what a week generated since uses", async () => {
    const { importId } = await save([
      {
        kind: "Group",
        key: "g",
        fields: { Name: "Yaks" },
        refs: { Division__c: "div1" }
      }
    ]);
    await generateWeek();
    undid(await undo(importId), { keptInUse: ["Yaks"] });
  });

  it("keeps a program a schedule is of", async () => {
    const { importId } = await save([
      { kind: "Program", key: "p", fields: { Name: "Half Day" } }
    ]);
    const { id } = named((await camp.setup(OPEN_SEASON)).programs, "Half Day");
    keepVersion("v1", { program: id, date: "2026-07-06" });
    undid(await undo(importId), { keptInUse: ["Half Day"] });
  });

  it("keeps what someone marked off for a week by hand, and the mark (undoKeepsWhatIsStillInUse)", async () => {
    const set = (TimeBlock__c: string): Fields => ({
      Program__c: "p2",
      TimeBlock__c
    });
    const { importId } = await save([
      {
        kind: "Group",
        key: "g",
        fields: { Name: "Yaks" },
        refs: { Division__c: "div1" }
      },
      place("Pitch"),
      activity("Cricket"),
      {
        kind: "FixedActivity",
        key: "f",
        fields: { Name: "Tea" },
        refs: set("b1")
      },
      {
        kind: "RecurringActivity",
        key: "r",
        fields: { Name: "Hike", Friday__c: true },
        refs: set("b2")
      },
      activity("Chess")
    ]);
    const { groups, locations, activities, ...rest } =
      await camp.setup(OPEN_SEASON);
    const of = {
      group: named(groups, "Yaks").id,
      location: named(locations, "Pitch").id,
      activity: named(activities, "Cricket").id,
      fixedActivity: named(rest.fixedActivities, "Tea").id,
      recurringActivity: named(rest.recurringActivities, "Hike").id
    };
    const NOTHING = {
      group: null,
      location: null,
      activity: null,
      fixedActivity: null,
      recurringActivity: null
    };
    await camp.changeSetup(
      () => ({
        rows: Object.entries(of).map(([item, id]) => ({
          do: "add" as const,
          kind: "weekExceptions" as const,
          row: { id: `off-${item}`, week: "w2", ...NOTHING, [item]: id }
        }))
      }),
      { of: OPEN_SEASON }
    );
    const undone = await undo(importId);
    assert.deepEqual([...undone.keptInUse].sort(), [
      "Cricket",
      "Hike",
      "Pitch",
      "Tea",
      "Yaks"
    ]);
    assert.equal(undone.removed, 1);
    const { weekExceptions } = await camp.setup(OPEN_SEASON);
    for (const item of Object.keys(of)) {
      assert.ok(
        weekExceptions.some(({ id }) => id === `off-${item}`),
        item
      );
    }
  });

  it("leaves a week's dates someone set since, though its program's days go back", async () => {
    const { importId } = await save([
      {
        kind: "Program",
        id: "p2",
        fields: { Monday__c: false },
        seen: { fields: { Monday__c: true } }
      }
    ]);
    await byHand(
      "Week",
      "w2",
      { StartDate__c: "2026-07-07" },
      { StartDate__c: "2026-07-08" }
    );
    undid(await undo(importId), { restored: 1, keptEdited: ["Week 1"] });
    const { weeks, programs } = await camp.setup(OPEN_SEASON);
    assert.equal(weeks[0]?.startDate, "2026-07-08");
    assert.ok(programs[0]?.days.includes("Monday"));
  });

  it("puts back where a fixed activity ended, and the note that its time blocks changed (ingest510UndoBringsBackAChangedBlocksNote)", async () => {
    const lunch = async () =>
      named((await camp.setup(OPEN_SEASON)).fixedActivities, "Lunch");
    const { id, timeBlock, length } = await lunch();
    assert.equal(timeBlock, "b4");
    await ask("SeasonSetupController.deleteRecord", { recordId: "rec1" });
    // It covers Period 5 and 6; then a block comes between them, so it no longer ends where it did.
    await byHand("FixedActivity", id, { Length__c: length }, { Length__c: 2 });
    await camp.changeSetup(
      () => ({
        rows: [
          {
            do: "add",
            kind: "timeBlocks",
            row: {
              id: "snack",
              program: "p2",
              name: "Snack",
              startTime: "12:46",
              endTime: "12:55",
              partOfDay: null,
              sortOrder: null
            }
          }
        ]
      }),
      { of: OPEN_SEASON }
    );
    const noted = await lunch();
    assert.equal(noted.lastTimeBlock, "b5");
    const change = (fields: Fields, was: Fields): Sent => ({
      kind: "FixedActivity",
      id,
      fields,
      seen: { fields: was }
    });
    // The import doesn't touch its time: nor does Undo.
    const early = await save([
      change({ EarlyDay__c: "Friday" }, { EarlyDay__c: noted.earlyDay })
    ]);
    assert.equal((await lunch()).lastTimeBlock, "b5");
    undid(await undo(early.importId), { restored: 1 });
    assert.deepEqual(await lunch(), noted);
    const shorter = await save([change({ Length__c: 1 }, { Length__c: 2 })]);
    assert.equal((await lunch()).lastTimeBlock, "b4");
    undid(await undo(shorter.importId), { restored: 1 });
    assert.deepEqual(await lunch(), noted);
  });

  it("leaves the time a person changed since, when the import never touched it", async () => {
    const lunch = async () =>
      named((await camp.setup(OPEN_SEASON)).fixedActivities, "Lunch");
    const { id, earlyDay, length } = await lunch();
    await ask("SeasonSetupController.deleteRecord", { recordId: "rec1" });
    const { importId } = await save([
      {
        kind: "FixedActivity",
        id,
        fields: { EarlyDay__c: "Friday" },
        seen: { fields: { EarlyDay__c: earlyDay } }
      }
    ]);
    await byHand("FixedActivity", id, { Length__c: length }, { Length__c: 2 });
    undid(await undo(importId), { restored: 1 });
    const now = await lunch();
    assert.deepEqual(
      [now.earlyDay, now.length, now.lastTimeBlock],
      [earlyDay, 2, "b5"]
    );
  });

  it("puts back where it ended even when that comes before its start by now, which setup then notes (ImportUndoAsItWasTest)", async () => {
    const lunch = async () =>
      named((await camp.setup(OPEN_SEASON)).fixedActivities, "Lunch");
    const { id, length } = await lunch();
    await ask("SeasonSetupController.deleteRecord", { recordId: "rec1" });
    await byHand("FixedActivity", id, { Length__c: length }, { Length__c: 2 });
    const { importId } = await save([
      {
        kind: "FixedActivity",
        id,
        fields: { Length__c: 1 },
        seen: { fields: { Length__c: 2 } }
      }
    ]);
    // Where it ended is the first thing of the day now, and another comes after it.
    await ask("SetupTablesController.saveRow", {
      record: {
        sobjectType: "TimeBlock__c",
        Program__c: "p2",
        Name: "Snack",
        StartTime__c: "17:00:00.000Z",
        EndTime__c: "17:30:00.000Z"
      }
    });
    const block = (await camp.setup(OPEN_SEASON)).timeBlocks.find(
      (one) => one.id === "b5"
    );
    assert.ok(block);
    const { startTime, endTime } = block;
    await byHand(
      "TimeBlock",
      "b5",
      {
        StartTime__c: `${startTime}:00.000Z`,
        EndTime__c: `${endTime}:00.000Z`
      },
      { StartTime__c: "06:00:00.000Z", EndTime__c: "06:45:00.000Z" }
    );
    undid(await undo(importId), { restored: 1 });
    const now = await lunch();
    assert.equal(now.length, 2);
    assert.equal(now.lastTimeBlock, "b5");
    // What it covers now is something else: the note.
    assert.equal(now.timeBlock, "b4");
  });

  it("offers no earlier import once the last is undone (INGEST-5.10)", async () => {
    await save([place("One")]);
    const { importId } = await save([place("Two")]);
    assert.equal((await review()).lastImport?.["Id"], importId);
    await undo(importId);
    assert.equal((await review()).lastImport, null);
  });
});
