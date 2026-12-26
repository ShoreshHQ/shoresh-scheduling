/**
 * Every setup call the app's door answers (app/door/setup.ts), asked as today's screens ask it, over
 * the medium made-up camp. The sentences are the ones Salesforce says, stated here by hand.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, it } from "node:test";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/camp.ts";
import { MOST_NOTES } from "../../screens/records/setup.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  hereIn,
  tab,
  OPEN_SEASON,
  withoutSeats
} from "./app-doors.ts";

const OBJECTS = path.resolve(
  import.meta.dirname,
  "../../force-app/main/default/objects"
);
const CAMP = campWithTimes("medium");
const MEDIUM = fileOf(CAMP);
let camp: CampInTab;

interface Saved {
  readonly id: string | null;
  readonly changed: readonly string[];
  readonly [more: string]: unknown;
}
const saveRow = async (
  object: string,
  fields: object,
  more: object = {}
): Promise<Saved> =>
  (await ask("SetupTablesController.saveRow", {
    record: { sobjectType: `${object}__c`, ...fields },
    ...more
  })) as Saved;
/** A new row, by its id. */
const added = async (
  object: string,
  fields: object,
  extras?: object
): Promise<string> => {
  const { id } = await saveRow(object, fields, { extras });
  assert.ok(id);
  return id;
};
const removed = (recordId: string): Promise<unknown> =>
  ask("SeasonSetupController.deleteRecord", { recordId });
const asked = async (recordId: string): Promise<Record<string, unknown>> =>
  (await ask("SeasonSetupController.deletePreview", { recordId })) as Record<
    string,
    unknown
  >;
const says = (sentence: string | RegExp) => (error: unknown) => {
  const { body } = error as { body?: { message: string } };
  assert.ok(body, String(error));
  if (typeof sentence === "string") {
    assert.equal(body.message, sentence);
  } else {
    assert.match(body.message, sentence);
  }
  return true;
};
const byId = <T extends { readonly id: string }>(
  rows: readonly T[],
  id: string
): T => {
  const row = rows.find((one) => one.id === id);
  assert.ok(row, id);
  return row;
};
const RELOAD = "Reload the page.";

beforeEach(() => {
  camp = campInThisTab(MEDIUM, tab());
  answerWith(doorOver(camp));
});

