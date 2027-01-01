/**
 * Elective seats and linked choices on the app's page (app/door/electives.ts), asked as today's screens
 * ask. What is expected is what the Apex tests expect: ElectiveSeatsTest, LinkedChoicesTest and
 * ElectivesInUse's, over the medium made-up camp, whose campers and choices are already there.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { LIST_KINDS, RowChange } from "../../screens/records/setup.ts";
import { campWithTimes, type Camp } from "../app/camps.ts";
import type { CampInTab } from "../app/door/shared/camp.ts";
import {
  ask,
  fileOf,
  hereIn,
  OPEN_SEASON,
  tab,
  withElectivesOpen,
  written,
  refusedWith,
  openCamp
} from "./app-doors.ts";
import { generated, replyTo } from "./engine.ts";

const CAMP = withElectivesOpen(campWithTimes("medium"));
const SEASON = CAMP.season.id;
const SET = "a0K5g00000Chug1";
const RUN = `run-${SET}`;
const DRAFT = "generated-p2-w2";
const WEDNESDAY = "2026-07-08";
const ARCHERY = "of1";
/** Every group in it on Wednesday at Period 3: Geckos are away, and Jays come for the afternoon. */
const LOWER = ["g00", "g01", "g02", "g03"];
const MIDDLE = ["g04", "g05", "g07"];
const UPPER = ["g08", "g10"];

let camp: CampInTab;
let storage: Storage;
const open = (
  askCore?: (request: string) => Promise<string>,
  file: Camp = CAMP
): void => {
  camp = openCamp(fileOf(file), storage, askCore);
};
beforeEach(() => {
  storage = tab();
  open();
});

type Row = Readonly<Record<string, unknown>>;
const build = async (): Promise<void> => {
  const week = await hereIn(camp).opened("p2", "w2");
  const saved = await camp.records.save({
    ...generated(week, 1),
    season: SEASON
  });
  assert.ok("answer" in saved);
};
const runs = async (): Promise<Row[]> =>
  (
    (await ask("ElectiveSeatsController.seatsSetup", {
      seasonId: SEASON
    })) as { runs: Row[] }
  ).runs;
interface View extends Row {
  readonly run: Row;
  readonly times: readonly Row[];
  readonly offerings: readonly Row[];
  readonly linkedChoices: readonly Row[];
  readonly groups: readonly Row[];
  readonly campers: readonly (Row & { readonly choices: string })[];
  readonly seats: readonly Row[];
}
const openRun = (runId: string = RUN): Promise<View> =>
  ask("ElectiveSeatsController.openRun", { runId }) as Promise<View>;
const places = (electiveSetId: string = SET): Promise<unknown> =>
  ask("LinkedChoicesController.linkedChoicePlaces", { electiveSetId });
const save = (edit: object | string | null): Promise<string> =>
  ask("LinkedChoicesController.saveLinkedChoice", {
    edit: typeof edit === "string" ? edit : JSON.stringify(edit)
  }) as Promise<string>;
const period = (weekday: string, blockId: string): object => ({
  weekday,
  blockId
});
const WEDNESDAY_3 = period("Wednesday", "b2");
/** Archery's, for every division, at the one time the set sits. */
const made = (more: object = {}): Promise<string> =>
  save({
    offeringId: ARCHERY,
    name: "Archery All Week",
    periodsOn: [WEDNESDAY_3],
    ...more
  });
const linked = () => camp.kept("linkedChoices");
const one = () => {
  const [first, ...more] = linked();
  assert.ok(first && more.length === 0);
  return first;
};
const preview = async (recordId: string): Promise<Row> =>
  (await ask("SeasonSetupController.deletePreview", { recordId })) as Row;
const remove = (recordId: string): Promise<unknown> =>
  ask("SeasonSetupController.deleteRecord", { recordId });
