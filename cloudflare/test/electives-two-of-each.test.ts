/**
 * Electives in a camp with two of everything: seasons, programs, weeks, sets and runs, all on published
 * schedules. Each call (app/door/electives.ts), and what electives keep from being deleted, is from
 * the right one of them. What is expected is what the Apex classes do.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { asFile, campWithTimes } from "../app/camps.ts";
import type { CampInTab, KeptRow } from "../app/door/camp.ts";
import { LIST_KINDS } from "../../screens/records/setup.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  hereIn,
  rootsSeats,
  tab,
  OPEN_SEASON,
  withElectivesOpen
} from "./app-doors.ts";
import { generated, replyTo } from "./engine.ts";

const CHUGIM = "a0K5g00000Chug1";
const SPORTS = "sports";
type File = ReturnType<typeof asFile>;
type Setup = File["camp"]["seasons"][number]["setup"];
type Schedule = File["camp"]["schedules"][number];

const MEDIUM = asFile(withElectivesOpen(campWithTimes("medium")));
const [SEASON_ROW] = MEDIUM.camp.seasons;
const [WEEK_AS_SET_UP] = MEDIUM.camp.schedules;
assert.ok(SEASON_ROW && WEEK_AS_SET_UP);

/** The same for a second season: "x-" before every id these rows name. */
function another<T>(rows: T, ids: ReadonlySet<unknown>): T {
  return JSON.parse(JSON.stringify(rows), (_field, value: unknown) =>
    ids.has(value) ? `x-${String(value)}` : value
  ) as T;
}

const TEENS = "teens";
const setup: Setup = {
  ...SEASON_ROW.setup,
  season: { ...SEASON_ROW.setup.season, endDate: "2026-07-17" },
  programs: [
    ...SEASON_ROW.setup.programs,
    ...SEASON_ROW.setup.programs.map((one) => ({
      ...one,
      id: TEENS,
      name: "Teen Camp"
    }))
  ],
  weeks: [
    ...SEASON_ROW.setup.weeks,
    {
      id: "w3",
      name: "Week 2",
      startDate: "2026-07-13",
      endDate: "2026-07-17",
      sortOrder: null
    }
  ],
  divisions: [
    ...SEASON_ROW.setup.divisions,
    {
      id: "t-div",
      program: TEENS,
      name: "Seniors",
      noDivision: false,
      sortOrder: 4
    },
    // What holds a group in no division.
    {
      id: "holder",
      program: TEENS,
      name: "Owls",
      noDivision: true,
      sortOrder: null
    }
  ],
  groups: [
    ...SEASON_ROW.setup.groups,
    {
      id: "t-group",
      name: "Falcons",
      division: "t-div",
      availability: "AllDay",
      sortOrder: 1
    },
    {
      id: "owls",
      name: "Owls",
      division: "holder",
      availability: "AllDay",
      sortOrder: 2
    }
  ],
  timeBlocks: [
    ...SEASON_ROW.setup.timeBlocks,
    {
      id: "t-block",
      program: TEENS,
      name: "Teen Hour",
      startTime: "14:00",
      endTime: "14:45",
      partOfDay: "Afternoon",
      sortOrder: 1
    }
  ],
  electiveSets: [
    ...SEASON_ROW.setup.electiveSets,
    ...SEASON_ROW.setup.electiveSets.map((one) => ({
      ...one,
      id: SPORTS,
      name: "Sports"
    }))
  ],
  offerings: [
    ...SEASON_ROW.setup.offerings,
    ...["a8", "a1"].map((activity, i) => ({
      id: `sp${String(i + 1)}`,
      electiveSet: SPORTS,
      activity,
      proposed: false,
      seats: 5 - i,
      noSeatLimit: false,
      minimumToRun: null
    }))
  ]
};

