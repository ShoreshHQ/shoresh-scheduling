/**
 * Elective seats finalized, changed again, downloaded, moved with the published schedule and cleared, in
 * the medium made-up camp (app/door/elective-finish.ts, -clashes, -download, -clear, published-runs.ts).
 * What is expected is what the Apex classes do (ElectiveFinalize, ElectiveDownloads, PublishedRuns,
 * ElectiveClear).
 */
import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/camp.ts";
import type { ElectiveRun } from "../app/door/elective-rows.ts";
import { otherProgramsUse } from "../app/door/other-programs.ts";
import { rainOf, rainRow } from "../app/door/rain-marks.ts";
import { laidDown } from "../app/door/start-week.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  hereIn,
  rootsSeats,
  tab,
  withElectivesOpen,
  OPEN_SEASON
} from "./app-doors.ts";
import { answerTo, generated, replyTo } from "./engine.ts";
import { todaysSeats, type TodaysSeats } from "./todays-seats.ts";

const MADE_UP = campWithTimes("medium");
const CAMP = withElectivesOpen(MADE_UP);
const SEASON = CAMP.season.id;
const SET = "a0K5g00000Chug1";
const RUN = `run-${SET}`;
const DRAFT = "generated-p2-w2";
const WEDNESDAY = "2026-07-08";
const NATURE = CAMP.offerings.find(
  ({ activity }) =>
    CAMP.activities.find(({ id }) => id === activity)?.name === "Nature Walk"
)?.id;

type Row = Readonly<Record<string, unknown>>;
interface View extends Row {
  readonly run: Row;
  readonly revision: number;
  readonly seats: readonly Row[];
  readonly campers: readonly Row[];
  readonly times: readonly Row[];
}
let today: TodaysSeats;
let camp: CampInTab;
let storage: Storage;
const open = (askCore?: (request: string) => Promise<string>): void => {
  camp = campInThisTab(fileOf(CAMP), storage, askCore);
  answerWith(doorOver(camp));
};
before(async () => {
  today = await todaysSeats();
});
beforeEach(async () => {
  storage = tab();
  open();
  const week = await hereIn(camp).opened("p2", "w2");
  const saved = await camp.records.save({
    ...generated(week, 1),
    season: SEASON
  });
  assert.ok("answer" in saved);
});

/** The week w2 closed on this activity or this place, as Setup's week marks do. */
const closeThe = (
  what: { activity?: string; location?: string },
  week = "w2",
  id = "we-closed"
) =>
  camp.changeSetup(
    () =>
      ({
        rows: [
          {
            do: "add",
            kind: "weekExceptions",
            row: {
              id,
              activity: null,
              location: null,
              group: null,
              fixedActivity: null,
              recurringActivity: null,
              week,
              ...what
            }
          }
        ],
        beside: []
      }) as never,
    { of: OPEN_SEASON }
  );

const says = (sentence: string) => (error: unknown) => {
  const { body } = error as { body?: { message: string } };
  assert.equal(body?.message, sentence);
  return true;
};
const openRun = (runId = RUN): Promise<View> =>
  ask("ElectiveSeatsController.openRun", { runId }) as Promise<View>;
const assign = async (runId = RUN): Promise<View> => {
  const view = await openRun(runId);
  const planned = answerTo(
    JSON.stringify({ call: "assignSeats", input: today.inputOf(view) })
  ) as object;
  return ask("ElectiveSeatsController.assignSeats", {
    request: JSON.stringify(today.requestOf(view, planned))
  }) as Promise<View>;
};
const finalize = async (runId = RUN, revision?: unknown): Promise<View> =>
  ask("ElectiveSeatsController.finalizeRun", {
    runId,
    revision:
      revision === undefined ? (await openRun(runId)).revision : revision
  }) as Promise<View>;
const newVersion = (runId = RUN): Promise<View> =>
  ask("ElectiveSeatsController.startNewVersion", { runId }) as Promise<View>;
const change = async (more: object, runId = RUN): Promise<View> => {
  const { revision } = await openRun(runId);
  return ask("ElectiveSeatsController.changeSeat", {
    request: JSON.stringify({
      runId,
      revision,
      day: WEDNESDAY,
      blockId: "b2",
      ...more
    })
  }) as Promise<View>;
};
const keptRun = (id = RUN): ElectiveRun => {
  const found = camp.kept("electiveRuns").find((one) => one.id === id);
  assert.ok(found);
  return found;
};
/** Its row changed as another part of the camp may change it. */
const setRun = (more: Partial<ElectiveRun>, id = RUN): void => {
  camp.keep([{ kind: "electiveRuns", id, row: { ...keptRun(id), ...more } }]);
};
const edit = (
  change: (row: Row) => object,
  kind: "activities" | "locations" | "offerings" | "programs" | "timeBlocks",
  id: string
) =>
  camp.changeSetup(
    (setup) => {
      const row = (setup[kind] as readonly (Row & { id: string })[]).find(
        (one) => one.id === id
      );
      assert.ok(row);
      return {
        rows: [{ do: "change", kind, row: { ...row, ...change(row) } }],
        beside: []
      } as never;
    },
    { of: OPEN_SEASON }
  );
/** A second week, w3. */
const addWeek = (): Promise<unknown> =>
  camp.changeSetup(
    (setup) =>
      ({
        rows: [
          {
            do: "add",
            kind: "weeks",
            row: {
              ...setup.weeks[0],
              id: "w3",
              name: "Week 2",
              startDate: "2026-07-13",
              endDate: "2026-07-17"
            }
          }
        ],
        beside: []
      }) as never,
    { of: OPEN_SEASON }
  );
const everything = (): string =>
  JSON.stringify([
    camp.kept("electiveRuns"),
    camp.kept("seats"),
    camp.kept("schedules"),
    camp.kept("camperChoices"),
    camp.kept("campers")
  ]);
/** Refused in these words, with nothing changed. */
const refuses = async (
  asking: () => Promise<unknown>,
  sentence: string
): Promise<void> => {
  const before = everything();
  await assert.rejects(asking, says(sentence));
  assert.equal(everything(), before);
};