/** Refused in these words, and nothing kept. */
const refused = async (
  asked: () => Promise<unknown>,
  sentence: string
): Promise<void> => {
  const before = camp.saves();
  await assert.rejects(asked(), refusedWith(sentence));
  assert.equal(camp.saves(), before);
};
const setUp = async (
  ...rows: readonly {
    readonly do: "add" | "change" | "delete";
    readonly kind: (typeof LIST_KINDS)[number];
    readonly row?: object;
    readonly id?: string;
  }[]
): Promise<void> => {
  await camp.changeSetup(() => ({ rows: rows as readonly RowChange[] }), {
    of: OPEN_SEASON
  });
};
const keepRow = (
  kind: "campers" | "electiveRuns" | "seats" | "camperChoices",
  row: Readonly<Record<string, unknown>> & { readonly id: string }
): void => {
  camp.keep([{ kind, id: row.id, row }]);
};
const seat = (more: object = {}) => ({
  id: "seat1",
  run: RUN,
  camper: "camper01",
  group: "g00",
  date: WEDNESDAY,
  timeBlock: "b2",
  offering: "of3",
  linkedChoice: null,
  locked: false,
  byHand: false,
  activityName: null,
  locationName: null,
  groupName: null,
  ...more
});
const firstOf = <T>(rows: readonly T[]): T => {
  const [first] = rows;
  assert.ok(first);
  return first;
};

describe("the seats screen", () => {
  it("has no run until the week is built, then the one its campers chose in", async () => {
    assert.deepEqual(await runs(), []);
    await assert.rejects(
      openRun(),
      refusedWith("These seats are no longer there. Reload the page.")
    );
    await build();
    const [run, ...more] = await runs();
    assert.equal(more.length, 0);
    assert.deepEqual(run, {
      id: RUN,
      name: "Chugim · Week 1",
      setId: SET,
      weekId: "w2",
      scheduleId: DRAFT,
      status: "Committed",
      createdAt: run?.["createdAt"],
      finalizedAt: null,
      finalizedBy: null,
      newVersionOf: null
    });
    // There after a reload, and gone from a season that isn't its own.
    open();
    assert.equal((await runs()).length, 1);
  });

  it("opens with its times, offerings, groups, campers and choices", async () => {
    await build();
    const view = await openRun();
    assert.deepEqual(
      [view["setName"], view["revision"], view["assigned"]],
      ["Chugim", 1, false]
    );
    assert.deepEqual(
      [view["scheduleChanged"], view["dropped"], view["save"]],
      [false, [], null]
    );
    assert.deepEqual(
      view.times.map(({ day, blockId, blockName, divisionId, groupIds }) => [
        day,
        blockId,
        blockName,
        divisionId,
        groupIds
      ]),
      [
        [WEDNESDAY, "b2", "Period 3", "div1", LOWER],
        [WEDNESDAY, "b2", "Period 3", "div2", MIDDLE],
        [WEDNESDAY, "b2", "Period 3", "div3", UPPER]
      ]
    );
    // Who can do it, and Drama not yet confirmed.
    assert.deepEqual(
      view.times.map(({ offeringIds }) => offeringIds),
      [["of3"], ["of1", "of3"], ["of1", "of3", "of4"]]
    );
    assert.deepEqual(
      view.offerings.map(({ id, name, seats, noLimit, proposed }) => [
        id,
        name,
        seats,
        noLimit,
        proposed
      ]),
      [
        ["of1", "Archery", 12, false, false],
        ["of2", "Drama", null, true, true],
        ["of3", "Nature Walk", 10, false, false],
        ["of4", "Ropes Course", 6, false, false]
      ]
    );
    assert.deepEqual(view.groups[0], {
      id: "g00",
      name: "Acorns",
      divisionId: "div1",
      divisionName: "Lower Camp"
    });
    assert.equal(view.groups.length, CAMP.groups.length);
    assert.equal(view.campers.length, 37);
    assert.deepEqual(view.campers[0], {
      id: "camper01",
      name: "Pickle Moonbeam",
      camperNumber: "101",
      comment: null,
      groupId: "g00",
      // As Apex writes them: a blank isn't there.
      choices: '[{"n":"Nature Walk","a":"a8","r":1,"k":"ranked"}]'
    });
    assert.equal(
      view.campers.find(({ id }) => id === "camper18")?.choices,
      "[]"
    );
    assert.deepEqual(view.seats, []);
  });

  it("leaves out a camper taken out, says a group in no division so, and shows each seat", async () => {
    await build();
    const camper = firstOf(camp.kept("campers"));
    keepRow("campers", { ...camper, withdrawn: true });
    const geckos = CAMP.groups.find(({ id }) => id === "g06");
    await setUp(
      {
        do: "add",
        kind: "divisions",
        row: {
          id: "holder",
          program: "p2",
          name: "Geckos",
          noDivision: true,
          sortOrder: null
        }
      },
      {
        do: "change",
        kind: "groups",
        row: { ...geckos, division: "holder" }
      }
    );
    keepRow("seats", seat({ id: "s2", camper: "camper03", locked: true }));
    keepRow("seats", seat({ id: "s1", camper: "camper02" }));
    const view = await openRun();
    assert.equal(view.campers.length, 36);
    assert.ok(view.campers.every(({ id }) => id !== camper.id));
    assert.deepEqual(
      view.groups
        .filter(({ divisionName }) => divisionName === null)
        .map(({ id }) => id),
      ["g06"]
    );
    assert.deepEqual(
      view.seats.map(({ id }) => id),
      ["s1", "s2"]
    );
    assert.deepEqual(view.seats[1], {
      id: "s2",
      camperId: "camper03",
      day: WEDNESDAY,
      blockId: "b2",
      offeringId: "of3",
      linkedChoiceId: null,
      locked: true,
      byHand: false,
      activityName: null,
      locationName: null,
      groupName: null
    });
  });

  it("says the schedule changed since seats were assigned, by where the set sits alone", async () => {
    await build();
    const run = firstOf(camp.kept("electiveRuns"));
    keepRow("electiveRuns", { ...run, timesFingerprint: "another" });
    const changed = await openRun();
    assert.deepEqual(
      [changed["assigned"], changed["scheduleChanged"]],
      [true, true]
    );
    // SHA-256 of "day|block|division|group" for every cell, sorted, a line each, as Apex makes it.
    const cells = [
      ...LOWER.map((group) => `div1|${group}`),
      ...MIDDLE.map((group) => `div2|${group}`),
      ...UPPER.map((group) => `div3|${group}`)
    ].map((cell) => `${WEDNESDAY}|b2|${cell}`);
    const hash = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(cells.join("\n"))
    );
    keepRow("electiveRuns", {
      ...run,
      timesFingerprint: Buffer.from(hash).toString("hex")
    });
    assert.equal((await openRun())["scheduleChanged"], false);
  });

  it("shows a final run at the times it was finalized with", async () => {
    await build();
    const week = await hereIn(camp).ofSchedule(DRAFT);
    const { days } = week.schedule;
    camp.keep([
      {
        kind: "schedules",
        id: "final",
        row: {
          id: "final",
          program: "p2",
          week: "w2",
          status: "Version",
          origin: "Generated",
          name: "Finalized",
          revision: 1,
          option: 1,
          notes: null,
          // The set only for the first group that day.
          days: days.map((day) =>
            day.date === WEDNESDAY
              ? {
                  ...day,
                  rows: day.rows.map((row, g) =>
                    g === 0
                      ? row
                      : row
                          .split(",")
                          .map((cell, b) => (b === 2 ? "" : cell))
                          .join(",")
                  )
                }
              : day
          )
        }
      }
    ]);
    const run = firstOf(camp.kept("electiveRuns"));
    const finalized = { ...run, status: "Final", finalSchedule: "final" };
    keepRow("electiveRuns", finalized);
    assert.deepEqual(
      (await openRun()).times.map(({ groupIds }) => groupIds),
      [["g00"]]
    );
    // Not final any more, it is where the schedule has it.
    keepRow("electiveRuns", { ...finalized, status: "Committed" });
    assert.equal((await openRun()).times.length, 3);
  });
});