const PLAIN = { program: "p2", week: "w2" };
/** A published schedule with these sets, each in these groups' cells at one time block of one day. */
function published(
  id: string,
  at: { readonly program: string; readonly week: string },
  sets: readonly {
    readonly set: string;
    readonly date: string;
    readonly block: string;
    readonly groups: readonly string[];
  }[]
): KeptRow {
  const { program, week } = at;
  const divisions = setup.divisions.filter((one) => one.program === program);
  const groups = setup.groups
    .filter(({ division }) => divisions.some((one) => one.id === division))
    .map(({ id, name }) => ({ id, name }));
  const blocks = setup.timeBlocks
    .filter((one) => one.program === program)
    .map(({ id, name, startTime, endTime }) => ({
      id,
      name,
      startTime,
      endTime
    }));
  const cells = (said: (group: string, block: string) => string): string[] =>
    groups.map((group) =>
      blocks.map((block) => said(group.id, block.id)).join(",")
    );
  const days = [...new Set(sets.map(({ date }) => date))]
    .sort()
    .map((date): Schedule["days"][number] => {
      const its = sets.filter((one) => one.date === date);
      return {
        date,
        blocks,
        groups,
        items: its.map(({ set }) => ({
          kind: "E",
          id: set,
          name: setup.electiveSets.find((one) => one.id === set)?.name ?? ""
        })),
        rows: cells((group, block) => {
          const i = its.findIndex(
            (one) => one.block === block && one.groups.includes(group)
          );
          return i === -1 ? "" : String(i + 1);
        }),
        locks: cells(() => "")
      };
    });
  const row = {
    id,
    program,
    week,
    status: "Published",
    origin: "Generated",
    name: null,
    revision: 1,
    option: 1,
    notes: null,
    days
  };
  return { kind: "schedules", id, row };
}

const run = (
  id: string,
  name: string,
  more: {
    readonly electiveSet: string;
    readonly week: string;
    readonly schedule: string;
    readonly createdAt: string;
  }
): KeptRow => ({
  kind: "electiveRuns",
  id,
  row: {
    id,
    season: "season",
    name,
    ...more,
    status: "Committed",
    revision: 1,
    sourceFile: null,
    sourceFingerprint: null,
    timesFingerprint: null,
    dropped: [],
    finalSchedule: null,
    finalizedAt: null,
    newVersionOf: null
  }
});
const camper = (id: string, name: string): KeptRow => ({
  kind: "campers",
  id,
  row: {
    id,
    season: "season",
    name,
    camperNumber: null,
    comment: null,
    withdrawn: false
  }
});
const chose = (
  run: string,
  camper: string,
  group: string,
  activity: string
): KeptRow => {
  const id = `${run} ${camper}`;
  const blank = { l: null, add: null, d: null, p: null };
  const choices = [
    { ...blank, n: activity, a: activity, r: 1, k: "ranked" as const }
  ];
  return {
    kind: "camperChoices",
    id,
    row: {
      id,
      run,
      camper,
      group,
      choices,
      importedChoices: null,
      manualChange: false
    }
  };
};
const seat = (
  id: string,
  at: {
    readonly run: string;
    readonly camper: string;
    readonly group: string;
    readonly date: string;
    readonly timeBlock: string;
    readonly offering: string;
  },
  linkedChoice: string | null = null
): KeptRow => ({
  kind: "seats",
  id,
  row: {
    id,
    ...at,
    linkedChoice,
    locked: false,
    byHand: false,
    activityName: null,
    locationName: null,
    groupName: null
  }
});
const linked = (
  id: string,
  name: string,
  more: {
    readonly electiveSet: string;
    readonly offering: string;
    readonly sortOrder: number;
    readonly appliesTo?: string;
    readonly divisions?: readonly string[];
  }
): KeptRow => ({
  kind: "linkedChoices",
  id,
  row: { id, name, appliesTo: "All", divisions: [], periods: [], ...more }
});