describe("Finalize", () => {
  it("fixes the seats with the names they have, and keeps the schedule they are on", async () => {
    const assigned = await assign();
    const view = await finalize();
    assert.equal(view.run["status"], "Final");
    assert.match(String(view.run["finalizedAt"]), /^\d{4}-.*Z$/);
    assert.equal(view.revision, assigned.revision + 1);
    assert.equal(view["scheduleChanged"], false);
    const nameless = (rows: readonly Row[]) =>
      rows.map((row) => ({
        ...row,
        activityName: null,
        locationName: null,
        groupName: null
      }));
    assert.deepEqual(nameless(view.seats), assigned.seats);
    const setup = await camp.setup(OPEN_SEASON);
    for (const seat of view.seats) {
      const offering = setup.offerings.find(
        ({ id }) => id === seat["offeringId"]
      );
      const activity = setup.activities.find(
        ({ id }) => id === offering?.activity
      );
      assert.equal(seat["activityName"], activity?.name);
      assert.equal(
        seat["locationName"],
        setup.locations.find(({ id }) => id === activity?.location)?.name ??
          null
      );
      const group = camp
        .kept("camperChoices")
        .find(({ camper }) => camper === seat["camperId"])?.group;
      assert.equal(
        seat["groupName"],
        setup.groups.find(({ id }) => id === group)?.name
      );
    }
    assert.ok(view.seats.some(({ locationName }) => locationName !== null));
    const { finalSchedule } = keptRun();
    const version = camp
      .kept("schedules")
      .find(({ id }) => id === finalSchedule);
    assert.equal(version?.name, `Electives finalized: ${keptRun().name}`);
    assert.equal(version.status, "Version");
    const [built] = await camp.weeks();
    assert.deepEqual(version.days, built?.days);
    const versions = (await ask("SchedulesController.getVersions", {
      programId: "p2",
      weekId: "w2"
    })) as Row[];
    assert.deepEqual(
      versions.map(({ name, reason }) => [name, reason]),
      [[version.name, "ElectivesFinalized"]]
    );
  });

  it("is refused before any seat is assigned, and for another revision", async () => {
    await refuses(() => finalize(), "Assign seats first.");
    await assign();
    for (const old of [1, null, "2"]) {
      await refuses(
        () => finalize(RUN, old),
        "These seats have changed since you opened them. Reload the page to see them."
      );
    }
    await finalize();
    await refuses(
      () => finalize(),
      `"${keptRun().name}" is final, so its seats can't change. Choose Change seats first.`
    );
  });

  it("is refused once the schedule changed under the seats", async () => {
    await assign();
    setRun({ timesFingerprint: "0".repeat(64) });
    await refuses(
      () => finalize(),
      "Schedule changed since seats were assigned. Assign again first."
    );
  });

  it("names the seat that no longer fits, and why", async () => {
    const { seats } = await assign();
    const [first] = seats;
    assert.ok(first);
    const nameOf = (id: unknown) =>
      camp.kept("campers").find((one) => one.id === id)?.name ?? "";
    const setup = await camp.setup(OPEN_SEASON);
    const offering = setup.offerings.find(
      ({ id }) => id === first["offeringId"]
    );
    const activity = setup.activities.find(
      ({ id }) => id === offering?.activity
    )?.name;
    await edit(
      () => ({ proposed: true }),
      "offerings",
      String(first["offeringId"])
    );
    await refuses(
      () => finalize(),
      `${nameOf(first["camperId"])}'s seat in ${String(activity)} (Day 3, Period 3) no longer fits: ${String(activity)} isn't offered to their Bunk then. Move it, or assign again, then finalize.`
    );
    await edit(
      () => ({ proposed: false }),
      "offerings",
      String(first["offeringId"])
    );
    const row = camp.kept("seats").find(({ id }) => id === first["id"]);
    assert.ok(row);
    // Thursday: the first day it is on is read first, so the others before it still fit.
    camp.keep([
      { kind: "seats", id: row.id, row: { ...row, date: "2026-07-09" } }
    ]);
    await refuses(
      () => finalize(),
      `${nameOf(first["camperId"])}'s seat in ${String(activity)} (Day 4) no longer fits: their Bunk has no elective time then now. Move it, or assign again, then finalize.`
    );
  });

  it("is refused while an elective is over its seats, one at its seats is not", async () => {
    const { seats, times } = await assign();
    const at = times.find((time) =>
      seats.some(
        ({ offeringId, camperId }) =>
          offeringId === "of1" &&
          (time["groupIds"] as string[]).includes(
            camp.kept("camperChoices").find(({ camper }) => camper === camperId)
              ?.group ?? ""
          )
      )
    );
    assert.ok(at);
    const count = seats.filter(({ offeringId, camperId }) => {
      const group = camp
        .kept("camperChoices")
        .find(({ camper }) => camper === camperId)?.group;
      return (
        offeringId === "of1" &&
        (at["groupIds"] as string[]).includes(group ?? "")
      );
    }).length;
    assert.ok(count > 1);
    // No other time has as many, so this one alone is over.
    await edit(() => ({ seats: count - 1 }), "offerings", "of1");
    await assert.rejects(finalize(), (error: unknown) => {
      const { body } = error as { body: { message: string } };
      assert.match(
        body.message,
        /^Archery is over its seats on Day 3, Period 3: \d+ of \d+\. Move a camper, then finalize\.$/
      );
      return true;
    });
    await edit(() => ({ seats: null }), "offerings", "of1");
    assert.equal((await finalize()).run["status"], "Final");
  });

  it("is refused while a place holds more than fits then", async () => {
    await assign();
    // Nature Walk there, once for each of the three divisions choosing then.
    const fits = (groupsThatFit: number) =>
      edit(() => ({ groupsThatFit }), "locations", "loc2");
    for (const few of [2, 1]) {
      await fits(few);
      await refuses(
        () => finalize(),
        "Double-booked on the schedule (Nature Center, Day 3, Period 3). Fix it, then finalize."
      );
    }
    await fits(3);
    // Archery and Ropes Course are at one place: five times one of them is offered.
    await edit(() => ({ groupsThatFit: 1 }), "locations", "loc4");
    await fits(2);
    await refuses(
      () => finalize(),
      "Double-booked on the schedule (Main Field, Day 3, Period 3; Nature Center, Day 3, Period 3). Fix it, then finalize."
    );
    await edit(() => ({ groupsThatFit: 5 }), "locations", "loc4");
    await fits(3);
    assert.equal((await finalize()).run["status"], "Final");
  });

  for (const [way, takeOut] of [
    [
      "no proposed one",
      () => edit(() => ({ proposed: true }), "offerings", NATURE ?? "")
    ],
    [
      "no closed one",
      async () => {
        await closeThe({
          activity:
            CAMP.offerings.find(({ id }) => id === NATURE)?.activity ?? ""
        });
      }
    ]
  ] as const)
    it(`counts a carried-on activity at a place, and a deleted group's electives, but ${way}`, async () => {
      const CLASH =
        "Double-booked on the schedule (Nature Center, Day 3, Period 3). Fix it, then finalize.";
      await assign();
      await finalize();
      const { finalSchedule } = keptRun();
      const built = camp
        .kept("schedules")
        .find(({ id }) => id === finalSchedule);
      const wednesday = built?.days.find(({ date }) => date === WEDNESDAY);
      assert.ok(built && wednesday);
      type Day = typeof wednesday;
      /** The seats assigned again, on a schedule whose Wednesday is this. */
      const assignOn = async (day: Day): Promise<void> => {
        const days = built.days.map((one) => (one === wednesday ? day : one));
        const row = { ...built, id: "changed", days };
        camp.keep([{ kind: "schedules", id: row.id, row }]);
        setRun({ status: "Committed", schedule: row.id, finalSchedule: null });
        await assign();
      };
      // Its place holds the three divisions' electives and no more.
      const at = wednesday.blocks.findIndex(({ id }) => id === "b2");
      const swim = wednesday.items.findIndex(({ kind }) => kind === "A");
      const activity = wednesday.items[swim]?.id;
      assert.ok(at > 0 && activity);
      await edit(() => ({ location: "loc2" }), "activities", activity);
      const [first = "", ...others] = wednesday.rows;
      const cells = first.split(",");
      cells.splice(at - 1, 2, String(swim + 1), "^");
      await assignOn({ ...wednesday, rows: [cells.join(","), ...others] });
      await refuses(() => finalize(), CLASH);

      const [group, ...groups] = wednesday.groups;
      assert.ok(group);
      await assignOn({
        ...wednesday,
        groups: [{ ...group, id: "deleted" }, ...groups]
      });
      await refuses(() => finalize(), CLASH);

      await edit(() => ({ groupsThatFit: 1 }), "locations", "loc2");
      await takeOut();
      await edit(() => ({ groupsThatFit: 20 }), "locations", "loc4");
      await assignOn({
        ...wednesday,
        groups: wednesday.groups.map((one, i) =>
          i < 2 ? { ...one, id: `deleted ${String(i)}` } : one
        )
      });
      assert.equal((await finalize()).run["status"], "Final");
    });

  describe("with another program that shares a place (ELECT-5.13)", () => {
    const IN_USE =
      "Double-booked on the schedule (Archery Field, Day 3, Period 3, in use by Teen Archery). Fix it, then finalize.";
    const FIELD = "teens-field";
    const added = (kind: string, row: object) => ({ do: "add", kind, row });
    const setUp = (rows: readonly object[]) =>
      camp.changeSetup(() => ({ rows, beside: [] }) as never, {
        of: OPEN_SEASON
      });
    const marked = (target: object) =>
      added("weekExceptions", {
        id: "teen-off",
        week: "w2",
        group: null,
        activity: null,
        location: null,
        fixedActivity: null,
        recurringActivity: null,
        ...target
      });

    /** Archery on a field that holds what this program puts there, and Teens there from 10:30 on Wednesday. */
    beforeEach(async () => {
      const setup = await camp.setup(OPEN_SEASON);
      const [program] = setup.programs;
      const block = setup.timeBlocks.find(({ id }) => id === "b2");
      const archery = setup.activities.find(({ name }) => name === "Archery");
      assert.ok(program && block && archery);
      await setUp([
        added("locations", {
          ...setup.locations[0],
          id: FIELD,
          name: "Archery Field",
          // Two divisions have Archery then.
          groupsThatFit: 2
        }),
        {
          do: "change",
          kind: "activities",
          row: { ...archery, location: FIELD }
        },
        added("programs", { ...program, id: "teens", name: "Teens" }),
        added("divisions", {
          ...setup.divisions[0],
          id: "teen-div",
          program: "teens",
          name: "Seniors"
        }),
        added("groups", {
          ...setup.groups[0],
          id: "teen-group",
          division: "teen-div",
          name: "Teen 1"
        }),
        added("timeBlocks", {
          ...block,
          id: "teen-block",
          program: "teens",
          startTime: "10:30",
          endTime: "11:30"
        }),
        added("fixedActivities", {
          ...setup.fixedActivities[0],
          id: "teen-archery",
          program: "teens",
          name: "Teen Archery",
          location: FIELD,
          timeBlock: "teen-block",
          lastTimeBlock: "teen-block",
          length: 1,
          earlyDay: null,
          earlyBlocks: 0
        })
      ]);
      await assign();
    });

    /** The Teens' week with its fixed activity, or with every cell open. */
    const teensWeek = async (
      status: "Draft" | "Published",
      isOpen: boolean,
      week = "w2"
    ): Promise<void> => {
      const days = await laidDown(
        await camp.setup(OPEN_SEASON),
        { season: SEASON, program: "teens", week },
        (request) => Promise.resolve(replyTo(request))
      );
      assert.equal(days.length, 5);
      camp.keep([
        {
          kind: "schedules",
          id: "teens-week",
          row: {
            id: "teens-week",
            program: "teens",
            week,
            status,
            origin: "Manual",
            name: null,
            revision: 1,
            option: null,
            notes: null,
            days: days.map((day) => {
              const open = day.rows.map((cells) => cells.replace(/[^,]/g, ""));
              return { ...day, rows: isOpen ? open : day.rows, locks: open };
            })
          }
        }
      ]);
    };

    it("counts what it does there then, for any part of the time, and says so", async () => {
      await refuses(() => finalize(), IN_USE);
      await edit(() => ({ groupsThatFit: 3 }), "locations", FIELD);
      assert.equal((await finalize()).run["status"], "Final");
    });

    it("counts only the special day's own schedule on a day it replaces, never another program's regular day (ELECT-5.13)", async () => {
      await refuses(() => finalize(), IN_USE);
      await putOnWith("Wednesday", ownBlocks);
      await assign();
      // The Teens' Archery is on their regular Wednesday, which is not happening: not counted.
      assert.equal((await finalize()).run["status"], "Final");
    });

    it("still counts another program on the week's ordinary days when another day has a special day (ELECT-5.13)", async () => {
      await putOnWith("Tuesday", () => null);
      await assign();
      await refuses(() => finalize(), IN_USE);
    });

    it("still refuses a real clash inside the special day's own schedule, with no other program named (ELECT-5.13)", async () => {
      await putOnWith("Wednesday", ownBlocks);
      await assign();
      await edit(() => ({ groupsThatFit: 1 }), "locations", FIELD);
      await refuses(
        () => finalize(),
        "Double-booked on the schedule (Archery Field, Day 3, Period 3). Fix it, then finalize."
      );
    });

    it("counts its published week in place of its set times, and never a draft", async () => {
      await teensWeek("Draft", true);
      await refuses(() => finalize(), IN_USE);
      await teensWeek("Published", true);
      assert.equal((await finalize()).run["status"], "Final");
    });

    it("counts what is on its published week", async () => {
      await teensWeek("Published", false);
      await refuses(() => finalize(), IN_USE);
    });

    it("counts its set times on a day its published week lacks", async () => {
      await teensWeek("Published", true);
      const [row] = camp
        .kept("schedules")
        .filter(({ id }) => id === "teens-week");
      assert.ok(row);
      camp.keep([
        {
          kind: "schedules",
          id: row.id,
          row: {
            ...row,
            days: row.days.filter(({ date }) => date !== WEDNESDAY)
          }
        }
      ]);
      await refuses(() => finalize(), IN_USE);
    });

    it("counts each of its set times that overlap, once", async () => {
      const setup = await camp.setup(OPEN_SEASON);
      const block = setup.timeBlocks.find(({ id }) => id === "teen-block");
      // Setup refuses to save these; a camp's file can still hold them.
      const overlapping: typeof setup = {
        ...setup,
        recurringActivities: [
          ...setup.recurringActivities,
          ...["Teen Targets", "Teen Quivers"].map(
            (name) =>
              ({
                ...setup.recurringActivities[0],
                id: name,
                program: "teens",
                name,
                location: FIELD,
                timeBlock: "teen-block",
                lastTimeBlock: "teen-block",
                length: 1,
                days: ["Wednesday"]
              }) as (typeof setup.recurringActivities)[number]
          )
        ]
      };
      assert.ok(block);
      const uses = await otherProgramsUse(
        { askCoreRaw: (request) => Promise.resolve(replyTo(request)) },
        overlapping,
        [],
        { season: SEASON, program: "p2", week: "w2" }
      );
      assert.deepEqual(
        uses
          .filter(({ date }) => date === WEDNESDAY)
          .map(({ start, place, groups, names }) => [
            start,
            place,
            groups,
            ...names
          ]),
        [
          [
            block.startTime,
            FIELD,
            3,
            "Teen Archery",
            "Teen Quivers",
            "Teen Targets"
          ]
        ]
      );
    });

    it("goes by this week alone, whatever is published or off in another", async () => {
      await addWeek();
      await teensWeek("Published", true, "w3");
      await setUp([marked({ week: "w3", location: FIELD })]);
      await refuses(() => finalize(), IN_USE);
    });

    it("counts no other time", async () => {
      await camp.changeSetup(
        (setup) =>
          ({
            rows: [
              {
                do: "change",
                kind: "timeBlocks",
                row: {
                  ...setup.timeBlocks.find(({ id }) => id === "teen-block"),
                  startTime: "10:45"
                }
              }
            ],
            beside: []
          }) as never,
        { of: OPEN_SEASON }
      );
      assert.equal((await finalize()).run["status"], "Final");
    });

    for (const [what, target] of [
      ["its group is away", { group: "teen-group" }],
      ["it is off", { fixedActivity: "teen-archery" }],
      ["the place is closed", { location: FIELD }]
    ] as const) {
      it(`counts nothing in a week ${what}, published or not`, async () => {
        // Published first: what is off since is still on it.
        await teensWeek("Published", false);
        await setUp([marked(target)]);
        // A closed place closes the electives held there too (ELECT-4.13): seat again first.
        if ("location" in target) await assign();
        assert.equal((await finalize()).run["status"], "Final");
        const { schedule, timesFingerprint } = keptRun();
        setRun({ status: "Committed", schedule, timesFingerprint });
        camp.keep([{ kind: "schedules", id: "teens-week", row: null }]);
        assert.equal((await finalize()).run["status"], "Final");
      });
    }

    it("never counts this program's own published week as another's", async () => {
      await edit(() => ({ groupsThatFit: 3 }), "locations", FIELD);
      const [built] = await camp.weeks();
      assert.ok(built);
      const archery = (await camp.setup(OPEN_SEASON)).activities.find(
        ({ location }) => location === FIELD
      );
      assert.ok(archery);
      const days = built.days.map((day) => ({
        ...day,
        items: [
          { ...day.items[0], kind: "A", id: archery.id, name: "Archery" }
        ],
        rows: day.rows.map((_, g) =>
          day.blocks.map(() => (g === 0 ? "1" : "")).join(",")
        )
      })) as typeof built.days;
      camp.keep([
        {
          kind: "schedules",
          id: "own-week",
          row: {
            id: "own-week",
            program: "p2",
            week: "w2",
            status: "Published",
            origin: "Manual",
            name: null,
            revision: 1,
            option: null,
            notes: null,
            days
          }
        }
      ]);
      assert.equal((await finalize()).run["status"], "Final");
    });
  });

  it("looks again when a seat changed while the core was asked", async () => {
    await assign();
    const { revision } = await openRun();
    let isMoved = false;
    open((request) => {
      if (request.includes('"placeClashes"') && !isMoved) {
        isMoved = true;
        setRun({ revision: revision + 1 });
      }
      return Promise.resolve(replyTo(request));
    });
    await assert.rejects(
      finalize(RUN, revision),
      says(
        "These seats have changed since you opened them. Reload the page to see them."
      )
    );
    assert.equal(keptRun().status, "Committed");
    assert.deepEqual(camp.kept("schedules"), []);
  });

  it("is refused in an archived season", async () => {
    await assign();
    await camp.archive(SEASON, true);
    const before = everything();
    await assert.rejects(finalize());
    assert.equal(everything(), before);
  });
});