// ELECT-5.17: what says Clear has something to remove when no run is on screen.
describe("whether a season still has campers", () => {
  const hasCampers = async (): Promise<unknown> =>
    (
      (await ask("ElectiveSeatsController.seatsSetup", {
        seasonId: SEASON
      })) as Row
    )["hasCampers"];
  const camper = (id: string, season: string): void => {
    keepRow("campers", {
      id,
      season,
      name: "Synthetic Camper",
      camperNumber: null,
      comment: null,
      withdrawn: false
    });
  };

  // The same camp with no campers of its own, so only those kept here count.
  beforeEach(() => {
    storage = tab();
    open(undefined, { ...CAMP, campers: [] });
  });

  it("says yes for campers with no run", async () => {
    camper("camper01", SEASON);
    assert.deepEqual(await runs(), []);
    assert.equal(await hasCampers(), true);
  });

  it("says no for none, though another season has some", async () => {
    camper("camper02", "another-season");
    assert.equal(await hasCampers(), false);
  });
});

describe("where a set sits in the week", () => {
  it("is every weekday and time block of the season's schedules, but not of saved versions", async () => {
    // Nothing is built yet.
    assert.deepEqual(await places(), { cells: [], complete: true });
    await build();
    const wednesday = {
      weekday: "Wednesday",
      blockId: "b2",
      divisionIds: ["div1", "div2", "div3"]
    };
    assert.deepEqual(await places(), { cells: [wednesday], complete: true });
    const { days } = (await hereIn(camp).ofSchedule(DRAFT)).schedule;
    const manual = (status: string, id: string, date: string) => ({
      id,
      program: "p2",
      week: "w2",
      status,
      origin: "Manual",
      name: id,
      revision: 1,
      option: null,
      notes: null,
      days: days.map((day) =>
        day.date === date
          ? {
              ...day,
              items: [{ kind: "E", id: SET, name: "Chugim" }],
              // In the first group's first two time blocks, the second carrying on.
              rows: day.rows.map((_row, g) => (g === 0 ? "1,^,,,," : ",,,,,"))
            }
          : { ...day, items: [], rows: day.rows.map(() => ",,,,,") }
      )
    });
    for (const row of [
      manual("Version", "kept", "2026-07-06"),
      manual("Draft", "by-hand", "2026-07-09")
    ]) {
      camp.keep([{ kind: "schedules", id: row.id, row }]);
    }
    assert.deepEqual(await places(), {
      cells: [
        { weekday: "Thursday", blockId: "b0", divisionIds: ["div1"] },
        { weekday: "Thursday", blockId: "b1", divisionIds: ["div1"] },
        wednesday
      ],
      complete: true
    });
    // A set that isn't there sits nowhere.
    assert.deepEqual(await places("another"), { cells: [], complete: true });
  });
});