const WEDNESDAY = "2026-07-08";
const THURSDAY = "2026-07-09";
const FRIDAY = "2026-07-10";
const EARLY = "2026-06-01T09:00:00.000Z";
const LATE = "2026-06-02T09:00:00.000Z";
/** Kept in no order at all: each screen puts them in its own. */
const ROWS: readonly KeptRow[] = [
  published("pub-w3", { program: "p2", week: "w3" }, [
    { set: CHUGIM, date: "2026-07-14", block: "b1", groups: ["g04", "g09"] }
  ]),
  published("pub-teens", { program: TEENS, week: "w2" }, [
    {
      set: CHUGIM,
      date: FRIDAY,
      block: "t-block",
      groups: ["t-group", "owls"]
    }
  ]),
  published("pub-w2", PLAIN, [
    { set: CHUGIM, date: WEDNESDAY, block: "b2", groups: ["g00", "g04"] },
    {
      set: SPORTS,
      date: THURSDAY,
      block: "b3",
      groups: ["g00", "g01", "g04"]
    }
  ]),
  run("run-w3", "Chugim · Week 2", {
    electiveSet: CHUGIM,
    week: "w3",
    schedule: "pub-w3",
    createdAt: EARLY
  }),
  run("run-teens", "Chugim · Teens", {
    electiveSet: CHUGIM,
    week: "w2",
    schedule: "pub-teens",
    createdAt: LATE
  }),
  run("run-w2", "Chugim · Week 1", {
    electiveSet: CHUGIM,
    week: "w2",
    schedule: "pub-w2",
    createdAt: LATE
  }),
  run("run-sports", "Sports · Week 1", {
    electiveSet: SPORTS,
    week: "w2",
    schedule: "pub-w2",
    createdAt: LATE
  }),
  camper("cedar", "Cedar"),
  camper("birch", "Birch"),
  camper("ash", "Ash"),
  chose("run-w2", "cedar", "g04", "a1"),
  chose("run-w2", "ash", "g00", "a8"),
  // The same two in another set, one in another group there.
  chose("run-sports", "cedar", "g04", "a8"),
  chose("run-sports", "ash", "g01", "a1"),
  chose("run-w3", "cedar", "g09", "a8"),
  chose("run-teens", "birch", "t-group", "a8"),
  seat("seat-w2", {
    run: "run-w2",
    camper: "ash",
    group: "g00",
    date: WEDNESDAY,
    timeBlock: "b2",
    offering: "of3"
  }),
  seat("seat-sports", {
    // The group it was given in, though the camper chose with another.
    run: "run-sports",
    camper: "cedar",
    group: "g05",
    date: THURSDAY,
    timeBlock: "b3",
    offering: "sp2"
  }),
  linked("walks", "Walks", {
    electiveSet: SPORTS,
    offering: "sp1",
    sortOrder: 9
  }),
  linked("bows", "Bows", {
    electiveSet: CHUGIM,
    offering: "of1",
    sortOrder: 4,
    appliesTo: "OnlyThese",
    divisions: ["div2"]
  })
];
/** Every id there is, of setup and of the rows. */
const IDS = new Set<unknown>(
  [
    setup.season,
    ...LIST_KINDS.flatMap((kind) => [...setup[kind]]),
    ...ROWS
  ].map((row) => ("id" in row ? row.id : undefined))
);
IDS.delete(undefined);
const FILE: File = {
  camp: {
    ...MEDIUM.camp,
    schedules: [],
    seasons: [
      { ...SEASON_ROW, setup },
      {
        ...SEASON_ROW,
        setup: another(
          { ...setup, season: { ...setup.season, name: "Last Year" } },
          IDS
        )
      }
    ]
  },
  rows: [
    ...ROWS,
    // One camper more than the first season's.
    ...another(
      [...ROWS, camper("dogwood", "Dogwood")],
      new Set([...IDS, "dogwood"])
    )
  ]
};
const ADDRESS = `data:application/json,${encodeURIComponent(JSON.stringify(FILE))}`;

type Row = Readonly<Record<string, unknown>>;
interface View extends Row {
  readonly revision: number;
  readonly times: readonly Row[];
  readonly offerings: readonly Row[];
  readonly linkedChoices: readonly Row[];
  readonly groups: readonly Row[];
  readonly campers: readonly Row[];
  readonly seats: readonly Row[];
}
let camp: CampInTab;
const open = (
  storage: Storage = tab(),
  askCore?: (request: string) => Promise<string>
): void => {
  camp = campInThisTab(ADDRESS, storage, askCore);
  answerWith(doorOver(camp));
};
beforeEach(() => {
  open();
});
const openRun = (runId: string): Promise<View> =>
  ask("ElectiveSeatsController.openRun", { runId }) as Promise<View>;
const ids = (rows: readonly Row[]): unknown[] => rows.map(({ id }) => id);
const save = (edit: object): Promise<string> =>
  ask("LinkedChoicesController.saveLinkedChoice", {
    edit: JSON.stringify(edit)
  }) as Promise<string>;
const preview = async (recordId: string): Promise<Row> =>
  (await ask("SeasonSetupController.deletePreview", { recordId })) as Row;
const remove = (recordId: string): Promise<unknown> =>
  ask("SeasonSetupController.deleteRecord", { recordId });