type Built = Awaited<ReturnType<CampInTab["weeks"]>>[number]["days"][number];
const putOnWith = async (
  day: string,
  planOf: (
    plan: { revision: number } & Pick<
      Built,
      "blocks" | "groups" | "items" | "rows"
    >
  ) => object | null
): Promise<void> => {
  const { days } = (await camp.weeks())[0] ?? { days: [] };
  const from = days.find(({ date }) => date === WEDNESDAY);
  assert.ok(from);
  const { blocks, groups, items, rows } = from;
  await camp.changeSetup(
    () =>
      ({
        rows: [
          {
            do: "add",
            kind: "specialDays",
            row: {
              id: "color-war",
              name: "Color War",
              notes: null,
              sortOrder: 1,
              plan: planOf({ revision: 1, blocks, groups, items, rows })
            }
          },
          {
            do: "add",
            kind: "specialDates",
            row: {
              id: "on-it",
              week: "w2",
              day,
              specialDay: "color-war",
              specialEvent: null
            }
          }
        ]
      }) as never,
    { of: OPEN_SEASON }
  );
};
/** The special day's own schedule is a copy of the day's: its time blocks have the same ids as the regular ones. */
const ownBlocks = <T>(plan: T): T => plan;
const timesOf = (view: View): string[] =>
  view.times.map(({ day, blockId }) => `${String(day)}|${String(blockId)}`);

