/**
 * What uses a row an import made, beside setup's own rows and the schedules: special days and events,
 * elective seats, choices and linked choices. Undo keeps it and names it (INGEST-5.10), and a second
 * import won't take it out (INGEST-5.8, Apex ImportPlanUsesTest). The sentences are Salesforce's.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/shared/camp.ts";
import type { RowChange } from "../../screens/records/setup.ts";
import {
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
  named,
  says,
  undid,
  undo,
  type Fields,
  type Read,
  type Saved,
  type Undone
} from "./import-asks.ts";

const MEDIUM = fileOf(campWithTimes("medium"));
const SEASON = "season";
const CHUGIM = "a0K5g00000Chug1";
/** The camp's own run of that set, on Week 1 once it is built. */
const RUN = `run-${CHUGIM}`;
let camp: CampInTab;

beforeEach(() => {
  camp = campInThisTab(MEDIUM, tab());
  answerWith(doorOver(camp));
});

type Sent = Readonly<Record<string, unknown>>;
const row = (kind: string, name: string, refs: Fields = {}): Sent => ({
  kind,
  key: name,
  fields: { Name: name },
  refs
});
const activity = (name: string, refs: Fields = {}): Sent => ({
  ...row("Activity", name, refs),
  fields: { Name: name, Length__c: 1 }
});
const lateBlock: Sent = {
  kind: "TimeBlock",
  key: "Late",
  fields: { StartTime__c: "20:00", EndTime__c: "20:45" },
  refs: { Program__c: "p2" }
};
const offering = (activity: string): Sent => ({
  kind: "Offering",
  key: `Offering:${activity}`,
  fields: { Seats__c: 5 },
  refs: { ElectiveSet__c: CHUGIM, Activity__c: activity }
});
const save = async (records: readonly Sent[]): Promise<string> => {
  const { seen } = (await ask("ImportController.getSetupToReview", {
    seasonId: SEASON,
    campId: "camp"
  })) as Read;
  const { importId } = (await ask("ImportController.saveList", {
    plan: JSON.stringify({ seasonId: SEASON, seen, files: "x.csv", records })
  })) as Saved;
  return importId;
};
const put = async (...rows: object[]): Promise<void> => {
  await camp.changeSetup(() => ({ rows: rows as RowChange[] }), { of: SEASON });
};
const planOf = (group: string, item: string): object => ({
  revision: 2,
  blocks: [
    { id: "own", name: "All day", startTime: "09:00", endTime: "15:00" }
  ],
  groups: [{ id: group, name: "Theirs" }],
  items: [{ kind: "A", id: item, name: "Theirs" }],
  rows: ["1"]
});
const special = (
  kind: "specialDays" | "specialEvents",
  plan: object | null
) => ({
  do: "add",
  kind,
  row: {
    id: "field-day",
    name: "Field Day",
    notes: null,
    plan,
    sortOrder: null,
    ...(kind === "specialEvents" && { location: null })
  }
});
/** A week by hand, so that the camp's own run counts. */
const weekKept = (id = "mine", more: object = {}): void => {
  camp.keep([
    {
      kind: "schedules",
      id,
      row: {
        id,
        program: "p2",
        week: "w2",
        status: "Version",
        origin: "Manual",
        name: "Mine",
        revision: 1,
        option: null,
        notes: null,
        days: [],
        ...more
      }
    }
  ]);
};
/** The camp's own run is on that week, or on one that is not there. */
const runOn = (schedule: string): void => {
  const run = camp.kept("electiveRuns").find(({ id }) => id === RUN);
  assert.ok(run);
  camp.keep([{ kind: "electiveRuns", id: RUN, row: { ...run, schedule } }]);
};
const inGroup = async (name: string): Promise<void> => {
  const { groups } = await camp.setup(SEASON);
  const [choices] = camp.kept("camperChoices");
  assert.ok(choices);
  camp.keep([
    {
      kind: "camperChoices",
      id: choices.id,
      row: { ...choices, group: named(groups, name).id }
    }
  ]);
};
const linked = (more: object): void => {
  camp.keep([
    {
      kind: "linkedChoices",
      id: "double",
      row: {
        id: "double",
        name: "Double",
        electiveSet: CHUGIM,
        offering: "none",
        appliesTo: "All",
        sortOrder: null,
        divisions: [],
        periods: [],
        ...more
      }
    }
  ]);
};

