/**
 * The camp and its seasons through the app's door, asked as today's screens ask it (campSetup,
 * copySeason, setupHeading). The sentences are the ones Salesforce says, stated here by hand.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { asKept, campWithTimes } from "../app/camps.ts";
import { trialCamps } from "../build/trial-camps.ts";
import type { CampInTab } from "../app/door/shared/camp.ts";
import type { Shelf } from "../app/door/shared/shelf.ts";
import type { KeptCamp } from "../../screens/records/setup-in-memory.ts";
import {
  ask,
  campOver,
  fileOf,
  hereIn,
  tab,
  OPEN_SEASON,
  ownCampOver,
  withoutSeats,
  refusedWith,
  openCamp
} from "./app-doors.ts";
import { generated } from "./engine.ts";

const CAMP = campWithTimes("medium");
const MEDIUM = fileOf(CAMP);
const SEASON = CAMP.season;
const BLANK: KeptCamp = {
  ...asKept(CAMP),
  campWords: [],
  seasons: [],
  schedules: []
};
let camp: CampInTab;
let storage: Storage;
const open = (file: string): void => {
  camp = openCamp(file, storage);
};

type Row = Readonly<Record<string, unknown>>;
type Setup = Row & {
  readonly season: Row;
  readonly programs: readonly {
    readonly program: Row;
    readonly divisions: readonly { readonly groups: readonly Row[] }[];
  }[];
  readonly locationTypes: readonly Row[];
  readonly locations: readonly Row[];
  readonly activities: readonly Row[];
  readonly weeks: readonly Row[];
  readonly schedules: readonly Row[];
};
const seasons = async (): Promise<Row[]> =>
  (await ask("SeasonSetupController.getSeasons", { campId: "camp" })) as Row[];
const setupOf = async (seasonId: string): Promise<Setup> =>
  (await ask("SeasonSetupController.getSeasonSetupInCamp", {
    campId: "camp",
    seasonId
  })) as Setup;
const saveRecords = async (record: object): Promise<string> => {
  const [id] = (await ask("SeasonSetupController.saveRecords", {
    records: [record]
  })) as string[];
  assert.ok(id);
  return id;
};
const startSeason = (more: object = {}): Promise<string> =>
  saveRecords({
    sobjectType: "Season__c",
    Camp__c: "camp",
    Status__c: "Planning",
    Name: "Summer 2031",
    StartDate__c: "2031-06-23",
    EndDate__c: "2031-07-04",
    ...more
  });
const saveRow = (object: string, fields: object): Promise<unknown> =>
  ask("SetupTablesController.saveRow", {
    record: { sobjectType: `${object}__c`, ...fields }
  });
const added = async (object: string, fields: object): Promise<string> => {
  const { id } = (await saveRow(object, fields)) as { id: string };
  return id;
};
const copy = (seasonId: string, newStartDate: string, newName: string) =>
  ask("SeasonSetupController.copySeason", {
    seasonId,
    newName,
    newStartDate
  }) as Promise<string>;
const question = async (recordId: string): Promise<Row> =>
  (await ask("SeasonSetupController.deletePreview", { recordId })) as Row;
const remove = (recordId: string): Promise<unknown> =>
  ask("SeasonSetupController.deleteRecord", { recordId });
/** Builds the season's one week, as Generate does. */
const build = async (): Promise<string> => {
  const week = await hereIn(camp).opened(CAMP.program.id, CAMP.week.id);
  const id = `generated-${week.program.id}-${week.week.id}`;
  const saved = await camp.records.save({
    ...generated(week, 1),
    season: SEASON.id
  });
  assert.ok("answer" in saved);
  return id;
};
/** What Generated Schedule asks about versions and publishing of that draft. */
const ofDraft = (call: string, scheduleId: string, more: object = {}) =>
  ask(`GeneratedScheduleController.${call}`, { scheduleId, ...more });
const publish = async (draft: string): Promise<string> => {
  const { revisions } = (await ofDraft("previewPublish", draft)) as Row;
  const { published } = (await ofDraft("publish", draft, {
    seenRevisions: revisions,
    seenPublishedId: null
  })) as { published: { id: string } };
  return published.id;
};
const NOT_FOUND = "That was not found, or you do not have access to it.";

beforeEach(() => {
  storage = tab();
  open(MEDIUM);
});

describe("two seasons that start on the same day", () => {
  const [one] = asKept(CAMP).seasons;
  assert.ok(one);
  const named = (id: string, name: string) => ({
    ...one,
    setup: {
      ...one.setup,
      season: { ...one.setup.season, id, name }
    }
  });
  const both = [named("s1", "teens"), named("s2", "Day Camp")];
  const shelf = (had: object | null): Shelf => ({
    had: had as Shelf["had"],
    isLost: false,
    isForgetful: false,
    started: 0,
    keep: () => Promise.resolve(),
    clear: () => Promise.resolve()
  });

  for (const [order, seasons] of [
    ["as made", both],
    ["the other way", [...both].reverse()]
  ] as const) {
    const held = { ...BLANK, seasons };
    const file = `data:application/json,${encodeURIComponent(JSON.stringify({ camp: held, rows: [] }))}`;
    for (const [whose, over] of [
      ["the preview's", () => campOver(file, shelf(null))],
      [
        "a camp's own",
        () => ownCampOver(shelf({ file: null, camp: held, rows: [] }))
      ]
    ] as const) {
      it(`are listed and opened by name, in ${whose}, kept ${order}`, async () => {
        const its = over();
        assert.deepEqual(
          (await its.seasons()).map(({ season }) => season.name),
          ["Day Camp", "teens"]
        );
        assert.equal((await its.setup(OPEN_SEASON)).season.name, "Day Camp");
      });
    }
  }
});