describe("on a day with a special day (ELECT-4.8)", () => {
  /** On this day, with a schedule of its own the elective set is in, or none. */
  const putOn = async (
    day: "Tuesday" | "Wednesday" | "Saturday",
    withSet = false
  ): Promise<void> => {
    await putOnWith(day, (plan) => (withSet ? plan : null));
  };
  it("offers no time on the day under a special day that has no schedule yet, and finalizes nothing there (ELECT-4.8)", async () => {
    const before = await assign();
    assert.ok(timesOf(before).some((one) => one.startsWith(WEDNESDAY)));
    await putOn("Wednesday");
    const after = await openRun();
    assert.deepEqual(
      timesOf(after),
      timesOf(before).filter((one) => !one.startsWith(WEDNESDAY))
    );
    assert.equal(after["scheduleChanged"], true);
    await refuses(
      () => finalize(RUN, after.revision),
      "Schedule changed since seats were assigned. Assign again first."
    );
  });

  it("offers the set at the special day's own times, not the cells under it, and assigns, moves, finalizes and downloads them (ELECT-4.8)", async () => {
    await putOnWith("Wednesday", ownBlocks);
    const before = await openRun();
    const own = timesOf(before).filter((one) => one.startsWith(WEDNESDAY));
    assert.ok(own.length > 0);
    assert.ok(own.every((one) => one.includes("|special-")));
    const assigned = await assign();
    assert.ok(
      assigned.seats.length > 0 &&
        assigned.seats.every(({ day, blockId }) =>
          timesOf(before).includes(`${String(day)}|${String(blockId)}`)
        )
    );
    assert.ok(
      assigned.seats.some(({ blockId }) =>
        String(blockId).startsWith("special-")
      )
    );
    const alternatives = (seat: Row): string[] =>
      (
        assigned.times.find(
          (one) =>
            one["day"] === seat["day"] && one["blockId"] === seat["blockId"]
        )?.["offeringIds"] as string[] | undefined
      )?.filter((id) => id !== seat["offeringId"]) ?? [];
    const seat = assigned.seats.find(
      (one) =>
        String(one["blockId"]).startsWith("special-") &&
        !one["locked"] &&
        alternatives(one).length > 0
    );
    assert.ok(seat, "a seat at the special day's time that can move");
    const [other] = alternatives(seat);
    const moved = await change({
      camperId: seat["camperId"],
      offeringId: other,
      day: seat["day"],
      blockId: seat["blockId"]
    });
    assert.equal(
      moved.seats.find(({ camperId }) => camperId === seat["camperId"])?.[
        "offeringId"
      ],
      other
    );
    const done = await finalize();
    assert.equal(done.run["status"], "Final");
    const week = (await downloaded()).find(({ day }) => day === WEDNESDAY);
    assert.ok(week);
    assert.ok(week.blocks.every(({ id }) => String(id).startsWith("special-")));
  });

  it("counts a place at the special day's own times, so a clash there is refused as on any day (ELECT-4.8)", async () => {
    await putOnWith("Wednesday", ownBlocks);
    await assign();
    const fits = (groupsThatFit: number) =>
      edit(() => ({ groupsThatFit }), "locations", "loc2");
    // Nature Walk, once for each of the three divisions choosing then.
    await fits(2);
    await refuses(
      () => finalize(),
      "Double-booked on the schedule (Nature Center, Day 3, Period 3). Fix it, then finalize."
    );
    await fits(3);
    assert.equal((await finalize()).run["status"], "Final");
  });

  it("downloads the elective cells of the special day's own times, and none in the blocks it doesn't have (ELECT-4.8)", async () => {
    await putOnWith("Wednesday", ownBlocks);
    await assign();
    await finalize();
    const day = (await downloaded()).find(({ day }) => day === WEDNESDAY);
    assert.ok(day);
    const [first] = day.bunks;
    assert.ok(first);
    assert.ok(first.cells.length > 0);
    assert.ok(
      day.bunks.some(({ cells }) => cells.some(({ kind }) => kind === "E"))
    );
    assert.ok(
      day.blocks.every(({ id }) => String(id).startsWith("special-")) &&
        day.blocks.length > 0
    );
  });

  it("never reads a seat at a regular time as one at the special day's time of the same id (ELECT-6.4)", async () => {
    const before = await assign();
    const regular = before.seats.find(({ day }) => day === WEDNESDAY);
    assert.ok(regular);
    // The special day's own schedule has the same time block ids as the regular one.
    await putOnWith("Wednesday", ownBlocks);
    const after = await openRun();
    assert.equal(after["scheduleChanged"], true);
    assert.ok(
      timesOf(after)
        .filter((one) => one.startsWith(WEDNESDAY))
        .every((one) => one.includes("|special-"))
    );
    await refuses(
      () => finalize(RUN, after.revision),
      "Schedule changed since seats were assigned. Assign again first."
    );
    // Assigned again, the seats are at the special day's times.
    const again = await assign();
    const onIt = again.seats.filter(({ day }) => day === WEDNESDAY);
    assert.ok(onIt.length > 0);
    assert.ok(
      onIt.every(({ blockId }) => String(blockId).startsWith("special-"))
    );
  });

  it("lets Clear go once the seats on a special day are final, as on any day (ELECT-4.8)", async () => {
    await putOnWith("Wednesday", ownBlocks);
    await assign();
    await finalize();
    const picture = (await ask("ElectiveSeatsController.clearPicture", {
      seasonId: SEASON
    })) as { stamp: string };
    const cleared = (await ask("ElectiveSeatsController.clearElectives", {
      request: JSON.stringify({
        seasonId: SEASON,
        weekId: null,
        stamp: picture.stamp
      })
    })) as Row;
    assert.equal(cleared["runs"], 1);
  });

  it("changes nothing where neither day has the set", async () => {
    const before = await assign();
    await putOn("Tuesday");
    assert.deepEqual(await openRun(), before);
    assert.equal((await finalize()).run["status"], "Final");
  });

  it("changes nothing on a day the program doesn't run", async () => {
    const before = await assign();
    await camp.changeSetup(
      ({ weeks }) =>
        ({
          rows: [
            {
              do: "change",
              kind: "weeks",
              row: {
                ...weeks.find(({ id }) => id === "w2"),
                endDate: "2026-07-11"
              }
            }
          ]
        }) as never,
      { of: OPEN_SEASON }
    );
    await putOn("Saturday", true);
    assert.deepEqual((await openRun()).seats, before.seats);
    await finalize();
    assert.deepEqual(
      (await downloaded()).map(({ day }) => day),
      WEEK
    );
  });

  const TUESDAY = "2026-07-07";
  const WEEK = ["2026-07-06", TUESDAY, WEDNESDAY, "2026-07-09", "2026-07-10"];
  const downloaded = async (): Promise<
    {
      day: string;
      blocks: Row[];
      bunks: { groupId: string; cells: Row[] }[];
    }[]
  > =>
    (
      (await ask("ElectiveSeatsController.runDownload", { runId: RUN })) as {
        days: never;
      }
    ).days;

  it("downloads the special day's own schedule in place of the day under it, as it was at Finalize (ELECT-5.6)", async () => {
    await assign();
    const war = { kind: "T", id: null, name: "Tug Of War" };
    await putOnWith("Tuesday", ({ blocks, groups, rows, ...plan }) => ({
      ...plan,
      blocks: blocks.slice(0, 1).map((one) => ({ ...one, name: "Morning" })),
      groups,
      items: [war],
      rows: rows.map(() => "1")
    }));
    await finalize();
    const before = await downloaded();
    assert.deepEqual(
      before.map(({ day }) => day),
      WEEK
    );
    const its = before.find(({ day }) => day === TUESDAY);
    assert.ok(its);
    assert.deepEqual(
      its.blocks.map(({ name }) => name),
      ["Morning"]
    );
    assert.ok(its.bunks.length > 0);
    for (const { cells } of its.bunks) {
      assert.deepEqual(
        cells.map(({ name, kind, blocks }) => [name, kind, blocks]),
        [["Tug Of War", "T", 1]]
      );
    }
    // Changed since, it is still the one it was finalized with.
    await camp.changeSetup(
      ({ specialDays }) =>
        ({
          rows: [
            {
              do: "change",
              kind: "specialDays",
              row: { ...specialDays[0], plan: null }
            }
          ]
        }) as never,
      { of: OPEN_SEASON }
    );
    assert.deepEqual(await downloaded(), before);
  });

  it("downloads no such day when the special day has no schedule, never the day under it", async () => {
    await assign();
    await putOn("Tuesday");
    await finalize();
    assert.deepEqual(
      (await downloaded()).map(({ day }) => day),
      WEEK.filter((day) => day !== TUESDAY)
    );
  });

  it("has its kept special days go when the version is deleted", async () => {
    await assign();
    await putOn("Tuesday");
    await finalize();
    const versionId = keptRun().finalSchedule;
    const keptWith = () =>
      camp.kept("publishedSpecials").filter(({ id }) => id === versionId);
    assert.equal(keptWith()[0]?.specials.length, 1);
    // It can go once no run is shown from it.
    camp.keep([{ kind: "electiveRuns", id: RUN, row: null }]);
    await ask("GeneratedScheduleController.deleteVersion", {
      scheduleId: DRAFT,
      versionId
    });
    assert.ok(camp.kept("schedules").every(({ id }) => id !== versionId));
    assert.deepEqual(keptWith(), []);
  });

  it("downloads the days as they were when a special day came after Finalize", async () => {
    await assign();
    await finalize();
    const before = await downloaded();
    await putOn("Tuesday");
    assert.deepEqual(await downloaded(), before);
  });

  it("shows a final run as it was finalized, says the schedule changed, and starts a new version to go on with", async () => {
    await assign();
    const before = await finalize();
    await putOn("Wednesday");
    assert.deepEqual(await openRun(), { ...before, scheduleChanged: true });
    const copy = await newVersion();
    assert.equal(copy.run["status"], "Committed");
    assert.equal(copy["scheduleChanged"], false);
  });
});