/** Why it can't go, as the question says it; the delete itself then says the same. */
const why = async (recordId: string): Promise<string | null> => {
  const refusal = (await preview(recordId))["refusal"] as string | null;
  if (refusal !== null) {
    await assert.rejects(remove(recordId), says(refusal));
  }
  return refusal;
};
const says = (sentence: string) => (error: unknown) => {
  const { body } = error as { body?: { message: string } };
  assert.equal(body?.message, sentence);
  return true;
};
const linkedNamed = (id: string) => {
  const found = camp.kept("linkedChoices").find((one) => one.id === id);
  assert.ok(found);
  return found;
};
const keep = (row: KeptRow): void => {
  camp.keep([row]);
};

describe("with two of everything, the seats screen", () => {
  it("lists a season's own runs, the first made first, then by id", async () => {
    const runs = async (seasonId: string): Promise<unknown[]> =>
      ids(
        (
          (await ask("ElectiveSeatsController.seatsSetup", {
            seasonId
          })) as { runs: Row[] }
        ).runs
      );
    const inOrder = ["run-w3", "run-sports", "run-teens", "run-w2"];
    assert.deepEqual(await runs("season"), inOrder);
    assert.deepEqual(
      await runs("x-season"),
      inOrder.map((id) => `x-${id}`)
    );
  });

  it("opens each run with what is its own", async () => {
    const seen = async (runId: string): Promise<object> => {
      const view = await openRun(runId);
      return {
        set: view["setName"],
        times: view.times.map(({ day, blockId, groupIds }) => [
          day,
          blockId,
          groupIds
        ]),
        offerings: ids(view.offerings),
        linked: ids(view.linkedChoices),
        campers: view.campers.map(({ id, groupId }) => [id, groupId]),
        seats: ids(view.seats)
      };
    };
    const chugim = {
      set: "Chugim",
      offerings: ["of1", "of2", "of3", "of4"],
      linked: ["bows"]
    };
    assert.deepEqual(await seen("run-w2"), {
      ...chugim,
      times: [
        [WEDNESDAY, "b2", ["g00"]],
        [WEDNESDAY, "b2", ["g04"]]
      ],
      campers: [
        ["ash", "g00"],
        ["cedar", "g04"]
      ],
      seats: ["seat-w2"]
    });
    assert.deepEqual(await seen("run-sports"), {
      set: "Sports",
      // By their activity's name: Archery, Nature Walk.
      offerings: ["sp2", "sp1"],
      linked: ["walks"],
      times: [
        [THURSDAY, "b3", ["g00", "g01"]],
        [THURSDAY, "b3", ["g04"]]
      ],
      campers: [
        ["ash", "g01"],
        ["cedar", "g04"]
      ],
      seats: ["seat-sports"]
    });
    assert.deepEqual(await seen("run-w3"), {
      ...chugim,
      times: [
        ["2026-07-14", "b1", ["g04"]],
        ["2026-07-14", "b1", ["g09"]]
      ],
      campers: [["cedar", "g09"]],
      seats: []
    });
    assert.deepEqual(await seen("x-run-w3"), {
      set: "Chugim",
      offerings: ["x-of1", "x-of2", "x-of3", "x-of4"],
      linked: ["x-bows"],
      times: [
        ["2026-07-14", "x-b1", ["x-g04"]],
        ["2026-07-14", "x-b1", ["x-g09"]]
      ],
      campers: [["x-cedar", "x-g09"]],
      seats: []
    });
  });

  it("shows the groups of the run's own program", async () => {
    const teens = await openRun("run-teens");
    assert.deepEqual(
      teens.groups.map(({ id, divisionName }) => [id, divisionName]),
      [
        ["t-group", "Seniors"],
        // In no division.
        ["owls", null]
      ]
    );
    assert.deepEqual(
      teens.times.map(({ blockName, groupIds }) => [blockName, groupIds]),
      [
        ["Teen Hour", ["owls"]],
        ["Teen Hour", ["t-group"]]
      ]
    );
    const { groups } = await openRun("run-w2");
    assert.equal(groups.length, SEASON_ROW.setup.groups.length);
    assert.ok(
      groups.every(({ id }) => !["t-group", "owls"].includes(String(id)))
    );
  });

  it("changes a seat of one run, and nothing of the others", async () => {
    const others = () => ({
      runs: camp.kept("electiveRuns").filter(({ id }) => id !== "run-sports"),
      seats: camp.kept("seats").filter(({ run }) => run !== "run-sports")
    });
    await camp.weeks();
    const before = others();
    const view = (await ask("ElectiveSeatsController.changeSeat", {
      request: JSON.stringify({
        runId: "run-sports",
        revision: 1,
        camperId: "ash",
        day: THURSDAY,
        blockId: "b3",
        offeringId: "sp1"
      })
    })) as View;
    assert.deepEqual(
      view.seats.map(({ camperId, offeringId }) => [camperId, offeringId]),
      [
        ["ash", "sp1"],
        ["cedar", "sp2"]
      ]
    );
    assert.equal(view.revision, 2);
    assert.deepEqual(others(), before);
    // Ash has no Sports on Wednesday, only Chugim.
    await assert.rejects(
      ask("ElectiveSeatsController.changeSeat", {
        request: JSON.stringify({
          runId: "run-sports",
          revision: 2,
          camperId: "ash",
          day: WEDNESDAY,
          blockId: "b2",
          offeringId: "sp1"
        })
      }),
      says(
        "A seat is at a time when that camper has no Sports on the schedule. Reload the page."
      )
    );
  });

  it("assigns one run's seats, and keeps every other run's", async () => {
    const view = (await ask("ElectiveSeatsController.assignSeats", {
      request: JSON.stringify({
        runId: "run-w2",
        revision: 1,
        dropped: [],
        seats: [
          {
            camperId: "cedar",
            day: WEDNESDAY,
            blockId: "b2",
            offeringId: "of1",
            linkedChoiceId: null
          }
        ]
      })
    })) as View;
    assert.deepEqual(
      view.seats.map(({ camperId }) => camperId),
      ["cedar"]
    );
    assert.deepEqual(ids((await openRun("run-sports")).seats), ["seat-sports"]);
    assert.deepEqual(ids((await openRun("x-run-w2")).seats), ["x-seat-w2"]);
  });

  it("is on Roots with the shown week's run made last, in a season of two programs", async () => {
    const roots = async (seasonId: string): Promise<Row> =>
      rootsSeats(hereIn(camp), await camp.setup(seasonId));
    const table = await roots("season");
    // Made at once, the last by id. Only a week under way, or a draft, is shown before the first.
    assert.deepEqual(
      [table["seatsRunId"], table["seatsWeekId"], table["seatsScheduleId"]],
      ["run-w2", "w2", "pub-w2"]
    );
    assert.deepEqual(
      (table["seats"] as Row[]).map(({ name, taken }) => [name, taken]),
      [
        ["Archery", 0],
        ["Nature Walk", 1],
        ["Ropes Course", 0]
      ]
    );
    assert.equal((await roots("x-season"))["seatsRunId"], "x-run-w2");
    // Never a week for being published: with nothing of the first week's, it is still the first.
    for (const id of ["pub-w2", "pub-teens"]) {
      keep({ kind: "schedules", id, row: null });
    }
    assert.deepEqual((await roots("season"))["seats"], []);
  });
});