describe("a camp begun from blank", () => {
  beforeEach(() => {
    open(
      `data:application/json,${encodeURIComponent(JSON.stringify({ camp: BLANK, rows: [] }))}`
    );
  });

  it("has no camp until one is named, then no season until one is made", async () => {
    assert.deepEqual(await ask("SeasonSetupController.getCamps"), []);
    await assert.rejects(
      saveRecords({ sobjectType: "Camp__c", Name: "  " }),
      refusedWith("Something required is blank. Fill it in and save again.")
    );
    const id = await saveRecords({
      sobjectType: "Camp__c",
      Name: " Maple Grove "
    });
    assert.deepEqual(await ask("SeasonSetupController.getCamps"), [
      { Id: id, Name: "Maple Grove" }
    ]);
    assert.deepEqual(await seasons(), []);
    assert.ok(
      Array.isArray(
        await ask("SeasonSetupController.getLabels", { campId: id })
      )
    );
    const season = await startSeason();
    assert.deepEqual(
      (await seasons()).map(({ Id, Name }) => [Id, Name]),
      [[season, "Summer 2031"]]
    );
    const { programs, weeks } = await setupOf(season);
    assert.deepEqual([programs, weeks], [[], []]);
  });

  it("can be set up and its week built, all by hand, and is there after a reload", async () => {
    await saveRecords({ sobjectType: "Camp__c", Name: "Maple Grove" });
    const season = await startSeason();
    const program = await added("Program", { Season__c: season, Name: "Day" });
    const division = await added("Division", {
      Program__c: program,
      Name: "Juniors"
    });
    await added("Group", { Division__c: division, Name: "Bunk 1" });
    await added("TimeBlock", {
      Program__c: program,
      Name: "First",
      StartTime__c: "09:00:00.000Z",
      EndTime__c: "09:45:00.000Z"
    });
    await added("Activity", {
      Season__c: season,
      Name: "Kites",
      NoWeeklyMax__c: true
    });
    await ask("SeasonSetupController.addWeeksFromSeasonDates", {
      seasonId: season
    });
    open(
      `data:application/json,${encodeURIComponent(JSON.stringify({ camp: BLANK, rows: [] }))}`
    );
    const week = await hereIn(camp).opened();
    assert.equal(week.season.id, season);
    const built = await camp.records.save(generated(week, 1));
    assert.ok("answer" in built);
    const [kept] = await camp.weeks();
    assert.ok(kept?.days.every(({ rows }) => rows[0] !== ""));
  });
});

describe("a new season", () => {
  it("is beside the others, the last to start first, with nothing in it", async () => {
    const id = await startSeason();
    const rows = await seasons();
    assert.deepEqual(
      rows.map(({ Id }) => Id),
      [id, SEASON.id]
    );
    assert.deepEqual(
      [
        rows[0]?.["StartDate__c"],
        rows[0]?.["NumberedDays__c"],
        rows[0]?.["ShrinkShortWeek__c"],
        rows[0]?.["Archived__c"]
      ],
      ["2031-06-23", false, false, false]
    );
    const { activities, schedules, locations } = await setupOf(id);
    assert.deepEqual([activities, schedules, locations], [[], [], []]);
  });

  it("is refused in Salesforce's words, and nothing is made", async () => {
    await assert.rejects(
      startSeason({ Name: ` ${SEASON.name.toUpperCase()} ` }),
      refusedWith(
        `There is already a season called "${SEASON.name.toUpperCase()}".`
      )
    );
    await assert.rejects(
      startSeason({ EndDate__c: "2031-06-01" }),
      refusedWith('"Summer 2031": Last day is before First day.')
    );
    assert.equal((await seasons()).length, 1);
  });

  it("keeps what is added to it apart from the other's, and the other way round", async () => {
    const id = await startSeason();
    const [before] = [await camp.setup(SEASON.id)];
    const type = await added("LocationType", { Season__c: id, Name: "Water" });
    const place = await added("Location", {
      Season__c: id,
      Name: "Dock",
      LocationType__c: type
    });
    await added("LocationType", { Season__c: SEASON.id, Name: "Water" });
    assert.deepEqual(await camp.setup(SEASON.id), before);
    const ours = await setupOf(id);
    assert.deepEqual(
      ours.locationTypes.map(({ Id }) => Id),
      [type]
    );
    assert.deepEqual(
      ours.locations.map(({ Id }) => Id),
      [place]
    );
    await saveRow("LocationType", { Id: type, Name: "Waterfront" }).catch(
      () => undefined
    );
    await ask("SetupTablesController.saveRow", {
      record: { sobjectType: "LocationType__c", Id: type, Name: "Waterfront" },
      seen: { Name: "Water" }
    });
    await remove(place);
    await remove(type);
    const left = await setupOf(id);
    assert.deepEqual([left.locations, left.locationTypes], [[], []]);
    assert.equal((await setupOf(SEASON.id)).locationTypes.length, 1);
  });

  it("that is gone takes nothing more, rather than another season taking it", async () => {
    const id = await startSeason();
    await remove(id);
    const before = await camp.seasons();
    await assert.rejects(
      saveRow("Activity", { Season__c: id, Name: "Kites" }),
      refusedWith(NOT_FOUND)
    );
    await assert.rejects(
      ask("SeasonSetupController.addWeeksFromSeasonDates", { seasonId: id }),
      refusedWith(NOT_FOUND)
    );
    await assert.rejects(
      setupOf(id),
      refusedWith("That season wasn't found. Reload the page.")
    );
    assert.deepEqual(await camp.seasons(), before);
  });

  it("is no change to a week of the other", async () => {
    const id = await build();
    await startSeason();
    const changes = (await ask("SetupMatchController.getSetupChanges", {
      scheduleId: id
    })) as Row;
    assert.equal(changes["problem"], null);
    // The other season's own count of it is none.
    const [added] = await seasons();
    assert.deepEqual((await setupOf(String(added?.["Id"]))).schedules, []);
    assert.equal((await setupOf(SEASON.id)).schedules.length, 1);
  });
});