describe("a closed elective (ELECT-4.13)", () => {
  /** The offering with the most seats once assigned, and its activity and place. */
  const busiest = async (): Promise<{
    id: string;
    activity: string;
    place: string | null;
  }> => {
    const view = await assign();
    const counts = new Map<string, number>();
    for (const { offeringId } of view.seats) {
      counts.set(String(offeringId), (counts.get(String(offeringId)) ?? 0) + 1);
    }
    const [id] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [];
    const offering = CAMP.offerings.find((one) => one.id === id);
    assert.ok(offering, "some offering has campers");
    const place =
      CAMP.activities.find(({ id: one }) => one === offering.activity)
        ?.location ?? null;
    return { id: offering.id, activity: offering.activity, place };
  };
  const seatedIn = (view: View, offering: string): number =>
    view.seats.filter((seat) => seat["offeringId"] === offering).length;

  it("seats nobody in an offering whose activity is closed that week, and the others as before", async () => {
    const top = await busiest();
    await closeThe({ activity: top.activity });
    const closed = await assign();
    assert.equal(seatedIn(closed, top.id), 0);
    assert.ok(closed.seats.length > 0, "the other offerings still seat");
  });

  it("closes an offering whose place is closed", async () => {
    const top = await busiest();
    assert.ok(top.place, "the offering has a place");
    await closeThe({ location: top.place });
    assert.equal(seatedIn(await assign(), top.id), 0);
  });

  it("takes no room at its place in Finalize's double-booked check", async () => {
    await assign();
    // Nature Walk there, once for each of the three divisions: over a place that fits one.
    await edit(() => ({ groupsThatFit: 1 }), "locations", "loc2");
    await refuses(
      () => finalize(),
      "Double-booked on the schedule (Nature Center, Day 3, Period 3). Fix it, then finalize."
    );
    await closeThe({ location: "loc2" });
    await assign();
    assert.equal((await finalize()).run["status"], "Final");
  });

  it("offers Nature Walk at no time on the made-up camp as it is, its place being closed in the week", async () => {
    storage = tab();
    camp = campInThisTab(fileOf(MADE_UP), storage);
    answerWith(doorOver(camp));
    const week = await hereIn(camp).opened("p2", "w2");
    assert.ok(
      "answer" in
        (await camp.records.save({ ...generated(week, 1), season: SEASON }))
    );
    const view = await assign();
    assert.ok(view.seats.length > 0);
    assert.equal(seatedIn(view, String(NATURE)), 0);
    assert.ok(
      view.times.every(
        ({ offeringIds }) => !(offeringIds as string[]).includes(String(NATURE))
      )
    );
  });

  it("does not count another week's closure", async () => {
    await addWeek();
    await closeThe({ location: "loc2" }, "w3");
    const view = await openRun();
    assert.ok(
      view.times.some(({ offeringIds }) =>
        (offeringIds as string[]).includes(String(NATURE))
      )
    );
  });

  it("keeps a final run's rosters as finalized, whatever is closed after", async () => {
    const top = await busiest();
    const done = await finalize();
    assert.equal(done.run["status"], "Final");
    const before = JSON.stringify([done.seats, done.times]);
    await closeThe({ activity: top.activity });
    const later = await openRun();
    assert.equal(JSON.stringify([later.seats, later.times]), before);
    assert.equal(later["scheduleChanged"], true, "it says it is out of date");
  });

  it("is not out of date once Assign has seated everyone elsewhere and it is finalized, nor for a closed elective nobody is seated in", async () => {
    const top = await busiest();
    await closeThe({ activity: top.activity });
    await assign();
    const done = await finalize();
    assert.equal(done["scheduleChanged"], false);
    assert.equal((await openRun())["scheduleChanged"], false);
    // Another elective of the set, with no seat in it, closed afterwards.
    const empty = CAMP.offerings.find(
      ({ electiveSet, id }) =>
        electiveSet === SET && seatedIn(done, id) === 0 && id !== top.id
    );
    assert.ok(empty, "an elective of the set has nobody in it");
    await closeThe({ activity: empty.activity }, "w2", "we-empty");
    assert.equal((await openRun())["scheduleChanged"], false);
  });

  /** Seat (camper, day, block) -> offering, as the run holds them. */
  const heldBy = (view: View): Map<string, string> =>
    new Map(
      view.seats.map((seat) => [
        `${String(seat["camperId"])}|${String(seat["day"])}|${String(seat["blockId"])}`,
        String(seat["offeringId"])
      ])
    );

  it("says what is closed, saves nothing by looking, and Assign moves only the campers seated there (ELECT-4.13)", async () => {
    const top = await busiest();
    const before = await openRun();
    const was = heldBy(before);
    const inClosed = [...was].filter(([, offering]) => offering === top.id);
    assert.ok(inClosed.length > 0);
    await closeThe({ activity: top.activity });
    const looked = await openRun();
    assert.deepEqual(looked["closedOfferingIds"], [top.id]);
    assert.equal(looked.revision, before.revision, "looking saves nothing");
    assert.deepEqual(heldBy(looked), was);
    const after = await assign();
    const now = heldBy(after);
    assert.equal(seatedIn(after, top.id), 0);
    for (const [key, offering] of was) {
      if (offering !== top.id) assert.equal(now.get(key), offering, key);
    }
  });

  it("seats again a camper whose locked seat is in something closed, unlocked", async () => {
    const top = await busiest();
    const seat = camp
      .kept("seats")
      .find(({ run, offering }) => run === RUN && offering === top.id);
    assert.ok(seat);
    camp.keep([{ kind: "seats", id: seat.id, row: { ...seat, locked: true } }]);
    await closeThe({ activity: top.activity });
    const after = await assign();
    assert.equal(seatedIn(after, top.id), 0);
    assert.ok(
      after.seats.every((one) => one["locked"] !== true),
      "the new seat is unlocked"
    );
  });

  it("deletes only the seats of campers who can't be seated again, never the camper or their choices", async () => {
    await assign();
    const campers = JSON.stringify(camp.kept("campers"));
    const choices = JSON.stringify(camp.kept("camperChoices"));
    for (const { activity } of CAMP.offerings.filter(
      ({ electiveSet }) => electiveSet === SET
    )) {
      await closeThe({ activity }, "w2", `we-${activity}`);
    }
    const after = await assign();
    assert.equal(after.seats.length, 0, "nothing is open to seat them in");
    assert.equal(JSON.stringify(camp.kept("campers")), campers);
    assert.equal(JSON.stringify(camp.kept("camperChoices")), choices);
    assert.ok(after.campers.length > 0);
  });

  it("is Assign as it is today on a second press, once nobody is seated in something closed", async () => {
    const top = await busiest();
    await closeThe({ activity: top.activity });
    await assign();
    // Nothing is seated in something closed now, so Assign works everyone out again as it always has
    // (which can move others: the seats were not locked).
    const view = await openRun();
    assert.deepEqual(view["closedOfferingIds"], [top.id]);
    const plan = today.planSeats(view);
    const second = await assign();
    const key = (seat: Row): string =>
      [seat["camperId"], seat["day"], seat["blockId"], seat["offeringId"]].join(
        "|"
      );
    assert.deepEqual(
      second.seats.map(key).sort(),
      plan.seats
        .map((seat) =>
          [seat.camperId, seat.day, seat.blockId, seat.offeringId].join("|")
        )
        .sort()
    );
  });

  it("is refused in Finalize, in these words, while a draft seat is in something closed", async () => {
    const top = await busiest();
    await closeThe({ activity: top.activity });
    const view = await openRun();
    const name = CAMP.activities.find(({ id }) => id === top.activity)?.name;
    await assert.rejects(
      () => finalize(RUN, view.revision),
      (error: unknown) => {
        const { body } = error as { body?: { message: string } };
        assert.match(
          body?.message ?? "",
          new RegExp(
            `'s seat in ${String(name)} \\(.*\\) no longer fits: ${String(name)} is closed that week\\. Move it, or assign again, then finalize\\.$`
          )
        );
        return true;
      }
    );
  });

  it("is carried into a new version as a locked seat in something closed, which Assign then seats again", async () => {
    const top = await busiest();
    const seat = camp
      .kept("seats")
      .find(({ run, offering }) => run === RUN && offering === top.id);
    assert.ok(seat);
    camp.keep([{ kind: "seats", id: seat.id, row: { ...seat, locked: true } }]);
    await finalize();
    await closeThe({ activity: top.activity });
    const copy = await newVersion();
    assert.deepEqual(
      copy.seats.map(({ camperId }) => camperId),
      [seat.camper],
      "the lock is carried, nothing is lost silently"
    );
    assert.deepEqual(copy["closedOfferingIds"], [top.id]);
    const again = await assign(String(copy.run["id"]));
    assert.equal(seatedIn(again, top.id), 0);
  });

  it("changes nothing for a camper not seated there, and a final run says nothing is closed", async () => {
    const top = await busiest();
    await finalize();
    await closeThe({ activity: top.activity });
    const later = await openRun();
    assert.deepEqual(later["closedOfferingIds"], []);
  });

  it("changes nothing when what is closed is none of the set's electives", async () => {
    const before = await assign();
    const other = CAMP.activities.find(
      ({ id }) => !CAMP.offerings.some(({ activity }) => activity === id)
    );
    assert.ok(other);
    await closeThe({ activity: other.id });
    const after = await assign();
    assert.deepEqual(after.seats, before.seats);
  });
});