describe("with two of everything, a linked choice", () => {
  const places = async (electiveSetId: string): Promise<unknown> =>
    (
      (await ask("LinkedChoicesController.linkedChoicePlaces", {
        electiveSetId
      })) as { cells: Row[] }
    ).cells;

  it("is offered where its own set sits, in every week and program of its season", async () => {
    assert.deepEqual(await places(CHUGIM), [
      {
        weekday: "Friday",
        blockId: "t-block",
        divisionIds: ["holder", "t-div"]
      },
      {
        weekday: "Tuesday",
        blockId: "b1",
        divisionIds: ["div2", "div3"]
      },
      {
        weekday: "Wednesday",
        blockId: "b2",
        divisionIds: ["div1", "div2"]
      }
    ]);
    assert.deepEqual(await places(SPORTS), [
      {
        weekday: "Thursday",
        blockId: "b3",
        divisionIds: ["div1", "div2"]
      }
    ]);
    assert.deepEqual(await places(`x-${SPORTS}`), [
      {
        weekday: "Thursday",
        blockId: "x-b3",
        divisionIds: ["x-div1", "x-div2"]
      }
    ]);
  });

  it("goes after its own set's others, whatever another set has", async () => {
    const made = async (offeringId: string): Promise<unknown> =>
      linkedNamed(await save({ offeringId, name: "New" })).sortOrder;
    assert.equal(await made("of3"), 5);
    assert.equal(await made("sp1"), 10);
    assert.equal(await made("x-of3"), 5);
  });

  it("changes alone", async () => {
    await camp.weeks();
    const others = () =>
      camp.kept("linkedChoices").filter(({ id }) => id !== "bows");
    const before = others();
    await save({ id: "bows", name: "Arrows", seenName: "Bows" });
    assert.equal(linkedNamed("bows").name, "Arrows");
    assert.deepEqual(others(), before);
  });

  it("changed to All keeps the divisions it named, for if it is changed back", async () => {
    await save({ id: "bows", appliesTo: "All", seenAppliesTo: "OnlyThese" });
    assert.deepEqual(linkedNamed("bows").divisions, ["div2"]);
    const refusal =
      '"Bows" applies to All, so it names no divisions. Nothing was changed.';
    // Neither ticked nor unticked while it does.
    await assert.rejects(
      save({ id: "bows", divisionsOff: ["div2"] }),
      says(refusal)
    );
    await assert.rejects(
      save({ id: "bows", divisionsOn: ["div1"] }),
      says(refusal)
    );
    assert.deepEqual(linkedNamed("bows").divisions, ["div2"]);
    await save({
      id: "bows",
      appliesTo: "AllExcept",
      seenAppliesTo: "All",
      divisionsOff: ["div2"]
    });
    assert.deepEqual(linkedNamed("bows").divisions, []);
  });

  it("isn't for what holds a group in no division, though the set sits there", async () => {
    await assert.rejects(
      save({ id: "bows", divisionsOn: ["holder"] }),
      says('Chugim has no division "Owls" to choose here. Nothing was changed.')
    );
    await save({ id: "bows", divisionsOn: ["t-div"] });
    assert.deepEqual(linkedNamed("bows").divisions, ["div2", "t-div"]);
  });
});