describe("Undo keeps what is used by", () => {
  for (const kind of ["specialDays", "specialEvents"] as const) {
    it(`the schedule inside one of the ${kind}: its groups, its activities and their places`, async () => {
      const importId = await save([
        row("Location", "Pitch"),
        row("Location", "Shed"),
        row("Group", "Yaks", { Division__c: "div1" }),
        row("Group", "Elks", { Division__c: "div1" }),
        activity("Cricket", { Location__c: "Pitch" }),
        activity("Chess", { Location__c: "Shed" })
      ]);
      const now = await camp.setup(SEASON);
      await put(
        special(
          kind,
          planOf(
            named(now.groups, "Yaks").id,
            named(now.activities, "Cricket").id
          )
        )
      );
      undid(await undo(importId), {
        removed: 3,
        keptInUse: ["Cricket", "Pitch", "Yaks"].map(
          (one) => `${one} (Field Day uses it)`
        )
      });
    });
  }

  it("a special day, said so though a week uses it as a rain plan too", async () => {
    const importId = await save([
      activity("Crafts"),
      {
        ...activity("Kites", { RainPlan__c: "Crafts" }),
        fields: { Name: "Kites", Length__c: 1, Outdoor__c: true }
      }
    ]);
    const { activities } = await camp.setup(SEASON);
    await put(
      special("specialDays", planOf("g00", named(activities, "Crafts").id))
    );
    weekKept("mine", {
      days: [
        {
          date: "2026-07-07",
          blocks: [
            { id: "b1", name: "A", startTime: "09:00", endTime: "09:45" }
          ],
          groups: [{ id: "g00", name: "Theirs" }],
          items: [
            { kind: "A", id: named(activities, "Kites").id, name: "Kites" }
          ],
          rows: ["1"],
          locks: []
        }
      ]
    });
    undid(await undo(importId), {
      keptInUse: ["Crafts (Field Day uses it)", "Kites"]
    });
  });

  it("a week whose cell names a special event or a special day", async () => {
    for (const [kind, letter] of [
      ["SpecialEvent", "S"],
      ["SpecialDay", "D"]
    ] as const) {
      const importId = await save([
        {
          kind,
          key: `SpecialItem:${kind}:Fair`,
          fields: { Name: `Fair ${letter}`, Notes__c: null },
          refs: {}
        },
        {
          kind,
          key: `SpecialItem:${kind}:Play`,
          fields: { Name: `Play ${letter}`, Notes__c: null },
          refs: {}
        }
      ]);
      const left = async (): Promise<string[]> => {
        const { specialDays, specialEvents } = await camp.setup(SEASON);
        return [...specialDays, ...specialEvents]
          .map(({ name }) => name)
          .filter((name) => name.endsWith(` ${letter}`));
      };
      const { specialDays, specialEvents } = await camp.setup(SEASON);
      const fair = named([...specialDays, ...specialEvents], `Fair ${letter}`);
      weekKept(`names-${letter}`, {
        days: [
          {
            date: "2031-07-01",
            blocks: [
              { id: "own", name: "Own", startTime: "08:00", endTime: "08:45" }
            ],
            groups: [{ id: "none", name: "Gone" }],
            items: [{ kind: letter, id: fair.id, name: fair.name }],
            rows: ["1"],
            locks: []
          }
        ]
      });
      const undone = await undo(importId);
      assert.deepEqual(undone.keptInUse, [fair.name]);
      assert.deepEqual(await left(), [fair.name]);
    }
  });
  it("a special event that is there, and a day one is on", async () => {
    const importId = await save([row("Location", "Pitch")]);
    const place = named((await camp.setup(SEASON)).locations, "Pitch").id;
    const event = special("specialEvents", null);
    await put({ ...event, row: { ...event.row, location: place } });
    undid(await undo(importId), { keptInUse: ["Pitch"] });
  });

  it("a seat, a camper's group and a linked choice of the seats of a week that is there", async () => {
    const importId = await save([
      row("Group", "Yaks", { Division__c: "div1" }),
      row("Group", "Elks", { Division__c: "div1" }),
      lateBlock,
      activity("Kites"),
      offering("Kites"),
      activity("Chess"),
      offering("Chess")
    ]);
    const now = await camp.setup(SEASON);
    const [choices] = camp.kept("camperChoices");
    const { id: kites } = named(now.activities, "Kites");
    const theirs = now.offerings.find(({ activity }) => activity === kites);
    const late = now.timeBlocks.find(({ startTime }) => startTime === "20:00");
    assert.ok(choices && theirs && late);
    weekKept();
    runOn("mine");
    await inGroup("Elks");
    camp.keep([
      {
        kind: "seats",
        id: "seat",
        row: {
          id: "seat",
          run: RUN,
          camper: choices.camper,
          group: named(now.groups, "Yaks").id,
          date: "2026-07-08",
          timeBlock: late.id,
          offering: theirs.id,
          linkedChoice: null,
          locked: false,
          byHand: true,
          activityName: null,
          locationName: null,
          groupName: null
        }
      }
    ]);
    // The set is used, and so what it offers, Chess too.
    undid(await undo(importId), {
      keptInUse: ["Kites", "Chess", "Kites", "Chess", "Yaks", "Elks", late.name]
    });
  });

  it("no seats at all once their week is gone", async () => {
    const importId = await save([
      row("Group", "Yaks", { Division__c: "div1" }),
      activity("Kites"),
      offering("Kites")
    ]);
    await inGroup("Yaks");
    runOn("not there");
    undid(await undo(importId), { removed: 3 });
  });

  it("the choices for a week once it is built, and not before", async () => {
    const group = row("Group", "Yaks", { Division__c: "div1" });
    const first = await save([group]);
    await inGroup("Yaks");
    undid(await undo(first), { removed: 1 });
    // Built before the group is there, so only the choices name it.
    const open = await hereIn(camp).opened("p2", "w2");
    const week = { ...generated(open, 1), season: SEASON };
    assert.ok("answer" in (await camp.records.save(week)));
    const importId = await save([group]);
    await inGroup("Yaks");
    undid(await undo(importId), { keptInUse: ["Yaks"] });
  });

  it("a linked choice: its elective, its divisions and its time blocks", async () => {
    const importId = await save([
      row("Division", "Owls", { Program__c: "p2" }),
      row("Division", "Elks", { Program__c: "p2" }),
      lateBlock,
      activity("Kites"),
      offering("Kites")
    ]);
    const now = await camp.setup(SEASON);
    const { id: kites } = named(now.activities, "Kites");
    const theirs = now.offerings.find(({ activity }) => activity === kites);
    const late = now.timeBlocks.find(({ startTime }) => startTime === "20:00");
    assert.ok(theirs && late);
    linked({
      offering: theirs.id,
      appliesTo: "OnlyThese",
      divisions: [named(now.divisions, "Owls").id],
      periods: [{ weekday: "Wednesday", timeBlock: late.id }]
    });
    undid(await undo(importId), {
      removed: 1,
      keptInUse: ["Kites", "Kites", "Owls", late.name]
    });
  });
});