describe("a row of a setup table", () => {
  it("can be added, changed and deleted, of every kind a screen has", async () => {
    const [timeBlock] = CAMP.timeBlocks;
    const [division] = CAMP.divisions;
    assert.ok(timeBlock && division);
    const inSeason = { Season__c: "season" };
    const inProgram = { Program__c: "p2" };
    const kinds: [string, object, object][] = [
      [
        "Week",
        {
          ...inSeason,
          Name: "Late",
          StartDate__c: "2026-08-10",
          EndDate__c: "2026-08-14"
        },
        { Name: "Later", EndDate__c: "2026-08-13" }
      ],
      ["Program", { ...inSeason, Name: "Teens" }, { Name: "Travel" }],
      ["Division", { ...inProgram, Name: "Oldest" }, { Name: "Eldest" }],
      [
        "Group",
        { Division__c: division.id, Name: "Newts" },
        { Name: "Newt", Availability__c: "MorningOnly" }
      ],
      [
        "TimeBlock",
        {
          ...inProgram,
          Name: "Last",
          StartTime__c: "16:00:00.000Z",
          EndTime__c: "16:45:00.000Z"
        },
        { Name: "Very last", EndTime__c: 60_000 * 60 * 17 }
      ],
      ["LocationType", { ...inSeason, Name: "Water" }, { Name: "Waterfront" }],
      [
        "Location",
        { ...inSeason, Name: "Dock", Area__c: "Lake", Notes__c: "Slippery" },
        { Name: "Pier", GroupsThatFit__c: 3, Notes__c: null }
      ],
      [
        "StaffMember",
        { ...inSeason, Name: "Robin Example", Notes__c: "Tuesdays" },
        { Name: "Robin Sample" }
      ],
      [
        "Activity",
        { ...inSeason, Name: "Kites" },
        { Length__c: 2, Priority__c: "High", Outdoor__c: true }
      ],
      [
        "FixedActivity",
        { ...inProgram, Name: "Line-Up", TimeBlock__c: "b1" },
        { Name: "Flag", EarlyDay__c: "Friday", EarlyBlocks__c: 1 }
      ],
      [
        "RecurringActivity",
        { ...inProgram, Name: "Song", TimeBlock__c: "b3", Tuesday__c: true },
        { Name: "Songs", Wednesday__c: false }
      ],
      [
        "ElectiveSet",
        { ...inSeason, Name: "Clubs", TimeBlock__c: "b0", Monday__c: true },
        { Name: "Club time", Thursday__c: true }
      ],
      [
        "SpecialEvent",
        { ...inSeason, Name: "Fair", Location__c: "loc0", Notes__c: "Tents" },
        { Name: "Big Fair", Location__c: null, Notes__c: null }
      ]
    ];
    const whole = async (): Promise<string> =>
      JSON.stringify(await ask("SeasonSetupController.getSeasonSetupInCamp"));
    const before = await whole();
    for (const [object, fields, changes] of kinds) {
      const id = await added(object, fields);
      const row = async (): Promise<Record<string, unknown>> => {
        const [, found] =
          new RegExp(`(\\{"Id":"${id}"[^{}]*)`).exec(await whole()) ?? [];
        assert.ok(found, `${object} isn't in setup`);
        return JSON.parse(`${found.replace(/,"\w+":\[?$/, "")}}`) as Record<
          string,
          unknown
        >;
      };
      const first = await row();
      for (const [name, value] of Object.entries(fields)) {
        if (name !== "Season__c" && !name.endsWith("Time__c")) {
          assert.equal(first[name], value, `${object}.${name}`);
        }
      }
      const seen = Object.fromEntries(
        Object.keys(changes).map((name) => [name, first[name] ?? null])
      );
      assert.deepEqual(
        await saveRow(object, { Id: id, ...changes }, { seen }),
        { id, changed: [] },
        object
      );
      const second = await row();
      for (const [name, value] of Object.entries(changes)) {
        assert.equal(second[name] ?? null, value, `${object}.${name}`);
      }
      await removed(id);
      assert.equal(
        await whole(),
        before,
        `${object} is gone, and nothing else`
      );
    }
  });

  it("starts as Salesforce starts one, with what a screen left out", async () => {
    const activity = await added("Activity", {
      Season__c: "season",
      Name: "Kites"
    });
    const program = await added("Program", {
      Season__c: "season",
      Name: "Teens"
    });
    const { activities, programs } = await camp.setup(OPEN_SEASON);
    const { sortOrder, ...kites } = byId(activities, activity);
    assert.equal(sortOrder, null);
    assert.deepEqual(kites, {
      id: activity,
      name: "Kites",
      location: null,
      length: 1,
      timesPerWeekMin: 1,
      timesPerWeekMax: 1,
      noWeeklyMax: false,
      groupsAtOnce: 1,
      noGroupLimit: false,
      sameDivisionOnly: false,
      priority: "Low",
      earlyWeekCount: null,
      earlyWeekByDay: null,
      outdoor: false,
      rainPlan: null
    });
    assert.deepEqual(byId(programs, program).days, [
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday"
    ]);
  });

  it("is never written over what someone else changed, and their change is shown", async () => {
    const change = (Name: string, seen: string): Promise<Saved> =>
      saveRow(
        "Location",
        { Id: "loc0", Name, GroupsThatFit__c: 7 },
        { seen: { Name: seen, GroupsThatFit__c: 99 } }
      );
    const { name, groupsThatFit } = byId(
      (await camp.setup(OPEN_SEASON)).locations,
      "loc0"
    );
    assert.deepEqual(await change("Mine", "Not it"), {
      id: null,
      changed: ["Name", "GroupsThatFit__c"],
      theirs: { Id: "loc0", Name: name, GroupsThatFit__c: groupsThatFit }
    });
    assert.equal(
      byId((await camp.setup(OPEN_SEASON)).locations, "loc0").name,
      name
    );
  });

  it("is refused in today's words, and nothing is changed", async (t) => {
    t.mock.method(console, "error", () => undefined);
    const CANT = "These screens can't save that.";
    const CHANGE = "These screens can't change that.";
    const before = await camp.setup(OPEN_SEASON);
    const seen = { Name: "Acorns" };
    const group = { Id: "g00", Name: "Owls" };
    const cases: [string | RegExp, string, object, object?][] = [
      ["This copy can't save that yet.", "Camp", { Name: "Another" }],
      [CANT, "Schedule", { Name: "Another" }],
      [CANT, "Group", group],
      [CANT, "Group", group, { seen: {} }],
      [CANT, "Activity", group, { seen }],
      [
        CHANGE,
        "Activity",
        { Id: "a0", Notes__c: "x" },
        { seen: { Notes__c: null } }
      ],
      [CHANGE, "Division", { Id: "div1", Program__c: "p2" }, { seen: {} }],
      [
        '"Owls" was deleted by someone else.',
        "Group",
        { ...group, Id: "nobody" },
        { seen }
      ],
      [
        "This was deleted by someone else.",
        "Week",
        { Id: "nobody", EndDate__c: "2026-07-09" },
        { seen: { EndDate__c: null } }
      ],
      [/required is blank/, "Group", { ...group, Name: " " }, { seen }],
      [
        CANT,
        "Group",
        group,
        { seen, extras: { weeksOff: [{ target: "g01", week: "w2" }] } }
      ],
      [CANT, "Group", group, { seen, extras: { weeksBackOn: ["we2"] } }],
      [
        CANT,
        "Group",
        group,
        { seen, extras: { who: [{ target: "g00", targets: [] }] } }
      ],
      [
        "These screens can't save week ticks for that.",
        "Division",
        { Id: "div1", Name: "Owls" },
        {
          seen: { Name: byId(before.divisions, "div1").name },
          extras: { weeksOff: [{ target: "div1", week: "w2" }] }
        }
      ],
      [/^Nothing was saved/, "Group", group, { seen, extras: { someday: 1 } }]
    ];
    for (const [sentence, object, fields, more] of cases) {
      await assert.rejects(
        saveRow(object, fields, more),
        says(sentence),
        JSON.stringify([object, fields, more])
      );
    }
    await assert.rejects(
      ask("SetupTablesController.saveRow", { record: null }),
      says(CANT)
    );
    await assert.rejects(
      ask("SeasonSetupController.saveRecords", {
        records: [{ sobjectType: "Group__c", ...group }]
      }),
      says(CANT)
    );
    assert.deepEqual(await camp.setup(OPEN_SEASON), before);
  });

  it("takes the longest text Salesforce does, and refuses any longer in today's words", async () => {
    const season = { Season__c: "season" };
    const tooLong = (name: string): string =>
      `"${name}": Something typed is too long. Shorten it and save again.`;
    for (const object of [
      "Location",
      "Activity",
      "StaffMember",
      "SpecialDay",
      "SpecialEvent"
    ]) {
      const field = readFileSync(
        path.join(OBJECTS, `${object}__c/fields/Notes__c.field-meta.xml`),
        "utf8"
      );
      const most = Number(/<length>(\d+)</.exec(field)?.[1]);
      assert.ok(most > 0);
      if (object === "Activity") {
        // Its notes are saved in its details.
        assert.equal(most, MOST_NOTES);
        continue;
      }
      const before = await camp.setup(OPEN_SEASON);
      const notes = (length: number): object => ({
        ...season,
        Name: "Kites",
        Notes__c: "x".repeat(length)
      });
      await assert.rejects(
        added(object, notes(most + 1)),
        says(tooLong("Kites"))
      );
      assert.deepEqual(await camp.setup(OPEN_SEASON), before);
      await removed(await added(object, notes(most)));
    }
    const long = "x".repeat(81);
    for (const [object, fields] of [
      ["LocationType", { Name: long }],
      ["Location", { Name: long }],
      ["Location", { Name: "Dock", Area__c: long }]
    ] as const) {
      await assert.rejects(
        added(object, { ...season, ...fields }),
        says(tooLong(fields.Name)),
        object
      );
    }
  });

  it("never answers as saved a field it doesn't keep", async (t) => {
    t.mock.method(console, "error", () => undefined);
    await assert.rejects(
      saveRow(
        "Season",
        { Id: "season", Status__c: "Active" },
        { seen: { Status__c: "Planning" } }
      ),
      says("Nothing was saved: this copy can't keep all of that yet.")
    );
  });

  it("has a season in the status one starts in", async () => {
    const [season] = (await ask("SeasonSetupController.getSeasons")) as {
      Status__c: string;
    }[];
    assert.equal(season?.Status__c, "Planning");
  });

  it("shows locations by their type, and types in their own order", async () => {
    const season = { Season__c: "season" };
    const type = (Name: string, SortOrder__c?: number): Promise<string> =>
      added("LocationType", { ...season, Name, SortOrder__c });
    const [last, second, first] = [
      await type("Attic"),
      await type("Field", 2),
      await type("Water", 1)
    ];
    const at = (Name: string, LocationType__c: string): Promise<string> =>
      added("Location", { ...season, Name, LocationType__c });
    const placed = [
      await at("Loft", last),
      await at("Diamond", second),
      await at("Dock", first)
    ];
    const setup = (await ask("SeasonSetupController.getSeasonSetupInCamp")) as {
      locationTypes: { Id: string }[];
      locations: { Id: string }[];
    };
    assert.deepEqual(
      setup.locationTypes.map(({ Id }) => Id),
      [first, second, last]
    );
    const ids = setup.locations.map(({ Id }) => Id);
    assert.deepEqual(ids.slice(0, 3), placed.toReversed());
    assert.ok(ids.length > 3, "those with no type come last");
  });

  it("is saved with its weeks off and back on", async () => {
    const off = async (): Promise<(string | null)[]> =>
      (await camp.setup(OPEN_SEASON)).weekExceptions.map(({ group }) => group);
    const seen = { Name: "Acorns" };
    const row = { Id: "g00", Name: "Acorns" };
    const week = { target: "g00", week: "w2" };
    await saveRow("Group", row, { seen, extras: { weeksOff: [week] } });
    assert.ok((await off()).includes("g00"));
    // Marked again, it is still one mark.
    await saveRow("Group", row, { seen, extras: { weeksOff: [week] } });
    const marks = (await camp.setup(OPEN_SEASON)).weekExceptions.filter(
      ({ group }) => group === "g00"
    );
    assert.equal(marks.length, 1);
    await saveRow("Group", row, {
      seen,
      extras: { weeksBackOn: marks.map(({ id }) => id) }
    });
    assert.ok(!(await off()).includes("g00"));
    const id = await added(
      "Activity",
      { Season__c: "season", Name: "Kites" },
      { weeksOff: [{ row: 0, week: "w2" }] }
    );
    assert.ok(
      (await camp.setup(OPEN_SEASON)).weekExceptions.some(
        ({ activity }) => activity === id
      )
    );
  });

  it("is saved with who it is for, only over who was seen", async () => {
    const who = async (): Promise<(string | null)[]> =>
      (await camp.setup(OPEN_SEASON)).whoRows
        .filter(({ recurringActivity }) => recurringActivity === "rec1")
        .map(({ division, group }) => division ?? group)
        .sort();
    const save = (targets: string[], seenWho: string[]): Promise<Saved> =>
      saveRow(
        "RecurringActivity",
        { Id: "rec1", Name: "Cabin Clean-Up" },
        {
          seen: { Name: "Cabin Clean-Up" },
          extras: { who: [{ target: "rec1", targets }], seenWho }
        }
      );
    const conflict = await save(["div2"], ["g00"]);
    assert.equal(conflict.id, null);
    assert.deepEqual([...(conflict["theirWho"] as string[])].sort(), [
      "g00",
      "g01",
      "g02"
    ]);
    assert.deepEqual(await who(), ["g00", "g01", "g02"]);
    // The camp's own rule, asked after who was seen: the dock fits three.
    await assert.rejects(
      save(["div2", "g00"], ["g00", "g01", "g02"]),
      says(/^"Lake Dock" fits 3 Bunks at once, but "Cabin Clean-Up" would have/)
    );
    await saveRow(
      "Location",
      { Id: "loc3", GroupsThatFit__c: 9 },
      { seen: { GroupsThatFit__c: 3 } }
    );
    const kept = (await camp.setup(OPEN_SEASON)).whoRows.find(
      ({ group }) => group === "g00"
    );
    await save(["div2", "g00"], ["g00", "g01", "g02"]);
    assert.deepEqual(await who(), ["div2", "g00"]);
    assert.deepEqual(
      (await camp.setup(OPEN_SEASON)).whoRows.find(
        ({ group, recurringActivity }) =>
          group === "g00" && recurringActivity === "rec1"
      ),
      kept,
      "one that was there stays as it is"
    );
    await assert.rejects(
      save(["a0"], ["div2", "g00"]),
      says(/^Who it covers can only name \S+ and \S+\.$/)
    );
  });

  it("holds a group in no division alone, and gives the holder back on undo", async () => {
    const holderOf = async (id: string) => {
      const { groups, divisions } = await camp.setup(OPEN_SEASON);
      return byId(divisions, byId(groups, id).division);
    };
    const move = (to: string | null, from: string | null, extras = {}) =>
      saveRow(
        "Group",
        { Id: "g00", Division__c: to },
        { seen: { Division__c: from }, extras }
      );
    await move(null, "div1", { noDivisionProgram: "p2" });
    const holder = await holderOf("g00");
    assert.deepEqual(
      [holder.noDivision, holder.name, holder.program],
      [true, "Acorns", "p2"]
    );
    await move("div2", holder.id);
    assert.ok(
      (await camp.setup(OPEN_SEASON)).divisions.every(
        ({ id }) => id !== holder.id
      ),
      "an empty holder goes"
    );
    // The undo names the one that went.
    await move(holder.id, "div2");
    assert.equal((await holderOf("g00")).noDivision, true);
    // A division that was never one of those is not made up.
    await assert.rejects(move("nobody", (await holderOf("g00")).id));
  });

  it("puts a fixed activity in the middle of a recurring one, which goes on around it", async () => {
    const recurring = await added(
      "RecurringActivity",
      {
        Program__c: "p2",
        Name: "Trip",
        TimeBlock__c: "b0",
        Length__c: 3,
        Monday__c: true
      },
      {
        who: [{ row: 0, targets: ["g10"] }],
        weeksOff: [{ row: 0, week: "w2" }]
      }
    );
    const piece = { target: recurring, seenName: "Trip" };
    const around = (seenLength: number) => [
      {
        ...piece,
        timeBlock: "b0",
        length: 1,
        seenTimeBlock: "b0",
        seenLength
      },
      { ...piece, timeBlock: "b2", length: 1, seenTimeBlock: "b0", seenLength }
    ];
    const fixed = { Program__c: "p2", Name: "Fire Drill", TimeBlock__c: "b1" };
    await assert.rejects(
      added("FixedActivity", fixed, { around: around(2) }),
      says(
        `"Trip" was changed by someone else since you saw it. Nothing was saved. ${RELOAD}`
      )
    );
    await assert.rejects(
      added("FixedActivity", fixed, {
        around: [{ ...around(3)[0], target: "gone" }]
      }),
      says(`"Trip" is no longer there. Nothing was saved. ${RELOAD}`)
    );
    assert.ok(
      (await camp.setup(OPEN_SEASON)).fixedActivities.every(
        ({ name }) => name !== "Fire Drill"
      )
    );
    await added("FixedActivity", fixed, { around: around(3) });
    const { recurringActivities, whoRows, weekExceptions } =
      await camp.setup(OPEN_SEASON);
    const trips = recurringActivities.filter(({ name }) => name === "Trip");
    assert.deepEqual(
      trips
        .map(({ timeBlock, lastTimeBlock, length }) => [
          timeBlock,
          lastTimeBlock,
          length
        ])
        .sort(),
      [
        ["b0", "b0", 1],
        ["b2", "b2", 1]
      ]
    );
    for (const { id } of trips) {
      assert.deepEqual(
        whoRows
          .filter(({ recurringActivity }) => recurringActivity === id)
          .map(({ group }) => group),
        ["g10"]
      );
      assert.ok(
        weekExceptions.some(({ recurringActivity }) => recurringActivity === id)
      );
    }
  });

  it("says what the weeks did when a program's days change, and puts them back", async () => {
    const { weeks } = await camp.setup(OPEN_SEASON);
    // Nothing may still meet on the day the program stops running.
    await assert.rejects(
      saveRow(
        "Program",
        { Id: "p2", Friday__c: false },
        { seen: { Friday__c: true } }
      ),
      says(/^"Cabin Clean-Up" is ticked for Friday, but Day Camp does not run/)
    );
    await saveRow(
      "RecurringActivity",
      { Id: "rec1", Friday__c: false, Thursday__c: true },
      { seen: { Friday__c: true, Thursday__c: false } }
    );
    const { weeksFollowed } = (await saveRow(
      "Program",
      { Id: "p2", Friday__c: false },
      { seen: { Friday__c: true } }
    )) as unknown as {
      weeksFollowed: { said: string; moved: Record<string, string>[] };
    };
    assert.deepEqual(weeksFollowed.moved, [
      {
        weekId: "w2",
        name: "Week 1",
        startDate: "2026-07-06",
        endDate: "2026-07-09",
        wasStart: "2026-07-06",
        wasEnd: "2026-07-10"
      }
    ]);
    assert.match(weeksFollowed.said, /now runs Monday to Thursday\./);
    const back = (moved: object[]): Promise<unknown> =>
      ask("SeasonSetupController.putWeeksBack", {
        moved: JSON.stringify(moved)
      });
    const [moved] = weeksFollowed.moved;
    await assert.rejects(
      back([
        { ...moved, weekId: "gone", name: "Week 0" },
        { ...moved, endDate: "2026-07-08", wasEnd: "2026-07-07" }
      ]),
      says(
        'Changed by someone else since you opened it: "Week 0" was deleted; "Week 1" now runs Mon, Jul 6, 2026 to Thu, Jul 9, 2026. Nothing was put back.'
      )
    );
    await back(weeksFollowed.moved);
    assert.deepEqual((await camp.setup(OPEN_SEASON)).weeks, weeks);
  });

  it("saves several new rows at once, or none", async () => {
    const block = (Name: string) => ({
      sobjectType: "StaffMember__c",
      Season__c: "season",
      Name
    });
    const { staffMembers } = await camp.setup(OPEN_SEASON);
    await assert.rejects(
      ask("SeasonSetupController.saveRecords", {
        records: [block("Sam Example"), block("")]
      }),
      says(/required is blank/)
    );
    assert.deepEqual(
      (await camp.setup(OPEN_SEASON)).staffMembers,
      staffMembers
    );
    const ids = (await ask("SeasonSetupController.saveRecords", {
      records: [block("Sam Example"), block("Alex Example")]
    })) as string[];
    const now = (await camp.setup(OPEN_SEASON)).staffMembers;
    assert.deepEqual(
      ids.map((id) => byId(now, id).name),
      ["Sam Example", "Alex Example"]
    );
  });

  it("names a location type once in a season", async () => {
    const type = { Season__c: "season", Name: "Water" };
    await added("LocationType", type);
    await assert.rejects(
      added("LocationType", { ...type, Name: "water " }),
      says(/There is already a location type called "water" in this/)
    );
    await assert.rejects(
      added("LocationType", { ...type, Name: "" }),
      says(/required is blank/)
    );
  });
});