describe("Finalize's kept schedule", () => {
  it("keeps the marks rainy days left", async () => {
    await assign();
    // A mark stands only on a cell that has the activity.
    const day = (await camp.weeks())[0]?.days[0];
    assert.ok(day);
    const cells = (day.rows[0] ?? "").split(",");
    const itemAt = (cell: string) => day.items[Number(cell) - 1];
    const at = cells.findIndex((cell) => itemAt(cell)?.kind === "A");
    const activity = itemAt(cells[at] ?? "");
    assert.ok(activity);
    const cell = [day.groups[0]?.id, day.blocks[at]?.id, activity.id].join("|");
    const days = [{ date: day.date, cells: [cell] }];
    camp.keep([rainRow(DRAFT, days)]);
    await finalize();
    assert.deepEqual(rainOf(camp, keptRun().finalSchedule ?? ""), days);
  });
});

describe("a final run", () => {
  beforeEach(async () => {
    await assign();
    await finalize();
  });

  it("stays as it was finalized, whatever is renamed", async () => {
    const before = await openRun();
    const download = await ask("ElectiveSeatsController.runDownload", {
      runId: RUN
    });
    await edit(() => ({ name: "Bows" }), "activities", "a1");
    // A time block is named by its times.
    await edit(() => ({ startTime: "10:05" }), "timeBlocks", "b2");
    const after = await openRun();
    assert.deepEqual(after.seats, before.seats);
    assert.deepEqual(after.times, before.times);
    assert.deepEqual(
      (
        (await ask("ElectiveSeatsController.runDownload", {
          runId: RUN
        })) as Row
      )["days"],
      (download as Row)["days"]
    );
  });

  it("starts a new version with a locked seat's linked choice, and choices as a person and the sheet left them", async () => {
    const [seat] = camp.kept("seats");
    const [chosen] = camp.kept("camperChoices");
    assert.ok(seat && chosen);
    const imported = chosen.choices.slice(0, 1);
    camp.keep([
      {
        kind: "seats",
        id: seat.id,
        row: { ...seat, locked: true, linkedChoice: "linked" }
      },
      {
        kind: "camperChoices",
        id: chosen.id,
        row: { ...chosen, manualChange: true, importedChoices: imported }
      }
    ]);
    const { id } = (await newVersion()).run;
    assert.deepEqual(
      camp
        .kept("seats")
        .filter(({ run }) => run === id)
        .map(({ camper, linkedChoice }) => [camper, linkedChoice]),
      [[seat.camper, "linked"]]
    );
    const copied = camp
      .kept("camperChoices")
      .find(({ run, camper }) => run === id && camper === chosen.camper);
    assert.deepEqual(
      { ...copied, id: "", run: "" },
      {
        ...chosen,
        manualChange: true,
        importedChoices: imported,
        id: "",
        run: ""
      }
    );
  });

  it("can be changed while the set's seats on another schedule of that week are worked on", async () => {
    const other = { ...keptRun(), id: "other", status: "Committed" as const };
    camp.keep([
      {
        kind: "electiveRuns",
        id: other.id,
        row: { ...other, schedule: "another-schedule" }
      }
    ]);
    assert.equal((await newVersion()).run["newVersionOf"], RUN);
  });

  it("keeps the version it is shown from", async () => {
    const versionId = keptRun().finalSchedule;
    await refuses(
      () =>
        ask("GeneratedScheduleController.deleteVersion", {
          scheduleId: DRAFT,
          versionId
        }),
      "This can't be deleted while something else still uses it. Change that first."
    );
  });

  it("starts a new version with its choices and its locked seats alone", async () => {
    const [locked] = (await openRun()).seats;
    assert.ok(locked);
    const row = camp.kept("seats").find(({ id }) => id === locked["id"]);
    camp.keep([
      { kind: "seats", id: row?.id ?? "", row: { ...row, locked: true } }
    ]);
    const old = await openRun();
    const copy = await newVersion();
    assert.notEqual(copy.run["id"], RUN);
    assert.deepEqual(
      [
        copy.run["status"],
        copy.run["newVersionOf"],
        copy.run["name"],
        copy.run["finalizedAt"],
        copy.revision,
        copy["assigned"]
      ],
      ["Committed", RUN, old.run["name"], null, 1, false]
    );
    assert.deepEqual(copy.campers, old.campers);
    assert.deepEqual(
      copy.seats.map(({ camperId, offeringId, locked, activityName }) => [
        camperId,
        offeringId,
        locked,
        activityName
      ]),
      [[locked["camperId"], locked["offeringId"], true, null]]
    );
    // The final one is as it was, and a second copy is refused.
    assert.deepEqual(await openRun(), old);
    await refuses(
      () => newVersion(),
      `"${keptRun().name}" is already being changed. Choose Draft in its menu.`
    );
    const id = String(copy.run["id"]);
    await refuses(
      () => newVersion(id),
      `"${keptRun().name}" isn't final, so there is nothing to change back. Reload the page.`
    );
    await assign(id);
    assert.equal((await finalize(id)).run["status"], "Final");
  });

  it("gives the downloads its groups' week, each thing once", async () => {
    const { view, weekName, days } = (await ask(
      "ElectiveSeatsController.runDownload",
      { runId: RUN }
    )) as {
      view: View;
      weekName: string;
      days: {
        day: string;
        blocks: Row[];
        bunks: { groupId: string; cells: (Row & { blocks: number })[] }[];
      }[];
    };
    assert.deepEqual(view, await openRun());
    const setup = await camp.setup(OPEN_SEASON);
    assert.equal(weekName, setup.weeks[0]?.name);
    const [built] = await camp.weeks();
    assert.ok(built);
    assert.deepEqual(
      days.map(({ day }) => day),
      built.days.map(({ date }) => date)
    );
    for (const [d, day] of built.days.entries()) {
      const its = days[d];
      assert.ok(its);
      assert.deepEqual(
        its.blocks,
        day.blocks.map(({ id, name, startTime }) => ({ id, name, startTime }))
      );
      for (const [g, row] of day.rows.entries()) {
        const cells: readonly { readonly blocks: number }[] =
          its.bunks[g]?.cells ?? [];
        const filled = row.split(",").filter((cell) => cell !== "").length;
        assert.equal(
          cells.reduce((sum, { blocks }) => sum + blocks, 0),
          filled
        );
        assert.equal(
          cells.length,
          row.split(",").filter((cell) => cell !== "" && cell !== "^").length
        );
      }
    }
    const electives = days.flatMap(({ day, bunks }) =>
      bunks.flatMap(({ cells }) =>
        cells
          .filter(({ thisSet }) => thisSet)
          .map(({ blockId, name, kind }) => [day, blockId, name, kind])
      )
    );
    assert.ok(electives.length > 0);
    assert.deepEqual(
      [...new Set(electives.map((one) => one.join(" ")))],
      [`${WEDNESDAY} b2 Chugim E`]
    );
  });

  it("downloads another set's time as that set's, not as where these seats go", async () => {
    const version = camp
      .kept("schedules")
      .find(({ id }) => id === keptRun().finalSchedule);
    assert.ok(version);
    const [monday, ...others] = version.days;
    assert.ok(monday);
    const sports = {
      ...monday.items[0],
      kind: "E",
      id: "sports",
      name: "Sports"
    };
    const items = [...monday.items, sports] as typeof monday.items;
    const [first = "", ...rows] = monday.rows;
    const cells = [String(items.length), ...first.split(",").slice(1)];
    if (cells[1] === "^") {
      cells[1] = "";
    }
    const days = [
      { ...monday, items, rows: [cells.join(","), ...rows] },
      ...others
    ];
    camp.keep([
      { kind: "schedules", id: version.id, row: { ...version, days } }
    ]);
    const { days: made } = (await ask("ElectiveSeatsController.runDownload", {
      runId: RUN
    })) as { days: { bunks: { cells: Row[] }[] }[] };
    const [cell] = made[0]?.bunks[0]?.cells ?? [];
    assert.deepEqual([cell?.["name"], cell?.["thisSet"]], ["Sports", false]);
  });

  it("alone can be downloaded", async () => {
    const copy = await newVersion();
    await assert.rejects(
      ask("ElectiveSeatsController.runDownload", { runId: copy.run["id"] }),
      says("Downloads come once seats are final. Finalize first.")
    );
  });
});

