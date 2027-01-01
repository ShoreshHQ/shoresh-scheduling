/**
 * The schedule inside a special day or special event: opened, changed by hand and imported, asked as
 * the week editor asks, over the medium made-up camp. What is expected is what the Apex tests expect
 * (SpecialScheduleTest, SpecialScheduleFrameTest, SpecialScheduleImportTest), stated here by hand.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { RowChange } from "../../screens/records/setup.ts";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/shared/camp.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  OPEN_SEASON,
  tab
} from "./app-doors.ts";

const FILE = fileOf(campWithTimes("medium"));
const SWIM = "A:a0";
const ARCHERY = "A:a1";
const NOT_READ =
  "That change could not be read. Reload the page and try again.";

interface Named {
  readonly id: string;
  readonly name: string;
  readonly gone: boolean;
}
interface DayView {
  readonly dateValue: string;
  readonly blocks: readonly Named[];
  readonly groups: readonly Named[];
  readonly items: readonly (Named & { readonly kind: string })[];
  readonly rows: readonly string[];
}
interface Schedule {
  readonly days: readonly [DayView];
}
interface PlanView {
  readonly kind: string;
  readonly name: string;
  readonly revision: number | null;
  readonly hasEntries: boolean;
  readonly schedule: Schedule;
  readonly activities: readonly Option[] | null;
}
interface Option {
  readonly id: string;
  readonly name: string;
  readonly length: number;
  readonly minPerWeek: number;
  readonly maxPerWeek: number | null;
  readonly notFor: readonly string[];
  readonly created: boolean;
}
interface Saved {
  readonly conflicts: readonly number[];
  readonly schedule: Schedule;
  readonly revision: string;
}
interface Outcome {
  readonly plan: PlanView | null;
  readonly added: readonly string[];
  readonly notGroups: readonly string[];
  readonly replaced: readonly string[];
  readonly placed: number;
  readonly asks: boolean;
  readonly frame: {
    readonly renamed: readonly { was: string; now: string }[];
    readonly removed: readonly string[];
    readonly added: readonly string[];
    readonly stationsRemoved: readonly string[];
    readonly stationsAdded: readonly string[];
  };
}

let camp: CampInTab;
let storage: Storage;
const open = (): void => {
  camp = campInThisTab(FILE, storage);
  answerWith(doorOver(camp));
};
beforeEach(() => {
  storage = tab();
  open();
});

const call = <T>(name: string, sent: object): Promise<T> =>
  ask(`SpecialScheduleController.${name}`, sent) as Promise<T>;
const openPlan = (itemId: string): Promise<PlanView> =>
  call("openPlan", { itemId });
const added = async (
  term: "SpecialDay" | "SpecialEvent",
  Name: string
): Promise<string> =>
  (
    (await ask("SetupTablesController.saveRow", {
      record: { sobjectType: `${term}__c`, Season__c: "season", Name }
    })) as { id: string }
  ).id;
const frame = (
  itemId: string,
  revision: number | null,
  change: object
): Promise<PlanView> => call("changeFrame", { itemId, revision, change });
const run = (
  groupId: string,
  blockIds: readonly string[],
  before: readonly string[],
  after: readonly string[]
): object => ({ groupId, blockIds, before, after });
const save = (itemId: string, ...edits: object[][]): Promise<Saved> =>
  call("saveCells", { itemId, edits: edits.map((runs) => ({ runs })) });
const change = (row: RowChange): Promise<unknown> =>
  camp.changeSetup(() => ({ rows: [row] }), { of: OPEN_SEASON });
const refuses = (asked: Promise<unknown>, sentence: string): Promise<void> =>
  assert.rejects(asked, (error) => {
    assert.equal(
      (error as { body: { message: string } }).body.message,
      sentence
    );
    return true;
  });

/** Each row as "Blue: Swim,^,". */
const rowsOf = ({ days: [day] }: Schedule): string[] =>
  day.rows.map((row, g) => {
    const cells = row
      .split(",")
      .map((cell) =>
        cell === "" || cell === "^"
          ? cell
          : (day.items[Number(cell) - 1]?.name ?? "?")
      );
    return `${day.groups[g]?.name ?? "?"}: ${cells.join(",")}`;
  });