describe("an activity's details", () => {
  const details = (more: object): Promise<unknown> =>
    ask("ActivitiesController.saveActivityDetails", {
      rules: { Id: "a0", Notes__c: "Bring towels" },
      whoCanDoIt: ["div1", "g05"],
      ticket: { seen: { Notes__c: null }, seenWho: can },
      ...more
    });
  let can: string[];
  beforeEach(async () => {
    can = (await camp.setup(OPEN_SEASON)).eligibilities
      .filter(({ activity }) => activity === "a0")
      .map(({ division, group }) => division ?? group ?? "");
  });

  it("are saved, only over what was seen", async () => {
    assert.deepEqual(await details({}), { id: "a0", changed: [] });
    const setup = JSON.stringify(
      await ask("SeasonSetupController.getSeasonSetupInCamp")
    );
    assert.match(setup, /"Notes__c":"Bring towels"/);
    const now = (await camp.setup(OPEN_SEASON)).eligibilities
      .filter(({ activity }) => activity === "a0")
      .map(({ division, group }) => division ?? group)
      .sort();
    assert.deepEqual(now, ["div1", "g05"]);
    const theirs = (await details({
      rules: { Id: "a0", Notes__c: "Mine" },
      ticket: { seen: { Notes__c: "Old" }, seenWho: ["div3"] },
      whoCanDoIt: ["div2"]
    })) as Saved;
    assert.deepEqual(theirs.changed, ["Notes__c"]);
    assert.deepEqual([...(theirs["theirWho"] as string[])].sort(), now);
    // A panel that never showed who can do it says nothing of them.
    await details({
      whoCanDoIt: [],
      ticket: { seen: { Notes__c: "Bring towels" } }
    });
    assert.equal(
      (await camp.setup(OPEN_SEASON)).eligibilities.filter(
        ({ activity }) => activity === "a0"
      ).length,
      2
    );
  });

  it("are refused in today's words", async () => {
    await assert.rejects(
      details({ rules: { Id: "a0", Notes__c: "x".repeat(32_769) } }),
      says('"Swim": Something typed is too long. Shorten it and save again.')
    );
    const reload = "wasn't saved: reload the page and change it again.";
    for (const [sentence, more] of [
      ["Save the new row in the table first.", { rules: {} }],
      [
        "That was not found, or you do not have access to it.",
        { rules: { Id: "gone" } }
      ],
      [`Notes ${reload}`, { ticket: { seenWho: can } }],
      [
        `Early in the week ${reload}`,
        { rules: { Id: "a0", EarlyWeekCount__c: 1 } }
      ],
      [`Who can do it ${reload}`, { ticket: { seen: { Notes__c: null } } }],
      [/^Who can do it can only name \S+ and \S+\.$/, { whoCanDoIt: ["a1"] }]
    ] as const) {
      await assert.rejects(details(more), says(sentence), JSON.stringify(more));
    }
  });

  it("say when it runs and who leads it", async () => {
    const runs = (offTimes: string[], seen: string[] | null) =>
      ask("ActivitiesController.saveWhenItRuns", {
        activityId: "a5",
        offTimes,
        seen
      });
    const offNow = async (): Promise<string[]> =>
      (await camp.setup(OPEN_SEASON)).offTimes
        .filter(({ activity }) => activity === "a5")
        .map(({ timeBlock, day }) => `${timeBlock}|${day}`);
    const was = await offNow();
    assert.deepEqual(await runs(["b0|Monday", "b1|Friday"], was), {
      id: "a5",
      changed: []
    });
    assert.deepEqual(await offNow(), ["b0|Monday", "b1|Friday"]);
    assert.deepEqual(await runs(["b2|Monday"], ["b3|Monday"]), {
      id: null,
      changed: [],
      theirOffTimes: ["b0|Monday", "b1|Friday"]
    });
    for (const box of ["b0|Someday", "gone|Monday"]) {
      await assert.rejects(
        runs([box], await offNow()),
        says("When it runs can only name days and time blocks of this season.")
      );
    }
    await assert.rejects(runs([], null), says(/^When it runs wasn't saved/));

    const person = await added("StaffMember", {
      Season__c: "season",
      Name: "Robin Example"
    });
    const leads = (leaders: string[], seen: string[]) =>
      ask("ActivitiesController.saveWhoLeadsIt", {
        activityId: "a5",
        leaders,
        seen
      });
    const before = (await camp.setup(OPEN_SEASON)).leaders
      .filter(({ activity }) => activity === "a5")
      .map(({ staffMember }) => staffMember);
    await leads([person], before);
    assert.deepEqual(await leads([], ["someone"]), {
      id: null,
      changed: [],
      theirLeaders: [person]
    });
    await assert.rejects(
      leads(["g00"], [person]),
      says(/^Who leads it can only name this \S+'s .+\.$/)
    );
    await removed(person);
    assert.ok(
      (await camp.setup(OPEN_SEASON)).leaders.every(
        ({ staffMember }) => staffMember !== person
      )
    );
  });
});

describe("a delete", () => {
  it("asks first, saying what goes with it", async () => {
    const { name } = byId((await camp.setup(OPEN_SEASON)).divisions, "div1");
    const empty = await added("Division", { Program__c: "p2", Name: "New" });
    assert.deepEqual(await asked(empty), {
      refusal: null,
      label: "Delete New?",
      confirmLabel: "Delete New",
      message: "Delete New?",
      lines: [],
      archivable: false
    });
    await added("Group", { Division__c: empty, Name: "Newts" });
    assert.match(
      String((await asked(empty))["message"]),
      /^Delete New\? Its 1 \S+ is deleted too\.$/
    );
    await saveRow(
      "Division",
      { Id: empty, Name: name },
      { seen: { Name: "New" } }
    );
    // Two of one name are told apart by what they are in.
    assert.equal(
      (await asked(empty))["label"],
      `Delete ${name} (${CAMP.program.name})?`
    );
    const [offering] = CAMP.offerings;
    assert.ok(offering);
    const activity = byId(CAMP.activities, offering.activity).name;
    const { message, confirmLabel } = await asked(offering.id);
    assert.equal(confirmLabel, `Take ${activity} off`);
    assert.match(
      String(message),
      new RegExp(`^Take "${activity}" off "Chugim"\\? The \\S+ is kept\\.$`)
    );
  });

  it("keeps a location type's locations, with none", async () => {
    const type = await added("LocationType", {
      Season__c: "season",
      Name: "Wet"
    });
    const place = await added("Location", {
      Season__c: "season",
      Name: "Dock",
      LocationType__c: type,
      Notes__c: "Slippery"
    });
    assert.deepEqual((await asked(type))["lines"], [
      "Its 1 location stays, with no location type."
    ]);
    await removed(type);
    const { locations, locationTypes } = (await ask(
      "SeasonSetupController.getSeasonSetupInCamp"
    )) as { locations: { Id: string }[]; locationTypes: object[] };
    assert.deepEqual(locationTypes, []);
    const kept = locations.find(({ Id }) => Id === place);
    assert.ok(kept);
    assert.ok(!("LocationType__c" in kept));
    assert.equal((kept as { Notes__c?: string }).Notes__c, "Slippery");
  });

  it("is refused while something uses it, saying where and what to do first", async () => {
    const yet = "This can't be deleted yet: ";
    const own = async (object: string, fields: object, extras?: object) =>
      added(object, { ...fields }, extras);
    const season = { Season__c: "season" };
    const program = { Program__c: "p2" };
    const place = await own("Location", {
      ...season,
      Name: "Dock",
      GroupsThatFit__c: 20
    });
    const plan = await own("Activity", { ...season, Name: "Cards" });
    const kites = await own("Activity", {
      ...season,
      Name: "Kites",
      Location__c: place,
      RainPlan__c: plan
    });
    await own("FixedActivity", {
      ...program,
      Name: "Drill",
      TimeBlock__c: "b1",
      Location__c: place
    });
    const other = await own("Program", { ...season, Name: "Teens" });
    const division = await own("Division", { Program__c: other, Name: "Tall" });
    const group = await own("Group", { Division__c: division, Name: "Elks" });
    await ask("ActivitiesController.saveActivityDetails", {
      rules: { Id: kites },
      whoCanDoIt: [group],
      ticket: { seen: {}, seenWho: [] }
    });
    await own(
      "RecurringActivity",
      { ...program, Name: "Songs", TimeBlock__c: "b3", Tuesday__c: true },
      { who: [{ row: 0, targets: ["g10"] }] }
    );
    const { p, pIn, sIn } = await wordsNow();
    const [offering] = CAMP.offerings;
    assert.ok(offering);
    const change = `Change who can do that ${sIn("Activity")} first, then delete it.`;
    const cases: [string, string | RegExp][] = [
      [group, `${yet}it is in "Who can do it" for "Kites". ${change}`],
      [
        division,
        `${yet}it (or one of its ${pIn("Group")}) is in "Who can do it" for "Kites". ${change}`
      ],
      [
        other,
        `${yet}some of its ${pIn("Division")} or ${pIn("Group")} are in "Who can do it" for "Kites". ${change}`
      ],
      [
        place,
        `${yet}"Kites" happens here, and "Drill" happens here. First choose another ${sIn("Location")} for that ${sIn("Activity")} and choose another ${sIn("Location")} for it on the ${p("FixedActivity")} or ${p("RecurringActivity")} screen, then delete it.`
      ],
      [
        plan,
        `${yet}it is the ${sIn("RainPlan")} for "Kites". First choose another ${sIn("RainPlan")} there, then delete it.`
      ],
      [
        "b1",
        `${yet}"Drill" starts in it. First choose another ${sIn("TimeBlock")} for it, then delete it.`
      ],
      [
        "p2",
        / Also, "Cabin Clean-Up", .*"Songs" are set in it\. Delete them on the .* or .* screen first, then delete this\.$/
      ],
      [
        "g10",
        /it is in who "Songs" covers\. Change who it covers on the .* screen first, then delete it\.$/
      ],
      [
        offering.activity,
        new RegExp(
          `it is offered in "Chugim"\\. First take it off that ${sIn("ElectiveSet")}, then delete it\\.$`
        )
      ]
    ];
    const before = await camp.setup(OPEN_SEASON);
    for (const [id, sentence] of cases) {
      const { refusal } = await asked(id);
      says(sentence)({ body: { message: refusal } });
      await assert.rejects(removed(id), says(String(refusal)));
    }
    assert.deepEqual(await camp.setup(OPEN_SEASON), before);
    await assert.rejects(
      removed("gone"),
      says(`That is no longer there. ${RELOAD}`)
    );
    await assert.rejects(
      removed("we1"),
      says("These screens can't delete that.")
    );
  });

  it("counts a schedule a group is in with nothing in it", async () => {
    const { seen, schedule } = await hereIn(camp).opened();
    const g = schedule.days[0]?.groups.findIndex(({ id }) => id === "g10");
    assert.ok(g !== undefined && g >= 0);
    const saved = await camp.records.save({
      what: "builtWeek",
      season: "season",
      program: "p2",
      week: "w2",
      seen,
      option: 1,
      notes: null,
      days: schedule.days.map(({ date, items, rows }) => ({
        date,
        items,
        rows
      }))
    });
    assert.ok("answer" in saved);
    const now = await hereIn(camp).opened();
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
          name: null,
          revision: 1,
          option: 1,
          notes: null,
          days: now.schedule.days.map((day) => ({
            ...day,
            rows: day.rows.map((row, i) =>
              i === g ? row.replace(/[^,]+/g, "") : row
            )
          }))
        }
      }
    ]);
    assert.match(
      String((await asked("g10"))["message"]),
      /is in 2 schedules\. Delete anyway\?$/
    );
  });

  it("says a built week goes too, and how many schedules an activity is in", async () => {
    const here = hereIn(camp);
    const { schedule } = await here.opened();
    await built();
    const week = byId(
      (await here.schedules()).map((one) => ({ ...one })),
      "generated-p2-w2"
    );
    assert.equal(
      (await asked("w2"))["message"],
      "Delete Week 1? Anything inside it is deleted too. That includes its Generated Schedule."
    );
    // Swim is locked in it from the start.
    assert.equal(
      (await asked("a0"))["message"],
      "Swim is in 1 schedule. Delete anyway?"
    );
    assert.deepEqual(
      await ask("SetupTablesController.groupPlacements", { groupId: "g00" }),
      // Monday's locked one, and both cells of Tuesday's.
      { placed: [{ activity: "a0", cells: 3 }], complete: true }
    );
    const lunches = schedule.days
      .flatMap(({ items, rows }) =>
        rows.flatMap((row) =>
          row.split(",").map((cell) => items[Number(cell) - 1]?.id)
        )
      )
      .filter((id) => id === "fix1").length;
    assert.ok(lunches > 0);
    assert.deepEqual(
      await ask("RunsInController.placedInWeeks", {
        weeksOff: [
          { target: "fix1", week: "w2" },
          { target: "fix2", week: "w2" },
          { target: "fix1", week: "w9" }
        ]
      }),
      [{ target: "fix1", week: "w2", cells: lunches }]
    );
    // Every placement at a location, fixed, recurring and of an activity.
    const setup = await camp.setup(OPEN_SEASON);
    const at = byId(setup.activities, "a0").location;
    assert.ok(at);
    const those = new Set(
      [
        ...setup.activities,
        ...setup.fixedActivities,
        ...setup.recurringActivities
      ]
        .filter(({ location }) => location === at)
        .map(({ id }) => id)
    );
    const cells = week.days
      .flatMap(({ items, rows }) =>
        rows.flatMap((row) => {
          let last: string | null | undefined;
          return row.split(",").map((cell) => {
            last = cell === "^" ? last : items[Number(cell) - 1]?.id;
            return last;
          });
        })
      )
      .filter((id) => those.has(id ?? "")).length;
    assert.ok(cells >= 3);
    const inDrafts = (): Promise<unknown> =>
      ask("RunsInController.placedInWeeks", {
        weeksOff: [{ target: at, week: "w2" }]
      });
    assert.deepEqual(await inDrafts(), [{ target: at, week: "w2", cells }]);
    // A saved version isn't the draft: it counts in neither, only as a schedule it is in.
    const placed = await ask("SetupTablesController.groupPlacements", {
      groupId: "g00"
    });
    const { days, notes, option } = week;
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
          name: "First try",
          revision: 1,
          option,
          notes,
          days
        }
      }
    ]);
    assert.deepEqual(await inDrafts(), [{ target: at, week: "w2", cells }]);
    assert.deepEqual(
      await ask("SetupTablesController.groupPlacements", { groupId: "g00" }),
      placed
    );
    assert.match(String((await asked("a0"))["message"]), /in 2 schedules/);
    camp.keep([{ kind: "schedules", id: "v1", row: null }]);
    await withoutSeats(camp);
    await removed("w2");
    assert.deepEqual(await here.schedules(), []);
    await assert.rejects(here.opened("p2", "w2"));
  });
});

