/**
 * Special days, special events and linked choices an import brings in, and their Undo, over the medium
 * made-up camp. The rules are the Apex tests' of the same calls (ImportListSpecialTest,
 * ImportSpecialDayTest, ImportElectivesTest); the sentences are Salesforce's, stated here by hand.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/camp.ts";
import type { RowChange } from "../../screens/records/setup.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  tab
} from "./app-doors.ts";
import { replyTo } from "./engine.ts";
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

const FILE = fileOf(campWithTimes("medium"));
const SEASON = "season";
const CHUGIM = "a0K5g00000Chug1";
const UNREADABLE = "The import could not be read. Start it again.";
let camp: CampInTab;
beforeEach(() => {
  camp = campInThisTab(FILE, tab());
  answerWith(doorOver(camp));
});

interface SpecialSaved extends Saved {
  readonly seeded: Fields | null;
}
const now = () => camp.setup(SEASON);
const put = async (...rows: object[]): Promise<void> => {
  await camp.changeSetup(() => ({ rows: rows as RowChange[] }), { of: SEASON });
};
/** Refused in these words, with nothing kept. */
const refused = async (
  saving: Promise<unknown>,
  why: string
): Promise<void> => {
  const before = JSON.stringify(await setup());
  await assert.rejects(saving, says(why));
  assert.equal(JSON.stringify(await setup()), before);
};