const publish = async (): Promise<Row> => {
  const seen = (await ask("GeneratedScheduleController.previewPublish", {
    scheduleId: DRAFT
  })) as { revisions: string; published: { id: string } | null };
  return (await ask("GeneratedScheduleController.publish", {
    scheduleId: DRAFT,
    seenRevisions: seen.revisions,
    seenPublishedId: seen.published?.id ?? null
  })) as Row;
};
const unpublish = async (): Promise<Row> =>
  (await ask("GeneratedScheduleController.unpublish", {
    scheduleId: DRAFT,
    seenPublishedId: published()
  })) as Row;
const published = (): string => {
  const found = camp
    .kept("schedules")
    .find(({ status }) => status === "Published");
  assert.ok(found);
  return found.id;
};
/** The draft changed, so that it can be published again: one cell more is Open. */
const changeTheWeek = async (): Promise<void> => {
  const week = await hereIn(camp).opened("p2", "w2");
  const days = week.schedule.days.map((day) => ({
    date: day.date,
    items: day.items,
    rows: day.rows.map((row, g) => {
      const cells = row.split(",");
      const at = cells.findIndex(
        (cell, b) =>
          g === 0 &&
          day.items[Number(cell) - 1]?.kind === "A" &&
          (day.locks[g] ?? "").split(",")[b] !== "1" &&
          cells[b + 1] !== "^"
      );
      return at === -1
        ? row
        : cells.map((cell, b) => (b === at ? "" : cell)).join(",");
    })
  }));
  const saved = await camp.records.save({
    ...generated(week, 1),
    season: SEASON,
    days
  });
  assert.ok("answer" in saved, JSON.stringify(saved));
};

describe("a week's seats and its published schedule", () => {
  it("stay when another program's schedule of the week is published", async () => {
    await publish();
    const was = published();
    const found = camp.kept("schedules").find(({ id }) => id === was);
    assert.ok(found);
    setRun({ schedule: was });
    // The same published week, for a program that isn't this one's.
    camp.keep([
      {
        kind: "schedules",
        id: "teens-published",
        row: { ...found, id: "teens-published", program: "teens" }
      },
      {
        kind: "electiveRuns",
        id: "teens-run",
        row: { ...keptRun(), id: "teens-run", schedule: "teens-published" }
      }
    ]);
    await changeTheWeek();
    await publish();
    assert.equal(keptRun("teens-run").schedule, "teens-published");
    assert.notEqual(keptRun().schedule, was);
  });

  it("stay on the draft when it is first published, and a published run goes back to it", async () => {
    await publish();
    assert.equal(keptRun().schedule, DRAFT);
    const was = published();
    setRun({ schedule: was, name: "Chugim · Week 1 · Manual Build" });
    const { revision } = keptRun();
    const done = await unpublish();
    assert.equal(done["seatsLeft"], null);
    // Published from Generated Schedule, so no word of the name was its own.
    assert.deepEqual(
      [keptRun().schedule, keptRun().revision, keptRun().name],
      [DRAFT, revision + 1, "Chugim · Week 1 · Manual Build"]
    );
  });

  it("go along when it is published again", async () => {
    await publish();
    const was = published();
    setRun({ schedule: was });
    const { revision } = keptRun();
    await changeTheWeek();
    await publish();
    assert.notEqual(published(), was);
    assert.deepEqual(
      [keptRun().schedule, keptRun().revision],
      [published(), revision + 1]
    );
    assert.equal((await openRun()).campers.length, 37);
  });

  it("stay where they are, and Unpublish says so, when the draft has its own", async () => {
    await publish();
    const was = published();
    camp.keep([
      {
        kind: "electiveRuns",
        id: "second",
        row: { ...keptRun(), id: "second", schedule: was }
      }
    ]);
    const done = await unpublish();
    assert.equal(
      done["seatsLeft"],
      "Published seats for Chugim come back when you publish again."
    );
    assert.deepEqual(
      [keptRun("second").schedule, keptRun("second").revision],
      [was, keptRun().revision]
    );
    // And the next Publish takes them along.
    await publish();
    assert.equal(keptRun("second").schedule, published());
    assert.equal(keptRun().schedule, DRAFT);
  });

  it("take the newest of each set, one being worked on and a final one each", async () => {
    await publish();
    const first = published();
    const run = keptRun();
    const more = (id: string, schedule: string, status: string) => ({
      kind: "electiveRuns" as const,
      id,
      row: { ...run, id, schedule, status }
    });
    await changeTheWeek();
    await publish();
    const second = published();
    camp.keep([
      more("old", first, "Committed"),
      more("new", second, "Committed"),
      more("old-final", first, "Final")
    ]);
    await changeTheWeek();
    await publish();
    assert.equal(keptRun("old").schedule, first);
    assert.equal(keptRun("new").schedule, published());
    assert.equal(keptRun("old-final").schedule, published());
  });
});

describe("Roots' elective seats", () => {
  it("are a final run's as it was finalized, whatever became of the schedule", async () => {
    await assign();
    await finalize();
    const counted = async (): Promise<Row[]> => {
      const table = await rootsSeats(hereIn(camp), await camp.setup(SEASON));
      return table["seats"] as Row[];
    };
    const before = await counted();
    assert.ok(before.some(({ taken }) => Number(taken) > 0));
    // The same schedule, no longer with the set in it.
    const { finalSchedule } = keptRun();
    const version = camp
      .kept("schedules")
      .find(({ id }) => id === finalSchedule);
    assert.ok(version);
    const days = version.days.map((day) => ({
      ...day,
      rows: day.rows.map(() => day.blocks.map(() => "").join(","))
    }));
    const row = { ...version, id: "emptied", days };
    camp.keep([{ kind: "schedules", id: row.id, row }]);
    setRun({ schedule: row.id });
    assert.equal((await openRun())["scheduleChanged"], true);
    assert.deepEqual(await counted(), before);
  });
});