describe("a season's weeks and locations", () => {
  it("has its weeks filled in from its dates, once", async () => {
    await assert.rejects(
      ask("SeasonSetupController.addWeeksFromSeasonDates", {
        seasonId: "season"
      }),
      says(/^This \S+ already has \S+\. Add more one at a time\.$/)
    );
    await removed("w2");
    await ask("SeasonSetupController.addWeeksFromSeasonDates", {
      seasonId: "season"
    });
    const { weeks, season } = await camp.setup(OPEN_SEASON);
    assert.ok(weeks.length > 0);
    assert.equal(weeks[0]?.startDate, season.startDate);
    // Every one opens, laid down from setup.
    for (const { id } of weeks) {
      const { schedule } = await hereIn(camp).opened("p2", id);
      assert.ok(schedule.days.length > 0);
    }
  });

  it("opens with no weeks at all", async () => {
    await removed("w2");
    const roots = (await ask("RootsController.getTable")) as Record<
      string,
      unknown
    >;
    assert.equal(roots["shownWeekId"], null);
    assert.deepEqual(roots["builtWeekIds"], []);
  });

  it("merges two of the same name, moving everything to the one kept", async () => {
    const place = { Season__c: "season", Name: "Dock" };
    const [keep, other] = [
      await added("Location", place),
      await added(
        "Location",
        { ...place, Name: "dock" },
        { weeksOff: [{ row: 0, week: "w2" }] }
      )
    ];
    const activity = await added("Activity", {
      Season__c: "season",
      Name: "Kites",
      Location__c: other
    });
    const inProgram = { Program__c: "p2", Location__c: other };
    const fixed = await added("FixedActivity", {
      ...inProgram,
      Name: "Flag",
      TimeBlock__c: "b1"
    });
    const recurring = await added("RecurringActivity", {
      ...inProgram,
      Name: "Song",
      TimeBlock__c: "b3",
      Tuesday__c: true
    });
    const merge = (name: string): Promise<unknown> =>
      ask("SetupTablesController.mergeLocations", {
        keepId: keep,
        groupsThatFit: 2,
        seen: [
          { Id: keep, Name: "Dock", GroupsThatFit__c: 1 },
          { Id: other, Name: name, GroupsThatFit__c: 1 }
        ]
      });
    await assert.rejects(
      merge("Pier"),
      says(
        'Changed by someone else since you opened it: "dock". These locations show as they are now.'
      )
    );
    await merge("dock");
    const {
      locations,
      activities,
      fixedActivities,
      recurringActivities,
      weekExceptions
    } = await camp.setup(OPEN_SEASON);
    assert.equal(byId(fixedActivities, fixed).location, keep);
    assert.equal(byId(recurringActivities, recurring).location, keep);
    assert.equal(byId(locations, keep).groupsThatFit, 2);
    assert.ok(locations.every(({ id }) => id !== other));
    assert.equal(byId(activities, activity).location, keep);
    assert.equal(
      weekExceptions.filter(({ location }) => location === keep).length,
      1
    );
    await assert.rejects(
      ask("SetupTablesController.mergeLocations", {
        keepId: keep,
        groupsThatFit: 2,
        seen: [{ Id: keep, Name: "Dock", GroupsThatFit__c: 2 }]
      }),
      says("These screens can't merge that.")
    );
  });
});