const blocksOf = ({ days: [day] }: Schedule): string[] =>
  day.blocks.map(({ id, name }) => `${id} ${name}`);
const nowIn = async (itemId: string): Promise<string[]> =>
  rowsOf((await openPlan(itemId)).schedule);

/** Color War: Relays from 9:50, a time block with no name before it, Blue and Gold. Revision 4. */
const colorWar = async (): Promise<string> => {
  const id = await added("SpecialEvent", "Color War");
  await frame(id, null, { action: "addStation", name: " Blue " });
  await frame(id, 1, {
    action: "addBlock",
    name: "Relays",
    startTime: "09:50",
    endTime: "11:20:00.000"
  });
  await frame(id, 2, {
    action: "addBlock",
    name: " ",
    startTime: "9:00",
    endTime: "09:45"
  });
  await frame(id, 3, { action: "addStation", name: "Gold" });
  return id;
};

describe("opening one", () => {
  it("shows a special day's own time blocks, the camp's groups and what it started with", async () => {
    const id = await added("SpecialDay", "Field Day");
    const view = await openPlan(id);
    const [day] = view.schedule.days;
    assert.deepEqual(
      [view.kind, view.name, view.revision, view.hasEntries, day.dateValue],
      ["SpecialDay", "Field Day", 1, false, "2000-01-03"]
    );
    assert.deepEqual(blocksOf(view.schedule).slice(0, 2), [
      "b1 Period 1",
      "b2 Period 2"
    ]);
    assert.equal(day.groups.length, 11);
    assert.match(rowsOf(view.schedule)[0] ?? "", /^Acorns: ,,,,Lunch,/);
    assert.equal(
      [...day.blocks, ...day.groups, ...day.items].some(({ gone }) => gone),
      false
    );
    assert.deepEqual(
      view.activities?.find((one) => one.name === "Swim"),
      {
        id: "a0",
        name: "Swim",
        length: 1,
        minPerWeek: 2,
        maxPerWeek: 4,
        notFor: [],
        created: false
      }
    );
  });

  it("says who an activity isn't for on a special day, and nothing on an event", async () => {
    const [day, event] = [
      await added("SpecialDay", "Field Day"),
      await added("SpecialEvent", "Carnival")
    ];
    const { activities, eligibilities } = await camp.setup(OPEN_SEASON);
    const limited = activities.filter(({ id }) =>
      eligibilities.some(({ activity }) => activity === id)
    );
    assert.ok(limited.length > 0, "the camp has one not for everyone");
    const offered = (await openPlan(day)).activities;
    const isLeftOut = limited.some(
      ({ id }) =>
        (offered?.find((one) => one.id === id)?.notFor.length ?? 0) > 0
    );
    assert.ok(isLeftOut);
    assert.ok(
      (await openPlan(event)).activities?.every(
        ({ notFor }) => notFor.length === 0
      )
    );
  });

  it("an event starts empty, and one deleted since is refused", async () => {
    const id = await added("SpecialEvent", "Carnival");
    const view = await openPlan(id);
    assert.deepEqual(
      [view.revision, view.schedule.days[0].groups, view.hasEntries],
      [null, [], false]
    );
    await change({ do: "delete", kind: "specialEvents", id });
    const gone =
      "That was not found, or you don't have access to it. Reload the page.";
    await refuses(openPlan(id), gone);
    await refuses(save(id, [run("s1", ["b1"], [""], [SWIM])]), gone);
    await refuses(call("addActivity", { itemId: id, name: "Yoga" }), gone);
  });
});