describe("with a newer season beside it, which the screens open on, a season", () => {
  const WEEK = { programId: CAMP.program.id, weekId: CAMP.week.id };
  const swim = "a0";
  const change = (object: string, record: Row, seen: Row): Promise<unknown> =>
    ask("SetupTablesController.saveRow", {
      record: { sobjectType: `${object}__c`, ...record },
      seen
    });
  const outOfRain = () =>
    change("Activity", { Id: swim, Outdoor__c: false }, { Outdoor__c: true });
  const opened = async (): Promise<string> =>
    (
      (await ask("GeneratedScheduleController.getInputs", WEEK)) as {
        revision: string;
      }
    ).revision;
  const save = async (revision: string): Promise<Row> => {
    const week = await hereIn(camp).opened(WEEK.programId, WEEK.weekId);
    const { days, notes } = generated(week, 1);
    return (await ask("GeneratedScheduleController.saveWeek", {
      request: {
        ...WEEK,
        revision,
        scheduleId: null,
        action: "Generate",
        option: 1,
        days: days.map(({ date, ...day }) => ({ ...day, dateValue: date })),
        engineNotes: JSON.stringify(notes)
      }
    })) as Row;
  };
  /** Each difference as the preview says it. */
  const setupChanges = async (scheduleId: string): Promise<string[]> => {
    const { problem, changes } = (await ask(
      "SetupMatchController.getSetupChanges",
      { scheduleId }
    )) as {
      problem: string | null;
      changes: { lines: { before: string; reason: string | null }[] }[];
    };
    assert.equal(problem, null);
    return changes.flatMap(({ lines }) =>
      lines.map(({ before, reason }) => `${before}: ${reason ?? ""}`)
    );
  };
  const sources = async (call: string, weekId: string): Promise<unknown> =>
    (
      (await ask(`${call}.getWeekSources`, {
        programId: WEEK.programId,
        weekId
      })) as Row[]
    ).map(({ weekName, name }) => [weekName, name]);
  const daysShorter = async (): Promise<Row> => {
    await change(
      "RecurringActivity",
      { Id: "rec1", Friday__c: false, Thursday__c: true },
      { Friday__c: true, Thursday__c: false }
    );
    const { weeksFollowed } = (await change(
      "Program",
      { Id: WEEK.programId, Friday__c: false },
      { Friday__c: true }
    )) as { weeksFollowed: Row };
    return weeksFollowed;
  };

  /** What each call answers of that season, and what of the answer proves it was asked of that one. */
  const calls: Readonly<
    Record<string, readonly [() => Promise<unknown>, (said: string) => boolean]>
  > = {
    "says what changed in setup since a week was built": [
      async () => {
        await outOfRain();
        const id = await build();
        const none = await setupChanges(id);
        await camp.changeSetup(
          () => ({
            rows: [{ do: "delete", kind: "recurringActivities", id: "rec1" }]
          }),
          { of: SEASON.id }
        );
        return [none, await setupChanges(id)];
      },
      (said) =>
        said.startsWith("[[],[") &&
        said.includes("Cabin Clean-Up is no longer set up here")
    ],
    "says what changed in setup since a week was opened": [
      async () => {
        // Changed before it was opened, Swim is no news.
        await outOfRain();
        const seen = await opened();
        await change(
          "Activity",
          { Id: "a3", Outdoor__c: true },
          { Outdoor__c: false }
        );
        return save(seen);
      },
      (said) => said.includes('"Dance changed since you opened this Session')
    ],
    "saves a week": [
      async () => {
        const { conflict, scheduleId } = await save(await opened());
        return [conflict, scheduleId, (await setupOf(SEASON.id)).schedules];
      },
      (said) => said.includes("Draft")
    ],
    "says where a generated week can start from": [
      async () => {
        await build();
        return sources("WeekApplyController", "another week");
      },
      (said) => said.includes(CAMP.week.name)
    ],
    "says where a week made by hand can start from": [
      async () => {
        await ofDraft("saveVersion", await build(), { name: "Mine" });
        return sources("ManualBuildController", WEEK.weekId);
      },
      (said) => said.includes("Mine")
    ],
    "opens the draft made by hand": [
      async () => {
        const { schedule } = await hereIn(camp).opened(
          WEEK.programId,
          WEEK.weekId
        );
        const row = {
          id: "by-hand",
          program: WEEK.programId,
          week: WEEK.weekId,
          status: "Draft",
          origin: "Manual",
          name: null,
          revision: 1,
          option: null,
          notes: null,
          days: schedule.days
        };
        camp.keep([{ kind: "schedules", id: row.id, row }]);
        return ask("ManualBuildController.getDraft", WEEK);
      },
      (said) => {
        const draft = JSON.parse(said) as Record<string, unknown[]>;
        return [
          "fixedActivityRecords",
          "recurringActivityRecords",
          "setUpCells"
        ].every((part) => (draft[part]?.length ?? 0) > 0);
      }
    ],
    "says where a group is placed": [
      async () => {
        await build();
        return ask("SetupTablesController.groupPlacements", { groupId: "g00" });
      },
      (said) => said.includes('"cells"')
    ],
    "says what is placed in a week": [
      async () => {
        await build();
        const target = (await camp.setup(SEASON.id)).activities.find(
          ({ id }) => id === swim
        )?.location;
        return ask("RunsInController.placedInWeeks", {
          weeksOff: [{ target, week: WEEK.weekId }]
        });
      },
      (said) => said.includes('"cells"')
    ],
    "merges its locations": [
      async () => {
        const place = { Season__c: SEASON.id, Name: "Dock" };
        const [keepId, other] = [
          await added("Location", place),
          await added("Location", place)
        ];
        await ask("SetupTablesController.mergeLocations", {
          keepId,
          groupsThatFit: 2,
          seen: [keepId, other].map((Id) => ({
            Id,
            Name: "Dock",
            GroupsThatFit__c: 1
          }))
        });
        return (await camp.setup(SEASON.id)).locations
          .filter(({ name }) => name === "Dock")
          .map(({ groupsThatFit }) => groupsThatFit);
      },
      (said) => said === "[2]"
    ],
    "says what its weeks did when a program's days changed": [
      daysShorter,
      (said) => said.includes(`"name":"${CAMP.week.name}"`)
    ],
    "puts its weeks back": [
      async () => {
        const { moved } = await daysShorter();
        const shorter = (await camp.setup(SEASON.id)).weeks;
        await ask("SeasonSetupController.putWeeksBack", {
          moved: JSON.stringify(moved)
        });
        return [shorter, (await camp.setup(SEASON.id)).weeks].map((weeks) =>
          weeks.map(({ endDate }) => endDate)
        );
      },
      (said) => said === '[["2026-07-09"],["2026-07-10"]]'
    ],
    "saves an activity's details": [
      async () => {
        const answer = await ask("ActivitiesController.saveActivityDetails", {
          rules: { Id: swim, Notes__c: "Bring towels" },
          whoCanDoIt: null,
          ticket: { seen: { Notes__c: null } }
        });
        const { activities } = await setupOf(SEASON.id);
        return [answer, activities.find(({ Id }) => Id === swim)?.["Notes__c"]];
      },
      (said) => said.includes("Bring towels")
    ]
  };
  for (const [does, [call, isOfThatSeason]] of Object.entries(calls)) {
    it(does, async () => {
      const alone = JSON.stringify(await call());
      assert.ok(isOfThatSeason(alone), alone);

      storage = tab();
      open(MEDIUM);
      const newer = await copy(SEASON.id, "2031-07-07", "Next Summer");
      assert.equal((await camp.setup(OPEN_SEASON)).season.id, newer);
      const before = await camp.setup(newer);
      assert.equal(JSON.stringify(await call()), alone);
      assert.deepEqual(await camp.setup(newer), before);
    });
  }
});