describe("a week no one has built", () => {
  it("is laid down from setup as it is now, and says what had no room", async () => {
    const lunch = byId((await camp.setup(OPEN_SEASON)).fixedActivities, "fix1");
    const mondays = async (block: number): Promise<(string | undefined)[]> => {
      const { days } = (await hereIn(camp).opened()).schedule;
      const [monday] = days;
      return (monday?.rows ?? []).map(
        (row) => monday?.items[Number(row.split(",")[block]) - 1]?.name
      );
    };
    assert.ok((await mondays(4)).includes("Lunch"));
    const inputs = async (): Promise<string[]> =>
      (
        (await ask("GeneratedScheduleController.getInputs", {
          programId: "p2",
          weekId: "w2"
        })) as { notPlaced: string[] }
      ).notPlaced;
    assert.deepEqual(await inputs(), []);
    // This season numbers its days, and Swim is locked for the Acorns in the second time block on Monday.
    await saveRow(
      "FixedActivity",
      { Id: "fix1", TimeBlock__c: "b1" },
      { seen: { TimeBlock__c: lunch.timeBlock } }
    );
    assert.ok(!(await mondays(4)).includes("Lunch"));
    assert.equal((await mondays(1))[0], "Lunch");
    assert.ok((await inputs()).includes("Swim · Acorns · Day 1"));
  });

  it("is refused in words when setup can't make one yet", async () => {
    for (const { id } of (await camp.setup(OPEN_SEASON)).offerings) {
      await removed(id);
    }
    const { activities } = await camp.setup(OPEN_SEASON);
    for (const { id } of [
      ...activities.filter(({ rainPlan }) => rainPlan !== null),
      ...activities.filter(({ rainPlan }) => rainPlan === null)
    ]) {
      await removed(id);
    }
    await assert.rejects(hereIn(camp).opened(), says(/^Add \S+ first\.$/));
  });

  it("still opens once the season has a second program, which says what it needs first", async () => {
    const { schedule } = await hereIn(camp).opened();
    await built();
    const { seen } = await hereIn(camp).opened();
    const teens = await added("Program", {
      Season__c: "season",
      Name: "Teens"
    });
    // What a person does by hand to a week they have open is still kept.
    const [monday] = schedule.days;
    assert.ok(monday);
    const lock = await camp.records.save({
      what: "locks",
      season: "season",
      program: "p2",
      week: "w2",
      seen,
      lock: true,
      date: monday.date,
      group: null,
      timeBlock: null
    });
    assert.ok("answer" in lock, JSON.stringify(lock));
    assert.equal((await camp.weeks()).length, 1);
    const { days } = (await hereIn(camp).opened("p2", "w2")).schedule;
    assert.deepEqual(
      days.map(({ groups }) => groups),
      schedule.days.map(({ groups }) => groups)
    );
    await assert.rejects(
      hereIn(camp).opened(teens, "w2"),
      says(/^Add \S.* first\.$/)
    );
    // Every setup screen still opens.
    await ask("SeasonSetupController.getSeasonSetupInCamp");
    await ask("RootsController.getTable");
  });
});