describe("Undo of a copied season", () => {
  const copied = async (newName = "Next summer"): Promise<string> =>
    (await ask("SeasonSetupController.copySeason", {
      seasonId: SEASON,
      newName,
      newStartDate: "2031-06-23"
    })) as string;
  const undoIn = async (
    seasonId: string
  ): Promise<Undone & { readonly seasonRemoved: boolean }> => {
    const { lastImport } = (await ask("ImportController.getSetupToReview", {
      seasonId,
      campId: "camp"
    })) as Read;
    return (await undo(String(lastImport?.["Id"]))) as Undone & {
      seasonRemoved: boolean;
    };
  };
  beforeEach(async () => {
    const { offerings, divisions } = await camp.setup(SEASON);
    linked({
      offering: offerings[0]?.id,
      appliesTo: "OnlyThese",
      divisions: [divisions[0]?.id],
      periods: [{ weekday: "Wednesday", timeBlock: "b2" }]
    });
  });
  const theirs = async (id: string) => {
    const { electiveSets } = await camp.setup(id);
    const one = camp
      .kept("linkedChoices")
      .find(({ electiveSet }) => electiveSet === electiveSets[0]?.id);
    assert.ok(one);
    return one;
  };

  it("takes its linked choices with it, and only its", async () => {
    const undone = await undoIn(await copied());
    assert.equal(undone.seasonRemoved, true);
    assert.deepEqual(undone.keptEdited, []);
    assert.deepEqual(
      camp.kept("linkedChoices").map(({ id }) => id),
      ["double"]
    );
  });

  it("keeps a linked choice given another time block since, as in use, with all it names", async () => {
    const id = await copied();
    const one = await theirs(id);
    const { timeBlocks } = await camp.setup(id);
    const other = timeBlocks.find(
      (block) => block.id !== one.periods[0]?.timeBlock
    );
    assert.ok(other);
    camp.keep([
      {
        kind: "linkedChoices",
        id: one.id,
        row: {
          ...one,
          periods: [...one.periods, { weekday: "Monday", timeBlock: other.id }]
        }
      }
    ]);
    const undone = await undoIn(id);
    assert.equal(undone.seasonRemoved, false);
    assert.deepEqual(undone.keptEdited, []);
    assert.ok(undone.keptInUse.includes("Double"));
    const left = await camp.setup(id);
    assert.equal(left.timeBlocks.length, 2);
    assert.ok(left.divisions.some((of) => of.id === one.divisions[0]));
    assert.equal(left.offerings.length, 1);
  });

  it("takes a linked choice that lost a division since, and names one renamed as changed", async () => {
    const id = await copied();
    const one = await theirs(id);
    const change = (now: object): void => {
      camp.keep([
        { kind: "linkedChoices", id: one.id, row: { ...one, ...now } }
      ]);
    };
    change({ name: "Two in a row" });
    assert.deepEqual((await undoIn(id)).keptEdited, ["Two in a row"]);
    const again = await copied("Once more");
    const next = await theirs(again);
    camp.keep([
      { kind: "linkedChoices", id: next.id, row: { ...next, divisions: [] } }
    ]);
    assert.equal((await undoIn(again)).seasonRemoved, true);
  });

  it("keeps a season with campers of its own, and a week a special event is on", async () => {
    const id = await copied();
    const [camper] = camp.kept("campers");
    assert.ok(camper);
    camp.keep([
      { kind: "campers", id: "new", row: { ...camper, id: "new", season: id } }
    ]);
    const [week] = (await camp.setup(id)).weeks;
    await camp.changeSetup(
      () => ({
        rows: [
          special("specialEvents", null),
          {
            do: "add",
            kind: "specialDates",
            row: {
              id: "on",
              week: week?.id,
              day: "Tuesday",
              specialDay: null,
              specialEvent: "field-day"
            }
          }
        ] as unknown as RowChange[]
      }),
      { of: id }
    );
    const undone = await undoIn(id);
    assert.deepEqual(undone.keptInUse, [week?.name, "Next summer"]);
    const left = await camp.setup(id);
    assert.equal(left.specialDates.length, 1);
  });

  it("keeps a linked choice of an elective a schedule uses", async () => {
    const id = await copied();
    const now = await camp.setup(id);
    const [set] = now.electiveSets;
    assert.ok(set);
    weekKept("theirs", {
      program: now.programs[0]?.id,
      week: now.weeks[0]?.id,
      days: [
        {
          date: "2031-06-23",
          blocks: [
            { id: "own", name: "Own", startTime: "08:00", endTime: "08:45" }
          ],
          groups: [{ id: "none", name: "Gone" }],
          items: [{ kind: "E", id: set.id, name: "Chugim" }],
          rows: ["1"],
          locks: []
        }
      ]
    });
    const undone = await undoIn(id);
    assert.ok(undone.keptInUse.includes("Double"));
    assert.ok((await theirs(id)).id !== "double");
  });

  it("keeps a season for its campers alone", async () => {
    const id = await copied();
    const [camper] = camp.kept("campers");
    assert.ok(camper);
    camp.keep([
      { kind: "campers", id: "new", row: { ...camper, id: "new", season: id } }
    ]);
    const undone = await undoIn(id);
    assert.deepEqual(undone.keptInUse, ["Next summer"]);
    assert.equal(undone.seasonRemoved, false);
  });
});