describe("two seasons", () => {
  it("leave the camp its name", async () => {
    for (const [name, start, end] of [
      ["Before", "2020-06-01", "2020-06-05"],
      ["After", "2031-06-23", "2031-06-27"]
    ]) {
      await startSeason({ Name: name, StartDate__c: start, EndDate__c: end });
      open(MEDIUM);
      assert.deepEqual(await ask("SeasonSetupController.getCamps"), [
        { Id: "camp", Name: SEASON.name }
      ]);
    }
  });

  it("are made one after the other, each seeing the one before", async () => {
    const [first, second] = await Promise.allSettled([
      copy(SEASON.id, "2031-06-23", "Next"),
      copy(SEASON.id, "2031-06-23", "Next")
    ]);
    assert.equal(first.status, "fulfilled");
    assert.ok(second.status === "rejected");
    refusedWith('There is already a season called "Next".')(second.reason);
    assert.equal((await seasons()).length, 2);
  });

  it("are archived only once a save under way is done", async () => {
    const week = await hereIn(camp).opened();
    const order: string[] = [];
    await Promise.all([
      camp.records
        .save(generated(week, 1))
        .then((saved) => order.push("answer" in saved ? "saved" : "refused")),
      ask("SeasonArchive.archive", { seasonId: SEASON.id }).then(() =>
        order.push("archived")
      )
    ]);
    assert.deepEqual(order, ["saved", "archived"]);
    open(MEDIUM);
    assert.equal((await camp.weeks()).length, 1);
    assert.equal((await seasons())[0]?.["Archived__c"], true);
  });

  it("each have their own newest version on Roots, and their own week by hand", async () => {
    const latest = async (seasonId: string): Promise<unknown> => {
      const { latestVersion } = (await ask("RootsController.getTable", {
        seasonId
      })) as { latestVersion: Row | null };
      return latestVersion?.["name"] ?? null;
    };
    await ofDraft("saveVersion", await build(), { name: "Mine" });
    const other = await copy(SEASON.id, "2031-06-23", "Next Summer");
    assert.equal(await latest(SEASON.id), "Mine");
    assert.equal(await latest(other), null);
    for (const id of [SEASON.id, other]) {
      const { programs, weeks } = await camp.setup(id);
      const [program, week] = [programs[0]?.id, weeks[0]];
      assert.ok(program !== undefined && week);
      const { days } = await camp.asSetUp(program, week.id);
      assert.equal(days[0]?.date, week.startDate);
    }
  });
});