describe("with two of everything, a delete", () => {
  const seats = (...names: string[]): string =>
    `This can't be deleted yet: it has seats in ${names.map((name) => `"${name}"`).join(", ")}. First clear them, then delete it.`;

  it("names the runs on published schedules that have it, and only those", async () => {
    assert.equal(
      await why("w2"),
      seats("Chugim · Teens", "Chugim · Week 1", "Sports · Week 1")
    );
    assert.equal(await why("w3"), seats("Chugim · Week 2"));
    assert.equal(await why(TEENS), seats("Chugim · Teens"));
    assert.equal(await why("of3"), seats("Chugim · Week 1"));
    assert.equal(await why("sp2"), seats("Sports · Week 1"));
    assert.equal(await why("sp1"), null);
    // Beside what else is in the way.
    assert.match(
      String(await why("b3")),
      /it has seats in "Sports · Week 1"\. First clear them/
    );
  });

  it("is refused for a group chosen from, or one only a seat was given in", async () => {
    assert.match(
      String(await why("g04")),
      /it has seats in "Chugim · Week 1", "Sports · Week 1"\. First clear them/
    );
    // Beside who Cabin Clean-Up covers.
    assert.match(
      String(await why("g01")),
      /it has seats in "Sports · Week 1"\. First clear them/
    );
    assert.equal(await why("g09"), seats("Chugim · Week 2"));
    assert.equal(await why("g05"), seats("Sports · Week 1"));
    assert.equal(await why("g07"), null);
  });

  it("of a set names each week it has seats in once, in the weeks' order", async () => {
    // Two programs' runs in Week 1, and one in Week 2.
    assert.equal(
      await why(CHUGIM),
      "Chugim has seats in Week 1 and Week 2. Clear them first."
    );
    assert.equal(
      await why(SPORTS),
      "Sports has seats in Week 1. Clear them first."
    );
    // Two weeks may have one name.
    await camp.changeSetup(
      ({ weeks }) => ({
        rows: weeks.map((row) => ({
          do: "change",
          kind: "weeks",
          row: { ...row, name: "Week 1" }
        }))
      }),
      { of: OPEN_SEASON }
    );
    assert.equal(
      await why(CHUGIM),
      "Chugim has seats in Week 1. Clear them first."
    );
  });

  it("of a group takes the choices made from it, when no run there is stands in the way", async () => {
    await camp.weeks();
    // Its schedule gone, no screen has this run.
    keep({ kind: "schedules", id: "pub-w3", row: null });
    assert.equal(await why("g09"), null);
    await remove("g09");
    const left = camp.kept("camperChoices");
    assert.ok(!left.some(({ id }) => id === "run-w3 cedar"));
    // Those of every other group, and season, stay.
    assert.equal(left.length, 2 * 6 - 1);
    assert.equal(camp.kept("electiveRuns").length, 8);
  });

  it("of a season counts its own campers, and each one's choices once", async () => {
    // Taken as never published, or it could only be archived.
    const lines = async (id: string): Promise<string[]> => {
      for (const row of camp.kept("schedules")) {
        keep({
          kind: "schedules",
          id: row.id,
          row: { ...row, status: "Draft" }
        });
      }
      const said = (await preview(id))["lines"] as string[];
      return said.slice(said.findIndex((line) => line.endsWith("Campers")));
    };
    await camp.weeks();
    // Six choices of three campers.
    const its = ["choices of 3 campers", "2 Seats", "3 saved schedules"];
    assert.deepEqual(await lines("season"), ["3 Campers", ...its]);
    assert.deepEqual(await lines("x-season"), ["4 Campers", ...its]);
    await remove("season");
    for (const [kind, count] of [
      ["campers", 4],
      ["electiveRuns", 4],
      ["camperChoices", 6],
      ["seats", 2],
      ["linkedChoices", 2]
    ] as const) {
      const rows = camp.kept(kind);
      assert.equal(rows.length, count, kind);
      assert.ok(rows.every(({ id }) => id.startsWith("x-")));
    }
  });
});