describe("the Special events screen's list", () => {
  type Sent = Readonly<Record<string, unknown>>;
  const special = (kind: string, name: string, refs: Fields = {}): Sent => ({
    kind,
    key: `SpecialItem:${kind}:${name}`,
    fields: { Name: name, Notes__c: null },
    refs
  });
  const save = async (
    records: readonly Sent[],
    call = "saveList"
  ): Promise<SpecialSaved> => {
    const { seen } = (await ask("ImportController.getSetupToReview", {
      seasonId: SEASON,
      campId: "camp"
    })) as Read;
    return (await ask(`ImportController.${call}`, {
      plan: JSON.stringify({ seasonId: SEASON, seen, files: "s.csv", records })
    })) as SpecialSaved;
  };
  const place: Sent = {
    kind: "Location",
    key: "Location:Amphitheater",
    fields: { Name: "Amphitheater", GroupsThatFit__c: 1 }
  };

  it("SPECIAL-2.3, 2.6: adds events at their place, and special days started from the regular day", async () => {
    const before = await setup();
    const saved = await save([
      special("SpecialEvent", "Talent Show", {
        Location__c: "Location:Amphitheater"
      }),
      special("SpecialDay", "Color War"),
      special("SpecialDay", "Field Day"),
      place
    ]);
    assert.deepEqual(saved.added, {
      Location: 1,
      SpecialDay: 2,
      SpecialEvent: 1
    });
    assert.deepEqual(saved.seeded, {
      program: "Day Camp",
      timeBlocks: 6,
      broughtIn: ["Lunch"],
      notEveryDay: ["Cabin Clean-Up", "Cabin Visit"],
      notEveryWeek: ["Flag Raising"],
      otherTimes: [],
      slotTaken: []
    });
    const { specialDays, specialEvents, locations } = await now();
    const [war, field] = specialDays;
    assert.equal(war?.plan?.revision, 1);
    assert.equal(war.plan.groups.length, 11);
    assert.deepEqual(field?.plan, war.plan);
    assert.deepEqual(
      specialEvents.map(({ name, location, plan }) => [name, location, plan]),
      [["Talent Show", named(locations, "Amphitheater").id, null]]
    );
    // Their schedules are the import's own, and use nothing of it.
    undid(await undo(saved.importId), { removed: 4 });
    assert.deepEqual(await setup(), before);
  });

  it("starts a special day from the regular day as the same worksheet leaves it", async () => {
    const { seeded } = await save(
      [
        special("SpecialDay", "Color War"),
        {
          kind: "FixedActivity",
          key: "Snack",
          fields: { Name: "Snack", Length__c: 1 },
          refs: { Program__c: "p2", TimeBlock__c: "b1" }
        }
      ],
      "saveWorkbook"
    );
    assert.deepEqual(seeded?.["broughtIn"], ["Lunch", "Snack"]);
  });

  it("changes only notes and an event's place, and never renames one or places a special day", async () => {
    await save([
      place,
      special("SpecialDay", "Color War"),
      special("SpecialEvent", "Carnival")
    ]);
    const { specialDays, specialEvents, locations } = await now();
    const [day, event] = [specialDays[0]?.id, specialEvents[0]?.id];
    const at = named(locations, "Amphitheater").id;
    const change = (
      kind: string,
      id: unknown,
      fields: Fields,
      refs: Fields = {}
    ): Sent => ({
      kind,
      id,
      fields,
      refs,
      seen: {
        fields: { Name: "Carnival", Notes__c: null },
        refs: { Location__c: null }
      }
    });
    await refused(
      save([change("SpecialEvent", event, { Name: "Fair" })]),
      UNREADABLE
    );
    await refused(
      save([change("SpecialDay", day, {}, { Location__c: at })]),
      UNREADABLE
    );
    await refused(
      save([change("SpecialEvent", "elsewhere", { Notes__c: "Moved" })]),
      "The import refers to something that is not in this season. Start it again."
    );
    const saved = await save([
      change("SpecialDay", day, { Notes__c: "Wear team colors" }),
      change("SpecialEvent", event, {}, { Location__c: at })
    ]);
    assert.deepEqual(saved.changed, { SpecialDay: 1, SpecialEvent: 1 });
    // It added none, so there is nothing to say of what one started from.
    assert.equal(saved.seeded, null);
    const later = await now();
    assert.equal(later.specialDays[0]?.notes, "Wear team colors");
    assert.deepEqual(later.specialDays[0].plan, specialDays[0]?.plan);
    assert.equal(later.specialEvents[0]?.location, at);
    undid(await undo(saved.importId), { restored: 2 });
    const { specialDays: days, specialEvents: events } = await now();
    assert.deepEqual([days, events], [specialDays, specialEvents]);
  });

  it("SPECIAL-2.8: Undo keeps one worked on since, or put on a day", async () => {
    const { importId } = await save([
      special("SpecialDay", "Maccabiah"),
      special("SpecialDay", "Field Day"),
      special("SpecialDay", "Beach Day"),
      special("SpecialEvent", "Talent Show"),
      special("SpecialEvent", "Campfire"),
      special("SpecialEvent", "Bonfire")
    ]);
    const { specialDays, specialEvents } = await now();
    const field = named(specialDays, "Field Day");
    const fire = named(specialEvents, "Bonfire");
    const onDay = (day: string, on: object): object => ({
      do: "add",
      kind: "specialDates",
      row: {
        id: day,
        week: "w2",
        day,
        specialDay: null,
        specialEvent: null,
        ...on
      }
    });
    await put(
      {
        do: "change",
        kind: "specialDays",
        row: { ...field, plan: { ...field.plan, revision: 2 } }
      },
      {
        do: "change",
        kind: "specialEvents",
        row: { ...fire, plan: field.plan }
      },
      onDay("Monday", { specialDay: named(specialDays, "Beach Day").id }),
      onDay("Tuesday", { specialEvent: named(specialEvents, "Campfire").id })
    );
    undid(await undo(importId), {
      removed: 2,
      keptInUse: ["Field Day", "Beach Day", "Campfire", "Bonfire"]
    });
  });

  it("saves none of it when the core can't say what a special day starts from", async () => {
    camp = campInThisTab(FILE, tab(), (request) =>
      request.includes("startSpecialDay")
        ? Promise.reject(new Error("no answer"))
        : Promise.resolve(replyTo(request))
    );
    answerWith(doorOver(camp));
    await assert.rejects(save([place, special("SpecialDay", "Color War")]));
    const { locations, specialDays } = await now();
    assert.deepEqual(specialDays, []);
    assert.ok(!locations.some(({ name }) => name === "Amphitheater"));
  });
});

const saveSetup = async (plan: object): Promise<SpecialSaved> => {
  const { seen } = (await ask("ImportController.getLastYearToReview", {
    seasonId: SEASON,
    campId: "camp"
  })) as Read;
  return (await ask("ImportController.saveSetup", {
    plan: JSON.stringify({
      seasonId: SEASON,
      seen,
      files: "last.xlsx",
      ...plan
    })
  })) as SpecialSaved;
};
const activity = (name: string, more: Fields = {}): Fields => ({
  key: `A|${name}`,
  id: null,
  name,
  length: 1,
  min: 0,
  max: 1,
  groupsAtOnce: 1,
  who: [],
  sortOrder: 30,
  ...more
});