describe("Clear at season end", () => {
  interface Picture extends Row {
    readonly stamp: string;
    readonly weeks: readonly Row[];
  }
  const picture = (): Promise<Picture> =>
    ask("ElectiveSeatsController.clearPicture", {
      seasonId: SEASON
    }) as Promise<Picture>;
  const clear = async (more: object = {}): Promise<Row> =>
    ask("ElectiveSeatsController.clearElectives", {
      request: JSON.stringify({
        seasonId: SEASON,
        weekId: null,
        stamp: (await picture()).stamp,
        ...more
      })
    }) as Promise<Row>;

  it("draws the season, and what stays", async () => {
    const drawn = await picture();
    const made = camp
      .kept("camperChoices")
      .flatMap(({ choices }) => choices.filter(({ a }) => a !== null)).length;
    assert.deepEqual(
      [drawn["seasonName"], drawn["campers"], drawn["sets"], drawn["save"]],
      [CAMP.season.name, 37, ["Chugim"], null]
    );
    assert.deepEqual(drawn["offerings"], [
      "Archery",
      "Drama",
      "Nature Walk",
      "Ropes Course"
    ]);
    const [week] = drawn.weeks;
    assert.ok(week);
    assert.deepEqual(
      [week["campers"], week["campersOnlyHere"], week["choices"]],
      [37, 37, made]
    );
    assert.deepEqual(
      [week["runs"], week["finals"], week["seats"], week["working"]],
      [1, 0, 0, [keptRun().name]]
    );
    await assign();
    await finalize();
    const [later] = (await picture()).weeks;
    assert.deepEqual(
      [later?.["finals"], later?.["seats"], later?.["lastFinalized"]],
      [1, 35, keptRun().finalizedAt]
    );
    assert.deepEqual(later?.["working"], []);
  });

  it("is refused while seats are worked on, or once anything changed", async () => {
    await refuses(
      () => clear(),
      `"${keptRun().name}" is still being worked on. Finalize first, then clear.`
    );
    const { stamp } = await picture();
    await assign();
    await finalize();
    await refuses(
      () => clear({ stamp }),
      "Something changed since this was drawn. Look again, then clear."
    );
    await refuses(() => clear({ seasonId: null }), "Nothing to clear.");
    await camp.archive(SEASON, true);
    const before = everything();
    await assert.rejects(clear());
    assert.equal(everything(), before);
  });

  it("removes the runs, choices, seats and campers for good, and then the set can go", async () => {
    await assign();
    await finalize();
    const kept = camp.kept("schedules").length;
    const { runs, campers, picture: after } = await clear();
    assert.deepEqual([runs, campers], [1, 37]);
    assert.deepEqual(
      [
        (after as Picture)["campers"],
        (after as Picture).weeks[0]?.["runs"],
        (after as Picture)["sets"]
      ],
      [0, 0, ["Chugim"]]
    );
    open();
    await camp.weeks();
    for (const kind of [
      "electiveRuns",
      "camperChoices",
      "seats",
      "campers"
    ] as const) {
      assert.deepEqual(camp.kept(kind), [], kind);
    }
    assert.equal(camp.kept("schedules").length, kept);
    await refuses(() => clear(), "Nothing to clear.");
    await ask("SeasonSetupController.deleteRecord", { recordId: SET });
    assert.deepEqual((await camp.setup(OPEN_SEASON)).electiveSets, []);
  });

  it("goes ahead only while the season has the campers it was drawn with", async () => {
    await assign();
    await finalize();
    const { stamp } = await picture();
    const [someone] = camp.kept("campers");
    assert.ok(someone);
    camp.keep([{ kind: "campers", id: "new", row: { ...someone, id: "new" } }]);
    await refuses(
      () => clear({ stamp }),
      "Something changed since this was drawn. Look again, then clear."
    );
  });

  describe("with choices waiting for a week to be built", () => {
    /** Two more campers chose for a schedule of `week` there is none of yet; one of them for the built one too. */
    const waitingIn = async (week: string): Promise<void> => {
      await assign();
      await finalize();
      const run = { ...keptRun(), id: "waiting", name: "Waiting", week };
      const [chosen] = camp.kept("camperChoices");
      const [someone] = camp.kept("campers");
      assert.ok(chosen && someone);
      const [one] = chosen.choices;
      assert.ok(one);
      const choices = [
        { ...one, a: "a1" },
        { ...one, a: "a2" }
      ];
      const chose = (camper: string) => ({
        kind: "camperChoices" as const,
        id: `waiting ${camper}`,
        row: {
          ...chosen,
          id: `waiting ${camper}`,
          run: run.id,
          camper,
          choices
        }
      });
      camp.keep([
        {
          kind: "electiveRuns",
          id: run.id,
          row: {
            ...run,
            schedule: "not-built",
            status: "Committed",
            finalSchedule: null
          }
        },
        { kind: "campers", id: "new", row: { ...someone, id: "new" } },
        chose("new"),
        chose(someone.id)
      ]);
    };
    const weekNow = async (id: string): Promise<Row | undefined> =>
      (await picture()).weeks.find(({ weekId }) => weekId === id);

    it("counts them in the week they are for, and clears what it counted", async () => {
      await addWeek();
      await waitingIn("w3");
      const week = await weekNow("w3");
      assert.deepEqual(
        ["campers", "campersOnlyHere", "choices", "runs", "working"].map(
          (count) => week?.[count]
        ),
        [2, 1, 4, 0, []]
      );
      const { campers } = await clear({ weekId: "w3" });
      assert.equal(campers, 1);
      assert.equal(camp.kept("campers").length, 37);
      assert.ok(!camp.kept("electiveRuns").some(({ id }) => id === "waiting"));
      assert.ok(
        !camp.kept("camperChoices").some(({ run }) => run === "waiting")
      );
      assert.equal(keptRun().status, "Final");
      await refuses(() => clear({ weekId: "w3" }), "Nothing to clear.");
    });

    it("counts them beside the seats of a schedule that is built", async () => {
      const before = (await weekNow("w2")) ?? {};
      await waitingIn("w2");
      const week = await weekNow("w2");
      assert.equal(week?.["campers"], 38);
      assert.equal(week["runs"], 1);
      // The same set's, so the camper in both counts once, as in Salesforce.
      const [someone] = camp.kept("campers");
      const own = camp
        .kept("camperChoices")
        .find(
          ({ id, camper }) =>
            camper === someone?.id && !id.startsWith("waiting")
        );
      assert.equal(
        week["choices"],
        Number(before["choices"]) +
          2 +
          Math.max(0, 2 - (own?.choices.length ?? 0))
      );
      await clear({ weekId: "w2" });
      for (const kind of [
        "electiveRuns",
        "camperChoices",
        "campers"
      ] as const) {
        assert.deepEqual(camp.kept(kind), [], kind);
      }
    });

    it("has them all go with the season, and refuses once one of them changed", async () => {
      await addWeek();
      await waitingIn("w3");
      const { stamp } = await picture();
      setRun({ revision: 7 }, "waiting");
      await refuses(
        () => clear({ stamp }),
        "Something changed since this was drawn. Look again, then clear."
      );
      await clear();
      assert.deepEqual(camp.kept("electiveRuns"), []);
      assert.deepEqual(camp.kept("camperChoices"), []);
    });
  });

  it("says how to reach seats left on an earlier published schedule", async () => {
    await publish();
    const was = published();
    camp.keep([
      {
        kind: "electiveRuns",
        id: "second",
        row: { ...keptRun(), id: "second", name: "Left", schedule: was }
      }
    ]);
    await unpublish();
    await assign();
    await finalize();
    const [week] = (await picture()).weeks;
    const why =
      '"Left" is still being worked on, on an earlier published schedule. Publish Week 1, then finalize, then clear.';
    assert.deepEqual(
      [
        week?.["working"],
        week?.["workingEarlier"],
        week?.["workingEarlierWhy"]
      ],
      [[], ["Left"], [why]]
    );
    await refuses(() => clear(), why);
    await publish();
    assert.equal(keptRun("second").schedule, published());
  });
});

it("a move by hand stays locked into the new version", async () => {
  await assign();
  const { campers, seats } = await openRun();
  const left = campers.find(
    ({ id }) => !seats.some(({ camperId }) => camperId === id)
  );
  assert.ok(left);
  await edit(() => ({ seats: null }), "offerings", "of3");
  await change({ camperId: left["id"], offeringId: "of3" });
  await finalize();
  const copy = await newVersion();
  assert.deepEqual(
    copy.seats.map(({ camperId, byHand }) => [camperId, byHand]),
    [[left["id"], true]]
  );
});