describe("a delete that waits its turn", () => {
  it("is refused for the week built meanwhile, whose choices it would take", async () => {
    const medium = `data:application/json,${encodeURIComponent(JSON.stringify(MEDIUM))}`;
    camp = campInThisTab(medium, tab());
    answerWith(doorOver(camp));
    const week = await hereIn(camp).opened("p2", "w2");
    // Nothing is built yet, so nothing is in the way.
    assert.equal(await why("w2"), null);
    const built = camp.records.save({
      ...generated(week, 1),
      season: "season"
    });
    const deleted = remove("w2");
    assert.ok("answer" in (await built));
    await assert.rejects(
      deleted,
      says(
        'This can\'t be deleted yet: it has seats in "Chugim · Week 1". First clear them, then delete it.'
      )
    );
    assert.equal(camp.kept("camperChoices").length, 37);
  });
});

describe("a tab that is full", () => {
  it("refuses a change after a reload too, and keeps what was there", async () => {
    let isFull = false;
    const storage = tab(() => isFull);
    open(storage);
    await save({ id: "bows", name: "Arrows", seenName: "Bows" });
    open(storage, (request) => Promise.resolve(replyTo(request)));
    isFull = true;
    await assert.rejects(
      save({ id: "bows", name: "Bows", seenName: "Arrows" }),
      says(
        "This browser didn't keep it. Make some room on this device, then try again."
      )
    );
    assert.equal(linkedNamed("bows").name, "Arrows");
  });
});