describe("last year's day with its own time blocks", () => {
  const GRID = {
    b: [
      ["b1", "Short 1", "09:00", "09:45"],
      ["b2", "Short 2", "10:00", "10:45"]
    ],
    g: [
      ["G|Yaks", "Yaks"],
      ["g00", "Theirs"]
    ],
    i: [
      ["A", "A|Kites", "Kites"],
      ["S", "", "Snack"]
    ],
    r: ["1,2", ",1"]
  };
  const day = (more: object = {}): object => ({
    key: "SpecialDay:Friday",
    id: null,
    name: "Week 1 Friday",
    weekId: "w2",
    day: "Friday",
    grid: GRID,
    ...more
  });
  const WITH_FRIDAY = {
    locations: [{ key: "L|Pitch", id: null, name: "Pitch", groupsThatFit: 2 }],
    groups: [
      { key: "G|Yaks", id: null, divisionKey: "div1", name: "Yaks" },
      { key: "G|Elks", id: null, divisionKey: "div1", name: "Elks" }
    ],
    activities: [activity("Kites", { locationKey: "L|Pitch" })],
    specialDays: [day()]
  };
  const alone = (...days: object[]): object => ({
    ...WITH_FRIDAY,
    specialDays: days
  });

  it("INGEST-4.3: is a special day on that day, with its own time blocks and cells, and Undo takes it all away", async () => {
    const before = await setup();
    const { timeBlocks } = await now();
    const { added, importId, seeded } = await saveSetup(WITH_FRIDAY);
    assert.deepEqual(added, {
      Group: 2,
      Location: 1,
      Activity: 1,
      SpecialDay: 1
    });
    assert.equal(seeded, null);
    const later = await now();
    assert.deepEqual(later.timeBlocks, timeBlocks);
    const [friday] = later.specialDays;
    assert.equal(friday?.name, "Week 1 Friday");
    assert.deepEqual(friday.plan, {
      revision: 1,
      blocks: GRID.b.map(([id, name, startTime, endTime]) => ({
        id,
        name,
        startTime,
        endTime
      })),
      groups: [
        { id: named(later.groups, "Yaks").id, name: "Yaks" },
        { id: "g00", name: "Theirs" }
      ],
      items: [
        { kind: "A", id: named(later.activities, "Kites").id, name: "Kites" },
        { kind: "S", id: null, name: "Snack" }
      ],
      rows: ["1,2", ",1"]
    });
    assert.deepEqual(
      later.specialDates.map(({ week, day: on, specialDay, specialEvent }) => [
        week,
        on,
        specialDay,
        specialEvent
      ]),
      [["w2", "Friday", friday.id, null]]
    );
    undid(await undo(importId), { removed: 5 });
    assert.deepEqual(await setup(), before);
  });

  it("INGEST-4.20: is refused, and nothing kept, with a time block or a group in it twice", async () => {
    const before = await setup();
    const [[block], [group]] = [GRID.b, GRID.g];
    for (const twice of [
      { b: [block, ["b1", "Early", "10:00", "10:45"]] },
      { g: [group, ["G|Yaks", "Theirs"]] }
    ]) {
      await refused(
        saveSetup(alone(day({ grid: { ...GRID, ...twice } }))),
        "This schedule can't be saved as it is here. Reload the page."
      );
      assert.deepEqual(await setup(), before);
    }
  });

  it("INGEST-4.12: is one special day on that day of every week that has it", async () => {
    await put({
      do: "add",
      kind: "weeks",
      row: {
        id: "next",
        name: "Week After",
        startDate: "2026-07-13",
        endDate: "2026-07-17",
        sortOrder: null
      }
    });
    const { added } = await saveSetup(
      alone(day({ also: [{ weekId: "next" }] }))
    );
    assert.equal(added["SpecialDay"], 1);
    const { specialDays, specialDates } = await now();
    assert.equal(specialDays.length, 1);
    assert.deepEqual(
      specialDates.map(({ week, day: on }) => `${week} ${on}`).sort(),
      ["next Friday", "w2 Friday"]
    );
  });

  it("is kept by Undo once a person saved its schedule, with its day and all it uses", async () => {
    const { importId } = await saveSetup(WITH_FRIDAY);
    const [friday] = (await now()).specialDays;
    assert.ok(friday?.plan);
    await put({
      do: "change",
      kind: "specialDays",
      row: { ...friday, plan: { ...friday.plan, revision: 2 } }
    });
    undid(await undo(importId), {
      removed: 1,
      keptInUse: [
        "Week 1 Friday",
        "Kites (Week 1 Friday uses it)",
        "Pitch (Week 1 Friday uses it)",
        "Yaks (Week 1 Friday uses it)"
      ]
    });
    assert.equal((await now()).specialDates.length, 1);
  });

  it("is kept by Undo on every day it is on once a person put it on another", async () => {
    const { importId } = await saveSetup(WITH_FRIDAY);
    const [friday] = (await now()).specialDays;
    await put({
      do: "add",
      kind: "specialDates",
      row: {
        id: "by hand",
        week: "w2",
        day: "Monday",
        specialDay: friday?.id,
        specialEvent: null
      }
    });
    // What a person changed is said so, and who uses it.
    const { groups, activities } = await now();
    const yaks = named(groups, "Yaks");
    await byHand("Group", yaks.id, { Name: "Yaks" }, { Name: "Big Yaks" });
    // A week built with it too: it is still the special day that says why.
    const kites = named(activities, "Kites").id;
    camp.keep([
      {
        kind: "schedules",
        id: "mine",
        row: {
          id: "mine",
          program: "p2",
          week: "w2",
          status: "Version",
          origin: "Manual",
          name: "Mine",
          revision: 1,
          option: null,
          notes: null,
          days: [
            {
              date: "2026-07-07",
              blocks: [
                { id: "b1", name: "A", startTime: "09:00", endTime: "09:45" }
              ],
              groups: [{ id: "g00", name: "Theirs" }],
              items: [{ kind: "A", id: kites, name: "Kites" }],
              rows: ["1"],
              locks: []
            }
          ]
        }
      }
    ]);
    undid(await undo(importId), {
      removed: 1,
      keptEdited: ["Big Yaks (Week 1 Friday uses it)"],
      keptInUse: [
        "Week 1 Friday",
        "Kites (Week 1 Friday uses it)",
        "Pitch (Week 1 Friday uses it)"
      ]
    });
    assert.deepEqual(
      (await now()).specialDates.map(({ day: on }) => on).sort(),
      ["Friday", "Monday"]
    );
  });

  it("INGEST-4.6: refuses the whole import when that day has a special day by now, or would have two", async () => {
    await refused(
      saveSetup(alone(day(), day({ key: "again", name: "Other" }))),
      "Two of the files' days would be the same day's special day. Nothing was saved."
    );
    await put(
      {
        do: "add",
        kind: "specialDays",
        row: {
          id: "war",
          name: "Color War",
          notes: null,
          plan: null,
          sortOrder: null
        }
      },
      {
        do: "add",
        kind: "specialEvents",
        row: {
          id: "fair",
          name: "Fair",
          notes: null,
          plan: null,
          sortOrder: null,
          location: null
        }
      },
      {
        do: "add",
        kind: "specialDates",
        row: {
          id: "on",
          week: "w2",
          day: "Friday",
          specialDay: "war",
          specialEvent: null
        }
      },
      {
        do: "add",
        kind: "specialDates",
        row: {
          id: "too",
          week: "w2",
          day: "Thursday",
          specialDay: null,
          specialEvent: "fair"
        }
      }
    );
    await refused(
      saveSetup(WITH_FRIDAY),
      "Friday of that week now has Color War, added after these files were read. Nothing was saved."
    );
    // An event takes no day.
    await saveSetup(alone(day({ day: "Thursday" })));
  });

  it("is no bigger than one schedule, and its name no longer than a name", async () => {
    const TOO_BIG =
      "That file is too big to be one schedule. Check it is the right file.";
    const many = Array.from({ length: 151 }, (_, i) => ({
      key: `G|${String(i)}`,
      id: null,
      divisionKey: "D|Big",
      name: `Bunk ${String(i)}`
    }));
    const wide = (blocks: number, groups: number): object => ({
      b: Array.from({ length: blocks }, (_, i) => [
        `b${String(i)}`,
        `Block ${String(i)}`,
        `${String(6 + Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`,
        `${String(6 + Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15 + 10)}`
      ]),
      g: many.slice(0, groups).map(({ key, name }) => [key, name]),
      i: [],
      r: Array.from({ length: groups }, () => ",".repeat(blocks - 1))
    });
    const having = (blocks: number, groups: number, name = "Friday") =>
      saveSetup({
        // A program of their own, where no lunch has to fit them.
        programs: [{ key: "PM", id: null, name: "Big", days: ["Monday"] }],
        divisions: [{ key: "D|Big", id: null, programKey: "PM", name: "Big" }],
        groups: many,
        specialDays: [day({ grid: wide(blocks, groups), name })]
      });
    await refused(having(41, 1), TOO_BIG);
    await refused(having(1, 151), TOO_BIG);
    await having(40, 150, "x".repeat(90));
    assert.equal((await now()).specialDays[0]?.name, "x".repeat(80));
  });

  it("is what the screen sends, or nothing is saved", async () => {
    for (const more of [
      { day: "Someday" },
      { day: null },
      { grid: null },
      { grid: { ...GRID, r: ["1,2"] } },
      { grid: { ...GRID, r: ["9,2", ",1"] } },
      { weekKey: "2026-07-06" }
    ]) {
      await refused(saveSetup(alone(day(more))), UNREADABLE);
    }
    for (const more of [
      { weekId: "elsewhere" },
      { also: [{ weekId: "elsewhere" }] },
      {
        grid: {
          ...GRID,
          g: [
            ["elsewhere", "X"],
            ["g00", "Y"]
          ]
        }
      }
    ]) {
      await refused(
        saveSetup(alone(day(more))),
        "The import refers to something that is not in this season. Start it again."
      );
    }
  });
});