describe("a season copied", () => {
  /** What a row says, with every id said as the name of what it is, or its place. */
  const told = async (season: string): Promise<unknown> => {
    const setup = await camp.setup(season);
    const names = new Map<string, string>();
    const lists = Object.entries(setup).filter(
      ([kind, rows]) => Array.isArray(rows) && kind !== "campWords"
    ) as [string, Record<string, unknown>[]][];
    for (const [kind, rows] of lists) {
      for (const row of rows) {
        if (typeof row["name"] === "string") {
          names.set(String(row["id"]), `${kind} ${row["name"]}`);
        }
      }
    }
    return lists.map(([kind, rows]) => [
      kind,
      rows
        .map((row) =>
          JSON.stringify(
            Object.entries(row)
              .filter(([field]) => field !== "id")
              .map(([field, value]) => [
                field,
                names.get(String(value)) ?? value
              ])
              .sort(([a], [b]) => (String(a) < String(b) ? -1 : 1))
          )
        )
        .sort()
    ]);
  };

  it("has everything set up in it, all its own, and every date moved alike", async () => {
    await added("LocationType", { Season__c: SEASON.id, Name: "Water" }).then(
      (LocationType__c) =>
        added("Location", {
          Season__c: SEASON.id,
          Name: "Dock",
          LocationType__c,
          Notes__c: "Slippery"
        })
    );
    await build();
    const id = await copy(SEASON.id, SEASON.startDate, "Again");
    assert.deepEqual(await told(id), await told(SEASON.id));
    const ids = async (season: string): Promise<unknown[]> =>
      Object.values(await camp.setup(season))
        .filter(Array.isArray)
        .flat()
        .flatMap((row: Row) => row["id"] ?? []);
    const old = new Set(await ids(SEASON.id));
    const mine = await ids(id);
    assert.ok(mine.length > 50 && mine.length === new Set(mine).size);
    assert.ok(!mine.some((one) => old.has(one)));
    const { locations, locationTypes, schedules } = await setupOf(id);
    const dock = locations.find(({ Name }) => Name === "Dock");
    assert.equal(dock?.["Notes__c"], "Slippery");
    assert.equal(dock["LocationType__c"], locationTypes[0]?.["Id"]);
    assert.notEqual(
      locationTypes[0]?.["Id"],
      (await setupOf(SEASON.id)).locationTypes[0]?.["Id"]
    );
    // No schedule comes along, and nothing left the season it was copied from.
    assert.deepEqual(schedules, []);
    assert.equal((await setupOf(SEASON.id)).schedules.length, 1);
    // Its week can be built like any other's.
    const week = await hereIn(camp).opened(
      undefined,
      (await camp.setup(id)).weeks[0]?.id
    );
    assert.equal(week.season.id, id);
    assert.ok("answer" in (await camp.records.save(generated(week, 1))));
  });

  for (const { key } of trialCamps()) {
    it(`is made of the ${key} camp, whose every activity can be changed`, async () => {
      open(fileOf(campWithTimes(key)));
      const { season, activities } = await camp.setup(OPEN_SEASON);
      const id = await copy(season.id, "2031-06-23", "Again");
      assert.equal((await camp.setup(id)).activities.length, activities.length);
      for (const one of activities) {
        await ask("SetupTablesController.saveRow", {
          record: {
            sobjectType: "Activity__c",
            Id: one.id,
            Name: `${one.name} 2`
          },
          seen: { Name: one.name }
        });
      }
    });
  }

  it("keeps a rain plan made outdoors since, as the season had it", async () => {
    // Dance is Swim's rain plan.
    await ask("SetupTablesController.saveRow", {
      record: { sobjectType: "Activity__c", Id: "a3", Outdoor__c: true },
      seen: { Outdoor__c: false }
    });
    const id = await copy(SEASON.id, "2031-06-23", "Again");
    const { activities } = await camp.setup(id);
    const named = (name: string) => activities.find((one) => one.name === name);
    assert.equal(named("Dance")?.outdoor, true);
    assert.equal(named("Swim")?.rainPlan, named("Dance")?.id);
  });

  it("says which season it was copied from, by its name now, until that one is deleted", async () => {
    const from = async (id: string): Promise<unknown[]> => {
      const { season } = await setupOf(id);
      return [season["CopiedFrom__c"], season["CopiedFrom__r"]];
    };
    const id = await copy(SEASON.id, "2031-06-23", "Again");
    assert.deepEqual(await from(SEASON.id), [undefined, undefined]);
    open(MEDIUM);
    assert.deepEqual(await from(id), [
      SEASON.id,
      { Id: SEASON.id, Name: SEASON.name }
    ]);
    await ask("SetupTablesController.saveRow", {
      record: { sobjectType: "Season__c", Id: SEASON.id, Name: "Last Summer" },
      seen: { Name: SEASON.name }
    });
    assert.deepEqual(await from(id), [
      SEASON.id,
      { Id: SEASON.id, Name: "Last Summer" }
    ]);
    await remove(SEASON.id);
    assert.deepEqual(await from(id), [undefined, undefined]);
  });

  it("has the notes on its staff", async () => {
    const [person] = CAMP.staffMembers;
    assert.ok(person);
    await ask("SetupTablesController.saveRow", {
      record: {
        sobjectType: "StaffMember__c",
        Id: person.id,
        Notes__c: "Mornings only"
      },
      seen: { Notes__c: null }
    });
    const { staff } = await setupOf(
      await copy(SEASON.id, "2031-06-23", "Again")
    );
    assert.equal(
      (staff as Row[]).find(({ Name }) => Name === person.name)?.["Notes__c"],
      "Mornings only"
    );
  });

  it("can start earlier, and its first day is named from its own date", async () => {
    const shown = async (newStartDate: string): Promise<unknown[]> => {
      const { startDate, endDate, oldWeekday, newWeekday, weekdaysChange } =
        (await ask("SeasonSetupController.previewCopy", {
          seasonId: SEASON.id,
          newStartDate
        })) as Row;
      return [startDate, endDate, oldWeekday, newWeekday, weekdaysChange];
    };
    assert.deepEqual(await shown("2025-07-07"), [
      "2025-07-07",
      "2025-07-11",
      "Day 1",
      "Day 1",
      false
    ]);
    assert.deepEqual((await shown("2025-07-06")).slice(2), [
      "Day 1",
      "Day 7",
      true
    ]);
    await ask("SetupTablesController.saveRow", {
      record: {
        sobjectType: "Season__c",
        Id: SEASON.id,
        NumberedDays__c: false
      },
      seen: { NumberedDays__c: true }
    });
    assert.deepEqual((await shown("2025-07-06")).slice(2), [
      "Monday",
      "Sunday",
      true
    ]);
    const { season, weeks } = await camp.setup(
      await copy(SEASON.id, "2025-07-07", "Last year")
    );
    assert.deepEqual(
      [season.startDate, weeks[0]?.startDate, weeks[0]?.endDate],
      ["2025-07-07", "2025-07-07", "2025-07-11"]
    );
  });

  it("shows its dates before it is made, and they are the ones it gets", async () => {
    const [week] = (await camp.setup(OPEN_SEASON)).weeks;
    assert.ok(week);
    const later = (date: string, days: number): string =>
      new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
    const weekday = (date: string): string =>
      new Date(date).toLocaleDateString("en-US", {
        weekday: "long",
        timeZone: "UTC"
      });
    assert.equal(SEASON.numberedDays, true);
    for (const [days, isNumbered] of [
      [364, true],
      [365, true],
      [366, false]
    ] as const) {
      if (!isNumbered) {
        await ask("SetupTablesController.saveRow", {
          record: {
            sobjectType: "Season__c",
            Id: SEASON.id,
            NumberedDays__c: false
          },
          seen: { NumberedDays__c: true }
        });
      }
      const newStartDate = later(SEASON.startDate, days);
      const dates: Row = {
        startDate: later(week.startDate, days),
        endDate: later(week.endDate, days)
      };
      assert.deepEqual(
        await ask("SeasonSetupController.previewCopy", {
          seasonId: SEASON.id,
          newStartDate
        }),
        {
          startDate: newStartDate,
          endDate: later(SEASON.endDate, days),
          oldWeekday: isNumbered ? "Day 1" : weekday(SEASON.startDate),
          newWeekday: isNumbered
            ? `Day ${String(days - 363)}`
            : weekday(newStartDate),
          weekdaysChange: days !== 364,
          weeks: [
            {
              name: week.name,
              oldStartDate: week.startDate,
              oldEndDate: week.endDate,
              ...dates
            }
          ]
        }
      );
      const id = await copy(SEASON.id, newStartDate, `After ${String(days)}`);
      const { season, weeks } = await camp.setup(id);
      assert.deepEqual(
        [season.startDate, season.endDate],
        [newStartDate, later(SEASON.endDate, days)]
      );
      assert.deepEqual(
        weeks.map(({ startDate, endDate }) => ({ startDate, endDate })),
        [dates]
      );
    }
  });

  it("is refused with no first day, no name, or another's, and nothing is made", async () => {
    for (const [start, name, why] of [
      ["", "Next", "Choose a start date for the new season."],
      // Both missing: the date is asked for first (SeasonCopier).
      ["", "", "Choose a start date for the new season."],
      ["2031-06-23", " ", "Give the new season a name."],
      [
        "2031-06-23",
        SEASON.name,
        `There is already a season called "${SEASON.name}".`
      ]
    ] as const) {
      await assert.rejects(copy(SEASON.id, start, name), refusedWith(why));
    }
    await assert.rejects(
      copy("gone", "2031-06-23", "Next"),
      refusedWith(NOT_FOUND)
    );
    assert.equal((await seasons()).length, 1);
  });

  it("is kept whole or not at all when the tab is full", async () => {
    storage = tab((_, text) => text.includes("Again"));
    open(MEDIUM);
    await assert.rejects(
      copy(SEASON.id, SEASON.startDate, "Again"),
      refusedWith(
        "This browser didn't keep it. Make some room on this device, then try again."
      )
    );
    assert.equal((await seasons()).length, 1);
  });
});