describe("a linked choice", () => {
  beforeEach(build);

  it("is made by its first period, then changed gesture by gesture", async () => {
    const id = await made({ name: "  Archery All Week " });
    assert.deepEqual(one(), {
      id,
      name: "Archery All Week",
      electiveSet: SET,
      offering: ARCHERY,
      appliesTo: "All",
      sortOrder: 1,
      divisions: [],
      periods: [{ weekday: "Wednesday", timeBlock: "b2" }]
    });
    assert.equal(await save({ id, name: "Bows", seenName: one().name }), id);
    await save({ id, appliesTo: "OnlyThese", seenAppliesTo: "All" });
    // Ticked twice is the same as once.
    await save({ id, divisionsOn: ["div2", "div3", "div2"] });
    await save({ id, divisionsOn: ["div3"], periodsOn: [WEDNESDAY_3] });
    const { name, appliesTo, divisions, periods } = one();
    assert.deepEqual(
      [name, appliesTo, divisions, periods.length],
      ["Bows", "OnlyThese", ["div2", "div3"], 1]
    );
    await save({ id, divisionsOff: ["div2"], periodsOff: [WEDNESDAY_3] });
    assert.deepEqual([one().divisions, one().periods], [["div3"], []]);
    // After a reload too, and on the Electives list and the seats screen alike.
    open();
    const { electives } = (await ask(
      "SeasonSetupController.getSeasonSetupInCamp",
      { campId: "camp", seasonId: SEASON }
    )) as { electives: { linkedChoices: Row[] } };
    assert.deepEqual(electives.linkedChoices, [
      {
        Id: id,
        Name: "Bows",
        ElectiveSet__c: SET,
        Offering__c: ARCHERY,
        AppliesTo__c: "OnlyThese",
        SortOrder__c: 1,
        Coverages__r: [{ Id: `${id}-div3`, Division__c: "div3" }]
      }
    ]);
    assert.deepEqual((await openRun()).linkedChoices, [
      {
        id,
        name: "Bows",
        offeringId: ARCHERY,
        appliesTo: "OnlyThese",
        divisionIds: ["div3"],
        periods: []
      }
    ]);
  });

  it("goes after the set's others", async () => {
    await made();
    await made({ name: "Another" });
    keepLinked({ sortOrder: 7 });
    await made({ name: "A Third" });
    assert.deepEqual(
      (await openRun()).linkedChoices.map(({ name }) => name),
      ["Another", "Archery All Week", "A Third"]
    );
    assert.deepEqual(
      linked().map(({ sortOrder }) => sortOrder),
      [7, 2, 8]
    );
  });

  const keepLinked = (more: object): void => {
    const row = { ...firstOf(linked()), ...more };
    camp.keep([{ kind: "linkedChoices", id: row.id, row }]);
  };

  it("that can't be sent is refused, saying which part", async () => {
    const CHANGE = "That change could not be sent. Try again.";
    const TIME = "That time could not be sent. Try again.";
    for (const [edit, sentence] of [
      ["{not json", CHANGE],
      ["null", CHANGE],
      ["7", CHANGE],
      [{ name: "Drama" }, CHANGE],
      [{ offeringId: ARCHERY, name: "Drama", appliesTo: "Sometimes" }, CHANGE],
      [
        {
          offeringId: ARCHERY,
          name: "Drama",
          periodsOn: [period("Funday", "b2")]
        },
        TIME
      ],
      [
        {
          offeringId: ARCHERY,
          name: "Drama",
          periodsOn: [{ weekday: "Monday" }]
        },
        TIME
      ]
    ] as const) {
      await refused(() => save(edit), sentence);
    }
    assert.deepEqual(linked(), []);
  });

  it("that the editor wouldn't offer is refused, in today's words", async () => {
    await setUp({
      do: "add",
      kind: "divisions",
      row: {
        id: "seniors",
        program: "p2",
        name: "Seniors",
        noDivision: false,
        sortOrder: 9
      }
    });
    const nothing = "Nothing was changed.";
    const NAME =
      "Give the linked choice a name: it is what a sheet says to choose it.";
    for (const [more, sentence] of [
      [{ name: "  " }, NAME],
      [{ name: null }, NAME],
      [
        { name: "x".repeat(81) },
        `"${"x".repeat(80)}…" is longer than 80 characters. ${nothing}`
      ],
      [
        { periodsOn: [WEDNESDAY_3, period("Friday", "b0")] },
        `Chugim isn't at Day 5 Period 1 on any schedule. ${nothing}`
      ],
      [
        { periodsOn: [period("Wednesday", "gone")] },
        `Chugim isn't at Day 3 on any schedule. ${nothing}`
      ],
      [
        { divisionsOn: ["div1"] },
        `It applies to All, so it names no divisions. ${nothing}`
      ],
      [
        { appliesTo: "OnlyThese", divisionsOn: ["div1", "seniors"] },
        `Chugim has no division "Seniors" to choose here. ${nothing}`
      ],
      [
        { appliesTo: "OnlyThese", divisionsOn: ["gone"] },
        `Chugim has no division to choose here. ${nothing}`
      ],
      [
        { offeringId: "gone" },
        "That offering is no longer there. Reload the page."
      ]
    ] as const) {
      await refused(() => made(more), sentence);
    }
    assert.deepEqual(linked(), []);
    // 80 is not too long.
    const id = await made({ name: "x".repeat(80) });
    await refused(
      () => save({ id, divisionsOn: ["div1"] }),
      `"${"x".repeat(80)}" applies to All, so it names no divisions. ${nothing}`
    );
    await refused(() => save({ id, name: " ", seenName: one().name }), NAME);
  });

  it("changed by someone else since is refused, saying what it is now", async () => {
    const id = await made();
    await save({ id, name: "Bows", seenName: "Archery All Week" });
    await save({ id, appliesTo: "AllExcept", seenAppliesTo: "All" });
    await refused(
      () => save({ id, name: "Arrows", seenName: "Archery All Week" }),
      'Changed by someone else since you opened it: it is now called "Bows".'
    );
    await refused(
      () =>
        save({
          id,
          name: "Arrows",
          seenName: "bows",
          appliesTo: "OnlyThese",
          seenAppliesTo: "All"
        }),
      'Changed by someone else since you opened it: it is now called "Bows"; "Bows" now applies to All except.'
    );
    await refused(
      () => save({ id, name: "Arrows" }),
      "These screens can't save that."
    );
    // Someone else having made the same change is no refusal.
    await save({ id, name: "Bows", seenName: "Archery All Week" });
    assert.equal(one().name, "Bows");
  });

  it("deleted since is refused in the camp's word for one", async () => {
    open(undefined, {
      ...CAMP,
      campWords: [
        ...CAMP.campWords,
        { term: "LinkedChoice", singular: "Double", plural: "Doubles" }
      ]
    });
    await build();
    const id = await made();
    await remove(id);
    await refused(
      () => save({ id, name: "Bows", seenName: "Archery All Week" }),
      "That Double is no longer there. Reload the page."
    );
  });

  it("keeps a period the set has left, which comes back only as it was seen", async () => {
    const id = await made();
    const row = { ...one(), periods: [{ weekday: "Friday", timeBlock: "b0" }] };
    camp.keep([{ kind: "linkedChoices", id, row }]);
    const friday = period("Friday", "b0");
    // Held already, it may be ticked again with another.
    await save({ id, periodsOn: [friday, WEDNESDAY_3] });
    await save({ id, periodsOff: [friday, period("Monday", "b0")] });
    await refused(
      () => save({ id, periodsOn: [friday] }),
      "Chugim isn't at Day 5 Period 1 on any schedule. Nothing was changed."
    );
    await save({ id, periodsOn: [friday], seenPeriods: [friday] });
    assert.equal(one().periods.length, 2);
  });

  it("isn't changed in an archived season", async () => {
    const id = await made();
    await ask("SeasonArchive.archive", { seasonId: SEASON });
    const why = String((await preview(id))["refusal"]);
    assert.match(why, /archived/);
    await refused(() => made({ name: "More" }), why);
    await refused(() => save({ id, periodsOff: [WEDNESDAY_3] }), why);
  });

  it("is saved over what was kept while the core was asked, both staying", async () => {
    const id = await made();
    let meanwhile: (() => void) | null = () => {
      const row = { ...one(), name: "Renamed", appliesTo: "OnlyThese" };
      camp.keep([{ kind: "linkedChoices", id, row }]);
    };
    open((request) => {
      if (request.includes("linkedChoiceEdit") && request.includes("div2")) {
        meanwhile?.();
        meanwhile = null;
      }
      return Promise.resolve(replyTo(request));
    });
    // As it was read, it applied to All: looked at again, it doesn't.
    await save({ id, divisionsOn: ["div2"] });
    const { name, divisions } = one();
    assert.deepEqual([name, divisions], ["Renamed", ["div2"]]);
  });

  it("isn't kept when the core can't be asked", async () => {
    open(() => Promise.reject(new Error("no core")));
    const before = camp.saves();
    await assert.rejects(made());
    assert.equal(camp.saves(), before);
  });
});