describe("a double period read as a linked choice", () => {
  const times = [
    { weekday: "Tuesday", blockKey: "b1" },
    { weekday: "Tuesday", blockKey: "b2" }
  ];
  const linked = (name: string, more: Fields = {}): Fields => ({
    key: `C|${name}`,
    id: null,
    name,
    setKey: "S|New",
    offeringKey: `O|${name}`,
    sortOrder: 1,
    times,
    ...more
  });
  const plan = (...linkedChoices: object[]): object => ({
    activities: [activity("Fishing"), activity("Hiking")],
    electiveSets: [{ key: "S|New", id: null, name: "Late Choices" }],
    offerings: ["Fishing", "Hiking"].map((name) => ({
      key: `O|${name}`,
      id: null,
      setKey: "S|New",
      activityKey: `A|${name}`
    })),
    linkedChoices,
    guessed: linkedChoices.map((one) => ({
      key: (one as Fields)["key"],
      fields: ["periods"]
    }))
  });
  /** The camp's own aside. */
  const theirs = () =>
    camp
      .kept("linkedChoices")
      .filter(({ electiveSet }) => electiveSet !== CHUGIM);

  it("is saved for all, with its periods, and marked for a look; Undo takes it away", async () => {
    const before = [await setup(), camp.kept("linkedChoices")];
    const { added, importId } = await saveSetup(
      plan(linked("Fishing"), linked("Hiking", { sortOrder: 2 }))
    );
    assert.equal(added["LinkedChoice"], 2);
    const { electiveSets, offerings, activities } = await now();
    const set = named(electiveSets, "Late Choices").id;
    const fishing = named(activities, "Fishing").id;
    const [first, second] = theirs();
    assert.deepEqual(first, {
      id: first?.id,
      name: "Fishing",
      electiveSet: set,
      offering: offerings.find((one) => one.activity === fishing)?.id,
      appliesTo: "All",
      sortOrder: 1,
      divisions: [],
      periods: [
        { weekday: "Tuesday", timeBlock: "b1" },
        { weekday: "Tuesday", timeBlock: "b2" }
      ]
    });
    assert.deepEqual([second?.name, second?.sortOrder], ["Hiking", 2]);
    const guess = camp
      .kept("learned")
      .find(({ guess: about }) => about === `${first.id}|periods`);
    assert.match(guess?.question ?? "", /LinkedChoice\|late choices\|fishing/i);
    assert.match(guess?.answer ?? "", /tuesday\/.+tuesday\//i);
    undid(await undo(importId), { removed: 7 });
    assert.deepEqual([await setup(), camp.kept("linkedChoices")], before);
  });

  it("is remembered with its own periods, not another's", async () => {
    await saveSetup(
      plan(
        linked("Fishing"),
        linked("Hiking", {
          times: times.map((time) => ({ ...time, weekday: "Thursday" }))
        })
      )
    );
    const guesses = camp.kept("learned");
    for (const [name, day, other] of [
      ["Fishing", /tuesday/i, /thursday/i],
      ["Hiking", /thursday/i, /tuesday/i]
    ] as const) {
      const { id } = named(theirs(), name);
      const answer =
        guesses.find(({ guess }) => guess === `${id}|periods`)?.answer ?? "";
      assert.match(answer, day);
      assert.doesNotMatch(answer, other);
    }
  });

  it("stays, with its offering and its set, once a period was added by hand", async () => {
    const { importId } = await saveSetup(
      plan(linked("Fishing"), linked("Hiking"))
    );
    const hiking = named(theirs(), "Hiking");
    camp.keep([
      {
        kind: "linkedChoices",
        id: hiking.id,
        row: {
          ...hiking,
          periods: [...hiking.periods, { weekday: "Thursday", timeBlock: "b3" }]
        }
      }
    ]);
    undid(await undo(importId), {
      removed: 3,
      keptInUse: ["Hiking", "Hiking", "Late Choices", "Hiking"]
    });
    assert.deepEqual(
      theirs().map(({ name }) => name),
      ["Hiking"]
    );
  });

  it("is only ever added, whole, to an offering of its own set", async () => {
    const [own] = (await now()).offerings;
    assert.equal(own?.electiveSet, CHUGIM);
    await refused(
      saveSetup(plan(linked("Fishing", { offeringKey: own.id }))),
      "This offering is in a different elective set than the linked choice."
    );
    for (const more of [
      { name: " " },
      { name: "x".repeat(81) },
      { times: [{ weekday: "Someday", blockKey: "b1" }] },
      { id: "there" }
    ]) {
      await refused(saveSetup(plan(linked("Fishing", more))), UNREADABLE);
    }
    await refused(
      saveSetup(
        plan(
          linked("Fishing", {
            times: [{ weekday: "Tuesday", blockKey: "elsewhere" }]
          })
        )
      ),
      "The import refers to something that is not in this season. Start it again."
    );
  });
});

describe("what last year's weeks name and no one has set up", () => {
  const week = (name: string, items: string[][]): object => ({
    programKey: "p2",
    weekId: "w2",
    name,
    days: [
      {
        date: "2026-07-06",
        grid: {
          b: [["b1", "Period 1", "09:00", "09:45"]],
          g: items.map((_, i) => [`g0${String(i)}`, "Theirs"]),
          i: items,
          r: items.map((_, i) => String(i + 1))
        }
      }
    ]
  });
  const noted = async (): Promise<unknown> =>
    (
      (await ask("RootsController.getTable", { seasonId: SEASON })) as {
        noted: unknown;
      }
    ).noted;
  const setItUp = (kind: string, name: string): Promise<unknown> =>
    ask("SpecialPlacingController.setUpNamed", {
      seasonId: SEASON,
      kind,
      name
    });

  it("SPECIAL-1.4: is offered on Roots, each once, until it is set up or the import undone", async () => {
    assert.deepEqual(await noted(), []);
    const { importId } = await saveSetup({
      versions: [
        week("First", [
          ["T", "", " Zoo Trip "],
          ["S", "", "Carnival"],
          ["E", "", "Chugim Plus"],
          ["A", "", "Archery Plus"],
          ["A", "a0", "Theirs"]
        ]),
        week("Second", [
          ["T", "", "zoo  trip"],
          ["D", "", "Field Day"]
        ])
      ]
    });
    const [zoo, carnival, field] = [
      { kind: "T", name: "Zoo Trip" },
      { kind: "S", name: "Carnival" },
      { kind: "D", name: "Field Day" }
    ];
    assert.deepEqual(await noted(), [zoo, carnival, field]);
    await setItUp("S", "Carnival");
    assert.deepEqual(await noted(), [zoo, field]);
    await setItUp("T", "ZOO TRIP");
    assert.deepEqual(await noted(), [field]);
    // A week it is restored to holds the same cells, and is the camp's own.
    const versions = (await ask("SchedulesController.getVersions", {
      programId: "p2",
      weekId: "w2"
    })) as { id: string; name: string }[];
    const { schedule: draft } = (await ask(
      "ManualBuildController.startBlankWeek",
      { programId: "p2", weekId: "w2" }
    )) as { schedule: { schedule: { id: string }; revisions: string } };
    const isRestored = await ask("ManualBuildController.restoreVersion", {
      scheduleId: draft.schedule.id,
      versionId: versions.find((one) => one.name === "Second")?.id,
      seenRevisions: draft.revisions
    });
    assert.ok(isRestored);
    await undo(importId);
    assert.deepEqual(await noted(), []);
  });
});