describe("cells", () => {
  it("are filled as Manual Build fills them, and one changed since is a conflict", async () => {
    const id = await added("SpecialDay", "Field Day");
    const saved = await save(id, [
      run("g00", ["b2", "b3"], ["", ""], [SWIM, `^${SWIM}`])
    ]);
    assert.deepEqual([saved.conflicts, saved.revision], [[], "2"]);
    assert.match(rowsOf(saved.schedule)[0] ?? "", /^Acorns: ,Swim,\^,,Lunch,/);
    // The second still sees it Open; what else was sent with it is saved.
    const both = await save(
      id,
      [run("g00", ["b2"], [""], [ARCHERY])],
      [run("g01", ["b2"], [""], [ARCHERY])]
    );
    assert.deepEqual([both.conflicts, both.revision], [[0], "3"]);
    const rows = await nowIn(id);
    assert.match(rows[0] ?? "", /^Acorns: ,Swim,\^/);
    assert.match(rows[1] ?? "", /^Badgers: ,Archery,/);
    // Nothing made, nothing saved.
    const none = await save(id, [run("g00", ["b2"], [""], [ARCHERY])]);
    assert.deepEqual([none.conflicts, none.revision], [[0], "3"]);
  });

  it("an edit goes whole or not at all", async () => {
    const id = await colorWar();
    const { conflicts } = await save(id, [
      run("s1", ["b2"], [""], [SWIM]),
      run("s2", ["b2"], [ARCHERY], [""])
    ]);
    assert.deepEqual(conflicts, [0]);
    assert.deepEqual(await nowIn(id), ["Blue: ,", "Gold: ,"]);
    assert.equal((await openPlan(id)).revision, 4);
    // Beside one that can be made, it leaves nothing of itself either.
    const some = await save(
      id,
      [run("s1", ["b2"], [""], [SWIM]), run("s2", ["b2"], [ARCHERY], [""])],
      [run("s2", ["b2"], [""], [ARCHERY])]
    );
    assert.deepEqual(some.conflicts, [0]);
    assert.deepEqual(await nowIn(id), ["Blue: ,", "Gold: Archery,"]);
  });

  it("an edit sent as nothing, or of nothing, is refused in words", async () => {
    const id = await colorWar();
    for (const edits of [[null], [{}], [{ runs: null }], [{ runs: [null] }]]) {
      await refuses(call("saveCells", { itemId: id, edits }), NOT_READ);
    }
    assert.equal((await openPlan(id)).revision, 4);
  });

  it("an edit is a conflict at a station gone, time blocks moved, or in the middle of another", async () => {
    const id = await colorWar();
    const at = async (...its: object[]): Promise<readonly number[]> =>
      (await save(id, its)).conflicts;
    assert.deepEqual(await at(run("s9", ["b2"], [""], [SWIM])), [0]);
    assert.deepEqual(await at(run("s1", ["b7"], [""], [SWIM])), [0]);
    assert.deepEqual(
      await at(run("s1", ["b1", "b2"], ["", ""], [SWIM, `^${SWIM}`])),
      [0]
    );
    // It starts where it did, but its second time block isn't the one below any more.
    assert.deepEqual(
      await at(run("s1", ["b2", "b7"], ["", ""], [SWIM, `^${SWIM}`])),
      [0]
    );
    const long = [SWIM, `^${SWIM}`];
    assert.deepEqual(await at(run("s1", ["b2", "b1"], ["", ""], long)), []);
    // Its first block alone would leave the second going on from nothing.
    assert.deepEqual(await at(run("s1", ["b2"], [SWIM], [ARCHERY])), [0]);
    await refuses(
      at(run("s1", ["b1"], [`^${SWIM}`], [ARCHERY])),
      "That change would cut into the cell next to it. Reload the page and try again."
    );
    await refuses(at(run("s2", ["b1"], [""], [`^${SWIM}`])), NOT_READ);
    await refuses(at(run("s2", [], [], [])), NOT_READ);
    assert.deepEqual(await nowIn(id), ["Blue: Swim,^", "Gold: ,"]);
  });

  it("what it started with is typed over and put back", async () => {
    const id = await added("SpecialDay", "Field Day");
    const its = (group: string, was: string, now: string): object[] => [
      run(group, ["b5"], [was], [now])
    ];
    const [{ groups, rows }] = (await openPlan(id)).schedule.days;
    const withLunch = groups.filter((_, g) => rows[g]?.split(",")[4] !== "");
    const cleared = await save(
      id,
      ...withLunch.map((one) => its(one.id, "F:fix1", ""))
    );
    assert.deepEqual(cleared.conflicts, []);
    assert.equal(
      cleared.schedule.days[0].items.some(({ id: item }) => item === "fix1"),
      false,
      "in no cell, it leaves the list"
    );
    const undone = await save(id, its("g01", "", "F:fix1"));
    assert.deepEqual(undone.conflicts, []);
    assert.match(rowsOf(undone.schedule)[1] ?? "", /^Badgers: ,,,,Lunch,/);
    assert.equal(
      undone.schedule.days[0].items.find(({ id: item }) => item === "fix1")
        ?.kind,
      "F"
    );
  });

  it("refuses a set time it didn't start with, and any in an event", async () => {
    const day = await added("SpecialDay", "Field Day");
    // Cabin Clean-Up is on Fridays only, so the day didn't start with it.
    await refuses(
      save(day, [run("g00", ["b2"], [""], ["R:rec1"])]),
      "Cabin Clean-Up can't be put in Field Day. Only the fixed activities and recurring activities it started with can be put back."
    );
    const event = await colorWar();
    await refuses(
      save(event, [run("s1", ["b2"], [""], ["F:fix1"])]),
      "Lunch can't be put in Color War: fixed activities and recurring activities have their own times and aren't placed in it."
    );
    assert.equal((await openPlan(day)).revision, 1);
  });

  it("an elective set goes in a special day, never an event", async () => {
    const set = "E:a0K5g00000Chug1";
    const day = await added("SpecialDay", "Field Day");
    const saved = await save(day, [run("g00", ["b2"], [""], [set])]);
    assert.match(rowsOf(saved.schedule)[0] ?? "", /^Acorns: ,Chugim,/);
    await refuses(
      save(await colorWar(), [run("s1", ["b2"], [""], [set])]),
      "Color War's columns are stations, not Bunks, so it can't hold elective sets. Put them in special days, where the columns are Bunks."
    );
  });

  it("refuses what is no longer in setup, and a schedule with no time blocks", async () => {
    const id = await colorWar();
    await refuses(
      save(id, [run("s1", ["b2"], [""], ["A:gone"])]),
      "That activity was not found. It may have been deleted."
    );
    await refuses(
      save(id, [run("s1", ["b2"], [""], ["E:gone"])]),
      "Color War's columns are stations, not Bunks, so it can't hold elective sets. Put them in special days, where the columns are Bunks."
    );
    const empty = await added("SpecialEvent", "Carnival");
    await refuses(
      save(empty, [run("s1", ["b1"], [""], [SWIM])]),
      "This schedule has no time blocks yet. Reload the page."
    );
  });

  it("an activity typed into one is the season's own, or a new one kept for special days", async () => {
    const id = await added("SpecialDay", "Field Day");
    const add = (name: string): Promise<Option> =>
      call("addActivity", { itemId: id, name });
    const option = await add("  Opening   ceremony ");
    assert.deepEqual(
      [option.name, option.length, option.minPerWeek, option.maxPerWeek],
      ["Opening ceremony", 1, 0, 0]
    );
    assert.equal((await add("opening CEREMONY")).id, option.id);
    assert.equal((await add("swim")).id, "a0");
    await refuses(add("  "), "Type a name first.");
    const saved = await save(id, [
      run("g00", ["b2"], [""], [`A:${option.id}`])
    ]);
    assert.match(rowsOf(saved.schedule)[0] ?? "", /,Opening ceremony,/);
  });
});