describe("with two of everything, Clear", () => {
  interface Drawn extends Row {
    readonly stamp: string;
    readonly weeks: readonly Row[];
  }
  const draw = (seasonId = "season"): Promise<Drawn> =>
    ask("ElectiveSeatsController.clearPicture", { seasonId }) as Promise<Drawn>;
  const clear = async (weekId: string | null): Promise<Row> =>
    (await ask("ElectiveSeatsController.clearElectives", {
      request: JSON.stringify({
        seasonId: "season",
        weekId,
        stamp: (await draw()).stamp
      })
    })) as Row;
  const finish = (...ids: string[]): void => {
    camp.keep(
      camp
        .kept("electiveRuns")
        .filter(({ id }) => ids.includes(id))
        .map((row, i) => ({
          kind: "electiveRuns",
          id: row.id,
          row: {
            ...row,
            status: "Final",
            finalizedAt: `2026-07-0${String(9 - i)}T09:00:00.000Z`
          }
        }))
    );
  };
  const left = (kind: "electiveRuns" | "campers" | "seats"): string[] =>
    camp
      .kept(kind)
      .map(({ id }) => id)
      .filter((id) => !id.startsWith("x-"))
      .sort();
  const theirs = (): string =>
    JSON.stringify(
      (["electiveRuns", "campers", "camperChoices", "seats"] as const).map(
        (kind) => camp.kept(kind).filter(({ id }) => id.startsWith("x-"))
      )
    );

  it("draws each week of the season with its own", async () => {
    const { weeks, ...drawn } = await draw();
    assert.deepEqual(
      weeks.map((week) => [
        week["weekId"],
        week["runs"],
        week["campers"],
        week["campersOnlyHere"],
        week["camperName"],
        week["choices"],
        week["seats"]
      ]),
      [
        // Ash, Birch and Cedar, the first two in no other week.
        ["w2", 3, 3, 2, "Ash", 5, 2],
        ["w3", 1, 1, 0, "Cedar", 1, 0]
      ]
    );
    assert.equal(drawn["campers"], 3);
    assert.equal((await draw("x-season"))["campers"], 4);
    assert.deepEqual(drawn["linked"], ["Bows", "Walks"]);
    assert.deepEqual(weeks[0]?.["working"], [
      "Sports · Week 1",
      "Chugim · Teens",
      "Chugim · Week 1"
    ]);
  });

  it("counts one sheet brought in for two schedules of a week once", async () => {
    await camp.weeks();
    const run = camp.kept("electiveRuns").find(({ id }) => id === "run-w2");
    const choices = camp
      .kept("camperChoices")
      .find(({ id }) => id === "run-w2 ash");
    camp.keep([
      { kind: "electiveRuns", id: "again", row: { ...run, id: "again" } },
      {
        kind: "camperChoices",
        id: "again ash",
        row: { ...choices, id: "again ash", run: "again" }
      }
    ]);
    const [week] = (await draw()).weeks;
    assert.deepEqual([week?.["runs"], week?.["choices"]], [4, 5]);
  });

  it("clears one week, and only the campers no other week has", async () => {
    await camp.weeks();
    finish("run-w2", "run-sports", "run-teens");
    const before = theirs();
    const [week] = (await draw()).weeks;
    assert.equal(week?.["lastFinalized"], "2026-07-09T09:00:00.000Z");
    const done = await clear("w2");
    assert.deepEqual([done["runs"], done["campers"]], [3, 2]);
    assert.deepEqual(left("electiveRuns"), ["run-w3"]);
    assert.deepEqual(left("campers"), ["cedar"]);
    assert.deepEqual(left("seats"), []);
    assert.deepEqual(
      camp
        .kept("camperChoices")
        .filter(({ id }) => !id.startsWith("x-"))
        .map(({ id }) => id),
      ["run-w3 cedar"]
    );
    assert.equal(theirs(), before);
  });

  it("asks only of the weeks it clears whether seats are worked on", async () => {
    await camp.weeks();
    finish("run-w2", "run-sports", "run-teens");
    await assert.rejects(
      clear(null),
      says(
        '"Chugim · Week 2" is still being worked on. Finalize first, then clear.'
      )
    );
    await assert.rejects(
      clear("w3"),
      says(
        '"Chugim · Week 2" is still being worked on. Finalize first, then clear.'
      )
    );
    finish("run-w3");
    const before = theirs();
    const done = await clear(null);
    assert.deepEqual([done["runs"], done["campers"]], [4, 3]);
    assert.deepEqual(left("campers"), []);
    assert.equal(theirs(), before);
  });

  it("names every run worked on, in order", async () => {
    await assert.rejects(
      clear("w2"),
      says(
        '"Chugim · Teens", "Chugim · Week 1", "Sports · Week 1" are still being worked on. Finalize first, then clear.'
      )
    );
  });
});

describe("with two of everything, who an elective set is for", () => {
  it("keeps a group, its division and its program from being deleted, as Salesforce does", async () => {
    await camp.changeSetup(
      () =>
        ({
          rows: [
            {
              do: "add",
              kind: "whoRows",
              row: {
                id: "for-owls",
                recurringActivity: null,
                electiveSet: SPORTS,
                division: null,
                group: "g07"
              }
            }
          ],
          beside: []
        }) as never,
      { of: "season" }
    );
    const [group] = (await camp.setup("season")).groups.filter(
      ({ id }) => id === "g07"
    );
    assert.ok(group);
    // The question before it doesn't say so today; the delete does.
    assert.equal((await preview("g07"))["refusal"], null);
    await assert.rejects(
      remove("g07"),
      says(
        "This can't be deleted while something else still uses it. Change that first."
      )
    );
  });
});