describe("a second import won't take out an activity in", () => {
  let id: string;
  const refused = async (sentence: string): Promise<void> => {
    const { seen } = (await ask("ImportController.getLastYearToReview", {
      seasonId: SEASON,
      campId: "camp"
    })) as Read;
    const { inUse } = (await ask("ImportController.getImported", {
      seasonId: SEASON
    })) as { inUse: Readonly<Record<string, string>> };
    assert.equal(inUse[id], sentence);
    await assert.rejects(
      ask("ImportController.saveSetup", {
        plan: JSON.stringify({
          seasonId: SEASON,
          seen,
          files: "x.xlsx",
          removals: [{ id, name: "Kites" }]
        })
      }),
      says(`${sentence}, so it can't be removed. Nothing was saved.`)
    );
  };
  beforeEach(async () => {
    await save([activity("Kites")]);
    id = named((await camp.setup(SEASON)).activities, "Kites").id;
  });

  it("a special day's schedule", async () => {
    await put(special("specialDays", planOf("g00", id)));
    await refused("Kites is in Field Day's plan");
  });
  it("a special event's schedule", async () => {
    await put(special("specialEvents", planOf("g00", id)));
    await refused("Kites is in Field Day's plan");
  });
  it("the special day a published schedule was published with", async () => {
    weekKept();
    camp.keep([
      {
        kind: "publishedSpecials",
        id: "mine",
        row: {
          id: "mine",
          specials: [
            {
              kind: "D",
              id: "gone",
              name: "Field Day",
              notes: null,
              date: "2026-07-07",
              plan: planOf("g00", id)
            }
          ]
        }
      }
    ]);
    await refused("Kites is on Mine");
    // And Undo keeps it, as no one special day's: that one may be gone.
    const { lastImport } = (await ask("ImportController.getSetupToReview", {
      seasonId: SEASON,
      campId: "camp"
    })) as Read;
    undid(await undo(String(lastImport?.["Id"])), { keptInUse: ["Kites"] });
  });
});