describe("time blocks and stations", () => {
  it("a time block goes where it starts and is called by its times", async () => {
    const id = await colorWar();
    const view = await openPlan(id);
    assert.equal(view.revision, 4);
    assert.deepEqual(blocksOf(view.schedule), [
      "b2 9:00 AM – 9:45 AM",
      "b1 Relays"
    ]);
    assert.deepEqual(rowsOf(view.schedule), ["Blue: ,", "Gold: ,"]);
    const changed = await frame(id, 4, {
      action: "changeBlock",
      targetId: "b2",
      name: "Opening",
      startTime: "08:30",
      endTime: "09:00"
    });
    assert.deepEqual(blocksOf(changed.schedule), ["b2 Opening", "b1 Relays"]);
    assert.equal(changed.activities, null);
  });

  it("refuses times that aren't, and a change made on an older copy", async () => {
    const id = await colorWar();
    const block = (startTime: string, endTime: string): Promise<PlanView> =>
      frame(id, 4, { action: "addBlock", name: "Late", startTime, endTime });
    await refuses(
      block("10:00", "09:00"),
      "The end time must be after the start time."
    );
    await refuses(
      block("10:00", "10:00"),
      "The end time must be after the start time."
    );
    for (const time of ["", "25:00", "noon"]) {
      await refuses(block(time, "11:00"), "Give it a start and an end time.");
    }
    await refuses(
      frame(id, 3, { action: "addStation", name: "Red" }),
      "Someone else changed this special event since you opened it. Open it again to see their changes, then make yours."
    );
    await refuses(
      frame(id, null, { action: "clear" }),
      "Someone else changed this special event since you opened it. Open it again to see their changes, then make yours."
    );
  });

  it("what is in a cell moves with its time block or station", async () => {
    const id = await colorWar();
    await save(id, [run("s1", ["b2", "b1"], ["", ""], [SWIM, `^${SWIM}`])]);
    const moved = await frame(id, 5, {
      action: "moveBlock",
      targetId: "b1",
      direction: -1
    });
    assert.deepEqual(blocksOf(moved.schedule), [
      "b1 Relays",
      "b2 9:00 AM – 9:45 AM"
    ]);
    // Cut in two by the move, it is two.
    assert.deepEqual(rowsOf(moved.schedule), ["Blue: Swim,Swim", "Gold: ,"]);
    await frame(id, 6, {
      action: "renameStation",
      targetId: "s1",
      name: "Blue team"
    });
    const stations = await frame(id, 7, {
      action: "moveStation",
      targetId: "s2",
      direction: -1
    });
    assert.deepEqual(rowsOf(stations.schedule), [
      "Gold: ,",
      "Blue team: Swim,Swim"
    ]);
    // Already first: it stays.
    const still = await frame(id, 8, {
      action: "moveStation",
      targetId: "s2",
      direction: -1
    });
    assert.deepEqual(rowsOf(still.schedule), rowsOf(stations.schedule));
    const left = await frame(id, 9, {
      action: "removeStation",
      targetId: "s2"
    });
    assert.deepEqual(rowsOf(left.schedule), ["Blue team: Swim,Swim"]);
    const next = await frame(id, 10, {
      action: "removeBlock",
      targetId: "b1"
    });
    assert.deepEqual(rowsOf(next.schedule), ["Blue team: Swim"]);
  });

  it("a time block put into the middle of a placement cuts it, and takes an id of its own", async () => {
    const id = await colorWar();
    await save(id, [run("s1", ["b2", "b1"], ["", ""], [SWIM, `^${SWIM}`])]);
    const { schedule } = await frame(id, 5, {
      action: "addBlock",
      name: "Snack",
      startTime: "09:45",
      endTime: "09:50"
    });
    assert.deepEqual(blocksOf(schedule), [
      "b2 9:00 AM – 9:45 AM",
      "b3 Snack",
      "b1 Relays"
    ]);
    assert.deepEqual(rowsOf(schedule), ["Blue: Swim,,Swim", "Gold: ,,"]);
  });

  it("clear empties every cell, and the last time block stays", async () => {
    const id = await colorWar();
    await save(id, [run("s2", ["b1"], [""], [SWIM])]);
    const cleared = await frame(id, 5, { action: "clear" });
    const [day] = cleared.schedule.days;
    assert.deepEqual(
      [cleared.hasEntries, day.items, day.blocks.length],
      [false, [], 2]
    );
    await frame(id, 6, { action: "removeBlock", targetId: "b1" });
    await refuses(
      frame(id, 7, { action: "removeBlock", targetId: "b2" }),
      "This schedule needs at least one time block. Add another first."
    );
  });

  it("refuses a change it can't read, a target gone, and a station on a special day", async () => {
    const id = await colorWar();
    for (const change of [
      { action: "dropBlock", targetId: "b2" },
      { action: "dropStation", targetId: "s1" },
      { action: "moveBlock", targetId: "b2", direction: 2 },
      { action: "sort" },
      {}
    ]) {
      await refuses(frame(id, 4, change), "That change could not be read.");
    }
    await refuses(
      frame(id, 4, { action: "renameStation", targetId: "gone", name: "Red" }),
      "That was changed by someone else since. Reload the page."
    );
    const day = await added("SpecialDay", "Field Day");
    await refuses(
      frame(day, 1, { action: "addStation", name: "Blue" }),
      "A special day has a column for every Bunk in camp."
    );
    const { schedule } = await frame(day, 1, {
      action: "addBlock",
      name: "Closing",
      startTime: "20:00",
      endTime: "20:30"
    });
    assert.match(blocksOf(schedule).at(-1) ?? "", / Closing$/);
    assert.equal(schedule.days[0].groups.length, 11);
  });

  it("stay as they were changed across a reload", async () => {
    const id = await colorWar();
    await save(id, [run("s1", ["b2"], [""], [SWIM])]);
    open();
    assert.deepEqual(await nowIn(id), ["Blue: Swim,", "Gold: ,"]);
  });
});