describe("an archived season", () => {
  const ARCHIVED = `"${SEASON.name}" is archived, so it can't be changed. Bring it back first.`;
  beforeEach(async () => {
    await ask("SeasonArchive.archive", { seasonId: SEASON.id });
  });

  it("changes nothing until it is brought back, whatever is asked, and stays so", async () => {
    open(MEDIUM);
    assert.equal((await seasons())[0]?.["Archived__c"], true);
    assert.equal((await setupOf(SEASON.id)).season["Archived__c"], true);
    const before = await camp.setup(SEASON.id);
    const [activity] = before.activities;
    const [location] = before.locations;
    assert.ok(activity && location);
    const named = (name: string): string => `"${name}": ${ARCHIVED}`;
    await assert.rejects(
      saveRow("Activity", { Season__c: SEASON.id, Name: "Kites" }),
      refusedWith(named("Kites"))
    );
    await assert.rejects(
      ask("SetupTablesController.saveRow", {
        record: {
          sobjectType: "Activity__c",
          Id: activity.id,
          Name: "Something else"
        },
        seen: { Name: activity.name }
      }),
      refusedWith(named(activity.name))
    );
    await assert.rejects(
      added("LocationType", { Season__c: SEASON.id, Name: "Water" }),
      refusedWith(named("Water"))
    );
    await assert.rejects(remove(activity.id), refusedWith(ARCHIVED));
    await assert.rejects(remove(SEASON.id), refusedWith(ARCHIVED));
    assert.equal((await question(activity.id))["refusal"], ARCHIVED);
    const whole = await question(SEASON.id);
    assert.deepEqual(
      [whole["refusal"], whole["archivable"]],
      [ARCHIVED, false]
    );
    const week = await hereIn(camp).opened();
    await assert.rejects(
      camp.records.save(generated(week, 1)),
      refusedWith(ARCHIVED)
    );
    const { days } = week.schedule;
    const version = {
      id: "mine",
      program: CAMP.program.id,
      week: CAMP.week.id,
      status: "Version",
      origin: "Generated",
      name: "Mine",
      revision: 1,
      option: 1,
      notes: null,
      days
    };
    assert.throws(() => {
      camp.keep([{ kind: "schedules", id: "mine", row: version }]);
    }, refusedWith(ARCHIVED));
    assert.deepEqual(await camp.setup(SEASON.id), before);
    assert.deepEqual(await camp.weeks(), []);

    await ask("SeasonArchive.bringBack", { seasonId: SEASON.id });
    await added("Activity", { Season__c: SEASON.id, Name: "Kites" });
    assert.equal((await seasons())[0]?.["Archived__c"], false);
  });

  it("takes no change by hand, no week put in place of another, and none started", async () => {
    await ask("SeasonArchive.bringBack", { seasonId: SEASON.id });
    const about = { programId: CAMP.program.id, weekId: CAMP.week.id };
    const built = await build();
    await ask("ManualBuildController.startBlankWeek", about);
    const which = {
      season: SEASON.id,
      program: CAMP.program.id,
      week: CAMP.week.id
    };
    const manual = `manual-${CAMP.program.id}-${CAMP.week.id}`;
    const now = await camp.weeks();
    await ask("SeasonArchive.archive", { seasonId: SEASON.id });
    await assert.rejects(
      camp.records.replace(which, (week) => ({ week })),
      refusedWith(ARCHIVED)
    );
    for (const [screen, scheduleId] of [
      ["GeneratedScheduleController", built],
      ["ManualBuildController", manual]
    ] as const) {
      await assert.rejects(
        ask(`${screen}.addActivity`, { scheduleId, name: "Kites" }),
        refusedWith(ARCHIVED)
      );
    }
    await assert.rejects(
      ask("GeneratedScheduleController.setLocks", {
        scheduleId: built,
        changes: [{ action: "Lock", dateValue: CAMP.week.startDate }],
        revision: (await hereIn(camp).ofSchedule(built)).seen
      }),
      refusedWith(ARCHIVED)
    );
    assert.deepEqual(await camp.weeks(), now);
  });

  it("keeps its versions and what is published as they are", async () => {
    await ask("SeasonArchive.bringBack", { seasonId: SEASON.id });
    const draft = await build();
    const versionId = await ofDraft("saveVersion", draft, { name: "Mine" });
    const seenPublishedId = await publish(draft);
    const other = await copy(SEASON.id, "2031-06-23", "Next Summer");
    await ask("SeasonArchive.archive", { seasonId: SEASON.id });
    const before = camp.kept("schedules");
    const { revisions } = (await ofDraft("previewPublish", draft)) as Row;
    const changes: [string, object][] = [
      ["saveVersion", { name: "Another" }],
      ["deleteVersion", { versionId }],
      ["restoreVersion", { versionId, seenRevisions: revisions }],
      ["unpublish", { seenPublishedId }]
    ];
    // As it is, and once more as the page opens again.
    for (let n = 0; n < 2; n++) {
      for (const [call, more] of changes) {
        await assert.rejects(
          ofDraft(call, draft, more),
          refusedWith(ARCHIVED),
          call
        );
      }
      await assert.rejects(
        ask("SchedulesController.renameSchedule", {
          scheduleId: versionId,
          name: "Ours"
        }),
        refusedWith(ARCHIVED)
      );
      assert.deepEqual(camp.kept("schedules"), before);
      open(MEDIUM);
    }

    // The other season's own are saved as ever.
    const { programs, weeks } = await camp.setup(other);
    const [program, week] = [programs[0]?.id, weeks[0]?.id];
    assert.ok(program !== undefined && week !== undefined);
    const [mine] = before;
    const theirs = { ...mine, id: "theirs", program, week };
    camp.keep([{ kind: "schedules", id: "theirs", row: theirs }]);
    assert.equal(camp.kept("schedules").length, before.length + 1);

    await ask("SeasonArchive.bringBack", { seasonId: SEASON.id });
    await ofDraft("unpublish", draft, { seenPublishedId });
    // Published once, it is history: the season stays.
    const asked = await question(SEASON.id);
    assert.equal(asked["archivable"], true);
    await assert.rejects(remove(SEASON.id), (error: { body: Row }) =>
      String(error.body["message"]).includes("kept as history")
    );
  });

  it("is the one named, and no other", async () => {
    await ask("SeasonArchive.bringBack", { seasonId: SEASON.id });
    for (const seasonId of [undefined, "gone", CAMP.week.id]) {
      await assert.rejects(
        ask("SeasonArchive.archive", { seasonId }),
        refusedWith(NOT_FOUND)
      );
    }
    assert.equal((await seasons())[0]?.["Archived__c"], false);
  });

  it("is not the one the screens open on while there is another, and can be copied", async () => {
    const id = await copy(SEASON.id, "2020-06-01", "Long ago");
    assert.equal((await camp.setup(OPEN_SEASON)).season.id, id);
    assert.deepEqual(
      (await seasons()).map((one) => [one["Id"], one["Archived__c"]]),
      [
        [SEASON.id, true],
        [id, false]
      ]
    );
  });
});