/** The medium camp's week built, as it was laid down but for the Acorns' Swim on Tuesday. */
async function built(): Promise<void> {
  const { seen, schedule } = await hereIn(camp).opened();
  const saved = await camp.records.save({
    what: "builtWeek",
    season: "season",
    program: "p2",
    week: "w2",
    seen,
    option: 1,
    notes: null,
    // On Tuesday the Acorns have Swim for two time blocks in a row.
    days: schedule.days.map(({ date, items, rows }, d) => {
      if (d !== 1) {
        return { date, items, rows };
      }
      const cells = (rows[0] ?? "").split(",");
      assert.deepEqual(cells.slice(1, 3), ["", ""]);
      cells.splice(1, 2, String(items.length + 1), "^");
      return {
        date,
        items: [...items, { kind: "A", id: "a0", name: "Swim" }],
        rows: [cells.join(","), ...rows.slice(1)]
      };
    })
  });
  assert.ok("answer" in saved);
}

/** The camp's words, as its own answer has them. */
async function wordsNow() {
  const labels = (await ask("SeasonSetupController.getLabels")) as {
    term: string;
    singular: string;
    plural: string;
    isCustom: boolean;
  }[];
  const say = (field: "singular" | "plural") => (term: string) => {
    const label = labels.find((one) => one.term === term);
    assert.ok(label, term);
    return label.isCustom ? label[field] : label[field].toLowerCase();
  };
  const plural = (term: string) =>
    labels.find((one) => one.term === term)?.plural ?? term;
  return {
    p: plural,
    pFirst: plural,
    pIn: say("plural"),
    sIn: say("singular")
  };
}