describe("an import", () => {
  const MORNING = [
    { name: "", startTime: "09:00", endTime: "09:45" },
    { name: "Stations", startTime: "09:50", endTime: "11:20" }
  ];
  const column = (name: string, ...cells: string[]): object => ({
    name,
    cells
  });
  const importing = (
    itemId: string,
    revision: number | null,
    columns: readonly object[],
    more: object = {}
  ): Promise<Outcome> =>
    call("importPlan", {
      itemId,
      revision,
      imported: { blocks: MORNING, columns, ...more }
    });
  const shown = ({ plan }: Outcome): string[] => {
    assert.ok(plan);
    return rowsOf(plan.schedule);
  };

  it("fills an event: columns are stations, names are activities, new ones made", async () => {
    const id = await added("SpecialEvent", "Sports Day");
    const columns = [
      column("1st Grade", "Opening ceremony", " swim "),
      column("", "opening Ceremony", "^"),
      column("5th-6th", "^", "Relay races")
    ];
    const outcome = await importing(id, null, columns);
    assert.deepEqual(
      [outcome.added, outcome.placed, outcome.asks],
      [["Opening ceremony", "Relay races"], 4, false]
    );
    assert.deepEqual(shown(outcome), [
      "1st Grade: Opening ceremony,Swim",
      "Station 2: Opening ceremony,^",
      "5th-6th: ,Relay races"
    ]);
    assert.ok(outcome.plan);
    assert.deepEqual(blocksOf(outcome.plan.schedule), [
      "b1 9:00 AM – 9:45 AM",
      "b2 Stations"
    ]);
    assert.equal(outcome.plan.revision, 1);
    const made = (await camp.setup(OPEN_SEASON)).activities.filter(({ name }) =>
      ["Opening ceremony", "Relay races"].includes(name)
    );
    assert.deepEqual(
      made.map((one) => [one.timesPerWeekMin, one.timesPerWeekMax]),
      [
        [0, 0],
        [0, 0]
      ]
    );
    await refuses(
      importing(id, 1, columns),
      "Sports Day already has entries. Clear it first if you want to replace it with an import, or add to it by hand."
    );
  });

  it("fills the groups a special day's columns name, and says what it replaced", async () => {
    const id = await added("SpecialDay", "Field Day");
    const outcome = await importing(id, 1, [
      column("badgers", "Archery", "lunch"),
      column("Staff", "Meeting", ""),
      column("Badgers", "Swim", "")
    ]);
    assert.deepEqual(outcome.notGroups, ["Staff", "Badgers"]);
    assert.deepEqual(
      outcome.added,
      [],
      "nothing is made for a column left out"
    );
    assert.deepEqual(outcome.replaced, ["Lunch"]);
    assert.equal(outcome.asks, false, "nobody had changed its time blocks");
    assert.deepEqual(outcome.frame.added, ["Stations"]);
    assert.deepEqual(outcome.frame.stationsRemoved, []);
    assert.deepEqual(shown(outcome).slice(0, 2), [
      "Acorns: ,",
      "Badgers: Archery,Lunch"
    ]);
    // The camp's own fixed activity, not a new activity of its name.
    assert.ok(outcome.plan);
    const [{ items }] = outcome.plan.schedule.days;
    assert.deepEqual(
      items.map(({ kind, id: item }) => `${kind}:${item}`),
      ["A:a1", "F:fix1"]
    );
    assert.equal(outcome.plan.hasEntries, true);
  });

  it("leaves a cell Open that goes on from an empty one", async () => {
    const id = await added("SpecialEvent", "Sports Day");
    const blocks = [
      ...MORNING,
      { name: "Last", startTime: "11:20", endTime: "12:00" }
    ];
    const outcome = await importing(
      id,
      null,
      [column("Blue", "", "^", "Swim"), column("Gold", "Swim", "", "^")],
      { blocks }
    );
    assert.deepEqual(shown(outcome), ["Blue: ,,Swim", "Gold: Swim,,"]);
    assert.equal(outcome.placed, 2);
  });

  it("names a special day's groups as setup does now", async () => {
    const id = await added("SpecialDay", "Field Day");
    const [first] = (await camp.setup(OPEN_SEASON)).groups;
    assert.ok(first);
    await change({
      do: "change",
      kind: "groups",
      row: { ...first, name: "Owls" }
    });
    const outcome = await importing(id, 1, [
      column("Owls", "Archery", ""),
      column(first.name, "Swim", "")
    ]);
    assert.deepEqual(outcome.notGroups, [first.name]);
    assert.equal(shown(outcome)[0], "Owls: Archery,");
  });

  it("takes the set time of the first program by name when two have one of that name", async () => {
    const { programs, timeBlocks, fixedActivities } =
      await camp.setup(OPEN_SEASON);
    const [[program], [block], [fixed]] = [
      programs,
      timeBlocks,
      fixedActivities
    ];
    assert.ok(program && block && fixed);
    const other = {
      program: "p1",
      timeBlock: "b90",
      lastTimeBlock: "b90",
      id: "fix90"
    };
    await camp.changeSetup(
      () => ({
        rows: [
          {
            do: "add",
            kind: "programs",
            row: { ...program, id: "p1", name: "after Care" }
          },
          {
            do: "add",
            kind: "timeBlocks",
            row: { ...block, id: "b90", program: "p1" }
          },
          { do: "add", kind: "fixedActivities", row: { ...fixed, ...other } }
        ]
      }),
      { of: OPEN_SEASON }
    );
    const id = await added("SpecialEvent", "Sports Day");
    const { plan } = await importing(id, null, [
      column("Blue", fixed.name, "")
    ]);
    assert.deepEqual(
      plan?.schedule.days[0].items.map((item) => [item.kind, item.id]),
      [["F", "fix90"]]
    );
  });

  it("asks before it replaces time blocks a person changed", async () => {
    const id = await added("SpecialDay", "Field Day");
    await frame(id, 1, {
      action: "changeBlock",
      targetId: "b2",
      name: "Opening",
      startTime: "09:00",
      endTime: "09:45"
    });
    const columns = [column("Acorns", "Yoga", "")];
    const asked = await importing(id, 2, columns);
    assert.deepEqual([asked.asks, asked.plan], [true, null]);
    assert.deepEqual(asked.frame.renamed, [
      { was: "Opening", now: "9:00 AM – 9:45 AM" }
    ]);
    assert.ok(asked.frame.removed.includes("Period 1"));
    assert.equal((await openPlan(id)).revision, 2);
    assert.equal(
      (await camp.setup(OPEN_SEASON)).activities.some(
        ({ name }) => name === "Yoga"
      ),
      false
    );
    const done = await importing(id, 2, columns, { replaceEdited: true });
    assert.equal(done.asks, false);
    assert.equal(shown(done)[0], "Acorns: Yoga,");
    assert.equal(done.plan?.revision, 3);
  });

  it("asks before it replaces an event's stations", async () => {
    const id = await colorWar();
    const asked = await importing(id, 4, [
      column("Blue", "Tug of war", ""),
      column("Green", "", "")
    ]);
    assert.equal(asked.asks, true);
    assert.deepEqual(asked.frame, {
      renamed: [{ was: "Relays", now: "Stations" }],
      removed: [],
      added: [],
      stationsRemoved: ["Gold"],
      stationsAdded: ["Green"]
    });
  });

  it("refuses a file that can't be a schedule, and changes nothing", async () => {
    const id = await added("SpecialEvent", "Sports Day");
    const { activities } = await camp.setup(OPEN_SEASON);
    const good = column("1st Grade", "Yoga", "^");
    const nothing = "No schedule could be read out of that file.";
    const tooBig =
      "That file is too big to be one schedule. Check it is the right file.";
    const badTime =
      "A time in that file could not be read. Check its times and try again.";
    await refuses(importing(id, null, []), nothing);
    await refuses(importing(id, null, [good], { blocks: [] }), nothing);
    await refuses(
      importing(id, null, [good, column("2nd", "Yoga")]),
      "That file could not be read. Try again."
    );
    await refuses(
      importing(id, null, [good], {
        blocks: [{ name: "", startTime: "11:20", endTime: "09:50" }, MORNING[1]]
      }),
      badTime
    );
    await refuses(
      importing(id, null, [good], {
        blocks: [{ name: "", startTime: "nine", endTime: "09:50" }, MORNING[1]]
      }),
      badTime
    );
    await refuses(
      importing(id, null, [good], { blocks: [null, MORNING[1]] }),
      badTime
    );
    await refuses(
      call("importPlan", {
        itemId: id,
        revision: null,
        imported: { blocks: MORNING, columns: [null] }
      }),
      "That file could not be read. Try again."
    );
    const blocks = Array.from({ length: 41 }, () => MORNING[0]);
    await refuses(importing(id, null, [good], { blocks }), tooBig);
    await refuses(
      importing(
        id,
        null,
        Array.from({ length: 151 }, () => good)
      ),
      tooBig
    );
    const long = "S".repeat(81);
    const tooLong = `"${long}" is too long: keep names to 80 characters or fewer.`;
    await refuses(importing(id, null, [column(long, "Yoga", "")]), tooLong);
    await refuses(
      importing(id, null, [good, column("2nd", "", long)]),
      tooLong
    );
    await refuses(
      importing(id, 1, [good]),
      "Someone else changed this special event since you opened it. Open it again to see their changes, then make yours."
    );
    assert.equal((await openPlan(id)).revision, null);
    assert.deepEqual((await camp.setup(OPEN_SEASON)).activities, activities);
  });
});