describe("a season deleted", () => {
  it("says first what goes with it, in the camp's words", async () => {
    const id = await startSeason();
    assert.deepEqual(await question(id), {
      refusal: null,
      label: "Delete Summer 2031?",
      confirmLabel: "Delete Summer 2031",
      message: "Delete Summer 2031? Nothing set up in it yet.",
      lines: ["Nothing set up in it yet"],
      archivable: false
    });
    const program = await added("Program", { Season__c: id, Name: "Day" });
    const division = await added("Division", {
      Program__c: program,
      Name: "Juniors"
    });
    await added("Group", { Division__c: division, Name: "Bunk 1" });
    await added("Group", { Division__c: division, Name: "Bunk 2" });
    await ask("SetupTablesController.saveRow", {
      record: { sobjectType: "Group__c", Division__c: null, Name: "Alone" },
      extras: { noDivisionProgram: program }
    });
    assert.deepEqual((await question(id))["lines"], [
      "1 Program",
      "1 Division",
      "3 Bunks"
    ]);
    await build();
    const lines = (await question(SEASON.id))["lines"] as string[];
    assert.equal(lines.at(-1), "1 saved schedule");
    assert.ok(lines.includes(`${String(CAMP.activities.length)} Activities`));
  });

  it("counts its own schedules and electives alone, and another's history doesn't keep it", async () => {
    const other = await copy(SEASON.id, "2031-06-23", "Next");
    const draft = await build();
    await publish(draft);
    const lines = (await question(other))["lines"] as string[];
    assert.deepEqual(lines.slice(-2), [
      "1 Elective set",
      `${String(CAMP.offerings.length)} Electives`
    ]);
    await remove(other);
    assert.deepEqual(
      (await seasons()).map(({ Id }) => Id),
      [SEASON.id]
    );
    assert.equal((await question(SEASON.id))["archivable"], true);
  });

  it("takes everything of its own with it and nothing of the others'", async () => {
    const id = await copy(SEASON.id, "2031-06-23", "Next");
    const type = await added("LocationType", {
      Season__c: SEASON.id,
      Name: "Water"
    });
    await added("Location", {
      Season__c: SEASON.id,
      Name: "Dock",
      LocationType__c: type,
      Notes__c: "Slippery"
    });
    await ofDraft("saveVersion", await build(), { name: "Mine" });
    assert.equal(camp.kept("scheduleFacts").length, 1);
    const other = await camp.setup(id);
    await remove(SEASON.id);
    open(MEDIUM);
    assert.deepEqual(await camp.setup(OPEN_SEASON), other);
    assert.deepEqual(await camp.weeks(), []);
    const { rows } = JSON.parse(
      storage.getItem(`app-kept ${MEDIUM}`) ?? "{}"
    ) as {
      rows: { id: string; kind: string; row: { season?: string } | null }[];
    };
    const theirs = new Set(
      Object.values(other)
        .filter(Array.isArray)
        .flat()
        .flatMap((row: Row) => row["id"] ?? [])
        .concat(id)
    );
    assert.deepEqual(
      rows.filter(
        ({ id: of, row }) =>
          row !== null && row.season !== id && !theirs.has(of)
      ),
      []
    );
    // The camp is still there, under the same name, with one season less.
    assert.deepEqual(await ask("SeasonSetupController.getCamps"), [
      { Id: "camp", Name: SEASON.name }
    ]);
    await remove(id);
    assert.deepEqual(camp.kept("copiedFrom"), []);
    assert.deepEqual(await seasons(), []);
    await startSeason();
  });

  it("isn't, once a schedule of it was published: it can be archived instead", async () => {
    const { program, week } = CAMP;
    const id = await build();
    const [built] = await camp.weeks();
    assert.ok(built);
    camp.keep([
      {
        kind: "schedules",
        id: "published",
        row: {
          id: "published",
          program: program.id,
          week: week.id,
          status: "Published",
          origin: "Generated",
          name: null,
          revision: 1,
          option: 1,
          notes: null,
          days: built.days
        }
      }
    ]);
    const kept = (name: string, term: string): string =>
      `"${name}" has published schedules, which are kept as history, so this ${term} can't be deleted.`;
    const why = `${kept(SEASON.name, "season")} Archive it instead.`;
    const asked = await question(SEASON.id);
    assert.deepEqual([asked["refusal"], asked["archivable"]], [why, true]);
    await assert.rejects(remove(SEASON.id), refusedWith(why));
    // What uses the week is said before its history.
    await assert.rejects(
      remove(week.id),
      refusedWith(
        'This can\'t be deleted yet: it has seats in "Chugim · Week 1". First clear them, then delete it.'
      )
    );
    await withoutSeats(camp);
    await assert.rejects(
      remove(week.id),
      refusedWith(kept(week.name, "Session"))
    );
    assert.equal((await seasons()).length, 1);
    assert.ok((await hereIn(camp).schedules()).some((one) => one.id === id));
  });

  it("and a week deleted takes what was kept of its schedules", async () => {
    const id = await build();
    await withoutSeats(camp);
    await remove(CAMP.week.id);
    const { rows } = JSON.parse(
      storage.getItem(`app-kept ${MEDIUM}`) ?? "{}"
    ) as { rows: { id: string; row: object | null }[] };
    assert.deepEqual(
      rows.filter((one) => one.id === id && one.row !== null),
      []
    );
  });
});