describe("the campers a camp's file brings", () => {
  it("stay as a person left them, after a reload too", async () => {
    // Before anything of the camp itself is kept, so its file is read again.
    await camp.weeks();
    const [first, second] = camp.kept("campers");
    assert.ok(first && second);
    keepRow("campers", { ...first, name: "Renamed" });
    camp.keep([{ kind: "campers", id: second.id, row: null }]);
    await written(camp);
    open();
    await camp.weeks();
    const now = camp.kept("campers");
    assert.equal(now.length, 36);
    assert.equal(now.find(({ id }) => id === first.id)?.name, "Renamed");
    assert.ok(now.every(({ id }) => id !== second.id));
  });

  it("leave a week not built yet free to be deleted, with all that was chosen in it", async () => {
    await camp.weeks();
    // Whichever was kept first, a run or what is in it.
    keepRow("seats", seat({ run: "late" }));
    const run = firstOf(camp.kept("electiveRuns"));
    keepRow("electiveRuns", { ...run, id: "late" });
    await remove("w2");
    for (const kind of ["electiveRuns", "camperChoices", "seats"] as const) {
      assert.deepEqual(camp.kept(kind), [], kind);
    }
    assert.equal(camp.kept("campers").length, 37);
  });
});

describe("what electives use of setup", () => {
  beforeEach(build);
  const SEATS = 'it has seats in "Chugim · Week 1"';
  const YET = "This can't be deleted yet: ";
  const why = async (id: string): Promise<string | null> => {
    const { refusal } = await preview(id);
    if (refusal === null) {
      return null;
    }
    await refused(() => remove(id), refusal as string);
    return refusal as string;
  };

  it("can't be deleted while a run has it", async () => {
    // Geckos are away that week, and nobody in them chose.
    assert.equal(await why("g06"), null);
    assert.equal(
      await why("g10"),
      `${YET}${SEATS}. First clear them, then delete it.`
    );
    assert.equal(
      await why("w2"),
      `${YET}${SEATS}. First clear them, then delete it.`
    );
    assert.equal(
      await why(SET),
      "Chugim has seats in Week 1. Clear them first."
    );
    assert.match(
      (await why("div1")) ?? "",
      / Also, it has seats in "Chugim · Week 1"\. First clear them, then delete it\.$/
    );
    assert.match((await why("p2")) ?? "", / Also, it has seats in "Chugim/);
    // An offering and a time block, once someone sits there.
    assert.equal(await why("of3"), null);
    keepRow("seats", seat());
    assert.equal(
      await why("of3"),
      `${YET}${SEATS}. First clear them, then delete it.`
    );
    assert.match((await why("b2")) ?? "", /it has seats in/);
    assert.doesNotMatch((await why("b0")) ?? "", /it has seats in/);
  });

  it("can't be deleted while a linked choice names it", async () => {
    const id = await made({ appliesTo: "AllExcept", divisionsOn: ["div3"] });
    assert.match(
      (await why("div3")) ?? "",
      / Also, it is named by "Archery All Week", and it has seats in "Chugim · Week 1"\. First change who that linked choice is for and clear them, then delete it\.$/
    );
    assert.match(
      (await why("p2")) ?? "",
      /some of its divisions are named by "Archery All Week"/
    );
    assert.equal(
      await why("b2"),
      `${YET}it is a time block of "Archery All Week". First take it out of that linked choice, then delete it.`
    );
    await made({ name: "Zebra" });
    assert.equal(
      await why("b2"),
      `${YET}it is a time block of "Archery All Week", "Zebra". First take it out of those linked choices, then delete it.`
    );
    // One with a seat is used by it.
    keepRow("seats", seat({ linkedChoice: id }));
    assert.equal(
      await why(id),
      `${YET}${SEATS}. First clear them, then delete it.`
    );
  });

  it("asks before a linked choice goes, saying what a sheet that names it means then", async () => {
    const id = await made();
    const counts = "A sheet that names it then counts as Archery.";
    assert.deepEqual(await preview(id), {
      refusal: null,
      label: "Delete Archery All Week?",
      confirmLabel: "Delete Archery All Week",
      message: `Delete "Archery All Week"? ${counts}`,
      lines: [counts],
      archivable: false
    });
    await remove(id);
    assert.deepEqual(linked(), []);
    await assert.rejects(
      remove(id),
      refusedWith("That is no longer there. Reload the page.")
    );
  });

  it("goes with what it is part of: an offering's linked choices, a season's campers", async () => {
    await made();
    await remove(ARCHERY);
    assert.deepEqual(linked(), []);
    keepRow("seats", seat());
    const run = firstOf(camp.kept("electiveRuns"));
    // A run started again from a final one has its seats too: they count once.
    keepRow("electiveRuns", { ...run, id: "again", newVersionOf: RUN });
    keepRow("seats", seat({ id: "seat2", run: "again" }));
    const { lines } = await preview(SEASON);
    const said = lines as string[];
    assert.deepEqual(said.slice(said.indexOf("37 Campers")), [
      "37 Campers",
      "choices of 37 campers",
      "1 Seat",
      "1 saved schedule"
    ]);
    await remove(SEASON);
    for (const kind of [
      "campers",
      "electiveRuns",
      "camperChoices",
      "seats"
    ] as const) {
      assert.deepEqual(camp.kept(kind), [], kind);
    }
  });

  it("is copied to a new season with its linked choices, not its campers or seats", async () => {
    await made({ appliesTo: "OnlyThese", divisionsOn: ["div2"] });
    const copied = (await ask("SeasonSetupController.copySeason", {
      seasonId: SEASON,
      newName: "Next Summer",
      newStartDate: "2027-07-05"
    })) as string;
    const setup = await camp.setup(copied);
    const row = linked().find(({ electiveSet }) => electiveSet !== SET);
    assert.ok(row);
    assert.equal(row.electiveSet, setup.electiveSets[0]?.id);
    assert.ok(setup.offerings.some(({ id }) => id === row.offering));
    assert.equal(
      setup.divisions.find(({ id }) => id === row.divisions[0])?.name,
      "Middle Camp"
    );
    assert.equal(
      setup.timeBlocks.find(({ id }) => id === row.periods[0]?.timeBlock)?.name,
      "Period 3"
    );
    assert.equal(camp.kept("campers").length, 37);
    assert.equal(linked().length, 2);
  });
});
