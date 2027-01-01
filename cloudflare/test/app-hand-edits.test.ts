/**
 * Cells changed by hand on the app's page (app/door/hand-edits.ts), asked as the week editor asks. What
 * is expected is what the Apex tests expect: GeneratedHandEditTest, GeneratedLocksTest, LockGateTest,
 * AddedActivityUndoTest, and Manual Build's own saves (docs/protocol: LOCK-1 to LOCK-5).
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { day } from "../../screens/records/records.ts";
import type { RowChange } from "../../screens/records/setup.ts";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/shared/camp.ts";
import {
  ask,
  fileOf,
  tab,
  OPEN_SEASON,
  refusedWith,
  openCamp
} from "./app-doors.ts";
import { generated } from "./engine.ts";
import { hereIn } from "./app-doors.ts";

const CAMP = fileOf(campWithTimes("medium"));
const WEEK = { programId: "p2", weekId: "w2" };
const BUILT = "generated-p2-w2";
const MANUAL = "manual-p2-w2";
const [MONDAY, TUESDAY] = ["2026-07-06", "2026-07-07"];
const [SWIM, ARCHERY, CANOE, LUNCH] = ["A:a0", "A:a1", "A:a4", "F:fix1"];
const UNREADABLE =
  "That change could not be read. Reload the page and try again.";

interface DayView {
  readonly dateValue: string;
  readonly blocks: readonly { readonly id: string }[];
  readonly groups: readonly { readonly id: string }[];
  readonly items: readonly {
    readonly kind: string;
    readonly id: string | null;
    readonly name: string;
  }[];
  readonly rows: readonly string[];
  readonly locks: readonly string[];
}
interface View {
  readonly schedule: { readonly id: string };
  readonly days: readonly DayView[];
  readonly revisions: string;
}
interface Saved {
  readonly conflicts: readonly number[];
  readonly schedule: View;
  readonly revision: string | null;
}
interface Locked {
  readonly conflict: boolean;
  readonly message?: string;
  readonly schedule: View;
  readonly revision: string;
}
interface Option {
  readonly id: string;
  readonly name: string;
  readonly length: number;
  readonly minPerWeek: number;
  readonly maxPerWeek: number | null;
  readonly notFor: readonly string[];
  readonly created: boolean;
  readonly record: { readonly Id: string; readonly Name: string };
}
interface Inputs {
  readonly scheduleId: string | null;
  readonly revision: string;
  readonly days: readonly DayView[];
  readonly engine: { readonly notes: string | null };
}

let camp: CampInTab;
let storage: Storage;
const open = (kept: Storage = tab()): void => {
  storage = kept;
  camp = openCamp(CAMP, storage);
};
const inputs = (): Promise<Inputs> =>
  ask("GeneratedScheduleController.getInputs", WEEK) as Promise<Inputs>;

const cell = (day: DayView, g: number, b: number): string => {
  const row = (day.rows[g] ?? "").split(",");
  let at = b;
  while (row[at] === "^") {
    at -= 1;
  }
  const item = day.items[Number(row[at]) - 1];
  return item === undefined
    ? ""
    : `${at === b ? "" : "^"}${item.kind}:${item.id ?? item.name}`;
};
/** One group's day, a cell and its marks each: "A:a1*" is locked, "A:a1+" changed by hand, "A:a1*+" both. */
const row = ({ days }: Pick<View, "days">, d: number, g: number): string[] => {
  const day = days[d];
  assert.ok(day);
  const locks = (day.locks[g] ?? "").split(",");
  return day.blocks.map(
    (_, b) =>
      `${cell(day, g, b)}${{ "1": "*", "2": "+", "3": "*+" }[locks[b] ?? ""] ?? ""}`
  );
};

interface Change {
  readonly day?: string;
  readonly group?: string;
  readonly first?: number;
  readonly before: readonly string[];
  readonly after: readonly string[];
  readonly seen?: readonly string[];
  readonly leaves?: readonly string[];
  readonly previousLock?: string;
}
/** A run as the editor sends it: the locks it saw on Generated Schedule, and none on Manual Build. */
const run = (change: Change): object => {
  const { day = MONDAY, group = "g00", first = 0, before, after } = change;
  return {
    day,
    groupId: group,
    firstBlockId: `b${String(first)}`,
    blockIds: after.map((_, i) => `b${String(first + i)}`),
    before,
    after,
    ...(change.seen && { locksBefore: change.seen }),
    ...(change.leaves && { locksAfter: change.leaves }),
    ...(change.previousLock !== undefined && {
      previousLock: change.previousLock
    })
  };
};
const edit = async (
  changes: readonly Change[],
  more: object = {}
): Promise<Saved> =>
  ask("GeneratedScheduleController.saveSlots", {
    request: {
      scheduleId: BUILT,
      revision: (await inputs()).revision,
      edits: [
        {
          runs: changes.map((change) =>
            run({ seen: change.after.map(() => ""), ...change })
          )
        }
      ],
      engineNotes: null,
      ...more
    }
  }) as Promise<Saved>;
const byHand = (...changes: Change[]): Promise<Saved> =>
  ask("ManualBuildController.saveSlots", {
    scheduleId: MANUAL,
    edits: [{ runs: changes.map(run) }]
  }) as Promise<Saved>;
const lock = async (change: object, more: object = {}): Promise<Locked> =>
  ask("GeneratedScheduleController.setLocks", {
    scheduleId: BUILT,
    changes: [{ action: "Lock", ...change }],
    revision: (await inputs()).revision,
    ...more
  }) as Promise<Locked>;

/** The week built with nothing placed but what setup and the camp's file put there. */
const buildNothing = async (engineNotes: string | null = null) => {
  const { revision, days } = await inputs();
  const result = (await ask("GeneratedScheduleController.saveWeek", {
    request: {
      ...WEEK,
      scheduleId: null,
      revision,
      action: "Generate",
      option: 1,
      days: days.map(({ dateValue, items, rows }) => ({
        dateValue,
        items: items.map(({ kind, id, name }) => ({ kind, id, name })),
        rows
      })),
      engineNotes
    }
  })) as { conflict: boolean };
  assert.equal(result.conflict, false);
};
const setup = async (...rows: readonly object[]): Promise<void> => {
  await camp.changeSetup(() => ({ rows: rows as RowChange[] }), {
    of: OPEN_SEASON
  });
};
const activity = async (id: string) =>
  (await camp.setup(OPEN_SEASON)).activities.find((one) => one.id === id);

/** The camp's file with its first locked cell, Swim in Monday's second period, marked otherwise, and no other that day. */
const markedFile = (mark: "2" | "3") => {
  const sent = campWithTimes("medium");
  const [monday, ...rest] = sent.schedule.days;
  assert.ok(monday);
  assert.equal(monday.locks[0], ",1,,,,");
  const locks = monday.locks.map((_, g) =>
    g === 0 ? `,${mark},,,,` : ",,,,,"
  );
  return fileOf({
    ...sent,
    schedule: { ...sent.schedule, days: [{ ...monday, locks }, ...rest] }
  });
};
/** The week sent as a build sends it, with Monday's first group changed to `row` where one is given. */
const rebuild = async (row?: string, action = "Rebuild") => {
  const { revision, days, scheduleId } = await inputs();
  return (await ask("GeneratedScheduleController.saveWeek", {
    request: {
      ...WEEK,
      scheduleId,
      revision,
      action,
      option: 1,
      days: days.map(({ dateValue, items, rows }, d) => ({
        dateValue,
        items: items.map(({ kind, id, name }) => ({ kind, id, name })),
        rows: d === 0 && row !== undefined ? rows.with(0, row) : rows
      })),
      engineNotes: null
    }
  })) as { conflict: boolean; message?: string; locks?: { mark: string }[] };
};

describe("a cell changed by hand, told apart from a locked one", () => {
  it("comes with the camp's file, and a build keeps it and says which it is", async () => {
    for (const mark of ["2", "3"] as const) {
      camp = openCamp(markedFile(mark), tab());
      assert.equal((await inputs()).days[0]?.locks[0], `,${mark},,,,`);
      await buildNothing();
      const built = await rebuild();
      assert.equal(built.conflict, false);
      assert.equal(built.locks?.[0]?.mark, mark);
      assert.equal((await inputs()).days[0]?.locks[0], `,${mark},,,,`);
      const opened = await edit([{ before: [""], after: [""] }]);
      assert.equal(opened.schedule.days[0]?.locks[0], `,${mark},,,,`);
      const { generated: shown } = (await ask(
        "RootsController.getTable",
        WEEK
      )) as {
        generated: { rows: { cells: { name: string; locked: boolean }[] }[] };
      };
      assert.deepEqual(
        shown.rows[1]?.cells[0],
        { name: "Swim", locked: mark === "3" },
        "a padlock on Roots only where the person locked it"
      );
    }
  });

  it("is the whole placement's, whichever of its time blocks has the mark (LOCK-4.1)", async () => {
    for (const [marks, kept] of [
      [",2,,,,", ",2,2,,,"],
      [",,2,,,", ",2,2,,,"],
      [",1,2,,,", ",3,3,,,"]
    ] as const) {
      const sent = campWithTimes("medium");
      const [monday, ...rest] = sent.schedule.days;
      assert.ok(monday);
      const [first = "", ...rows] = monday.rows;
      const days = [
        {
          ...monday,
          rows: [first.replace(/^([^,]*,[^,]*),[^,]*/, "$1,^"), ...rows],
          locks: monday.locks.map((_, g) => (g === 0 ? marks : ",,,,,"))
        },
        ...rest
      ];
      camp = openCamp(
        fileOf({ ...sent, schedule: { ...sent.schedule, days } }),
        tab()
      );
      const shown = await inputs();
      assert.deepEqual(
        row(shown, 0, 0)
          .slice(1, 3)
          .map((one) => one.replace(/[*+]+$/, "")),
        [SWIM, `^${SWIM}`]
      );
      assert.equal(shown.days[0]?.locks[0], kept, marks);
    }
  });

  it("is never a build's to change, and that is said in its own words", async () => {
    camp = openCamp(markedFile("2"), tab());
    await buildNothing();
    const { days } = await inputs();
    for (const action of ["Rebuild", "FillOpen"]) {
      await assert.rejects(
        rebuild(days[0]?.rows[0]?.replace(/^,[^,]*,/, ",,"), action),
        refusedWith(
          "Changed by hand: Acorns · Day 1 · Period 2. Reload the page and try again."
        )
      );
    }
    assert.deepEqual(row(await inputs(), 0, 0)[1], `${SWIM}+`);
  });

  it("is what an Undo leaves when it says so, where it was", async () => {
    for (const mark of ["2", "3"] as const) {
      camp = openCamp(markedFile(mark), tab());
      await buildNothing();
      const undo = { first: 1, before: [SWIM], after: [ARCHERY] };
      const unseen = await edit([{ ...undo, seen: [""], leaves: [""] }]);
      assert.deepEqual(unseen.conflicts, [0]);
      const { conflicts, schedule } = await edit([
        { ...undo, seen: [mark], leaves: [mark] }
      ]);
      assert.deepEqual(conflicts, []);
      assert.equal(schedule.days[0]?.locks[0], `,${mark},,,,`);
      assert.equal(row(schedule, 0, 0)[1]?.replace(/[*+]+$/, ""), ARCHERY);
    }
  });

  it("is one of three marks in a kept day: any other isn't read as one", () => {
    const kept = (locks: string): unknown =>
      day(
        {
          date: MONDAY,
          blocks: [],
          groups: [],
          items: [],
          rows: [],
          locks: [locks]
        },
        "day"
      );
    for (const locks of ["", "1,2,3", ",,3", "2,"]) {
      assert.doesNotThrow(() => kept(locks), locks);
    }
    for (const locks of ["4", "0", ",9", "12", "2,x", "1 "]) {
      assert.throws(() => kept(locks), locks);
    }
  });

  it("comes back with an Undo that names it, and no mark there is none of does", async () => {
    camp = openCamp(CAMP, tab());
    await buildNothing();
    const before = await inputs();
    for (const leaves of [["4"], ["2 "], [], ["", ""]]) {
      await assert.rejects(
        edit([{ before: [""], after: [ARCHERY], leaves }]),
        refusedWith(UNREADABLE),
        JSON.stringify(leaves)
      );
    }
    // Nor is a list of what was seen filled in or cut to fit.
    for (const seen of [["4"], ["2 "], [], ["", ""]]) {
      await assert.rejects(
        edit([{ before: [""], after: [ARCHERY], seen }]),
        refusedWith(UNREADABLE),
        JSON.stringify(seen)
      );
    }
    assert.deepEqual(await inputs(), before);
    for (const mark of ["2", "3"]) {
      open();
      await buildNothing();
      const back = await edit([
        { before: [""], after: [ARCHERY], leaves: [mark] }
      ]);
      assert.equal(back.schedule.days[0]?.locks[0], `${mark},1,,,,`);
    }
  });
});

describe("a hand edit on Generated Schedule", () => {
  beforeEach(async () => {
    open();
    await buildNothing();
  });

  it("is made, marked changed by hand, answered with the week and its revision, and there after a reload (LOCK-1.1)", async () => {
    const before = await inputs();
    assert.deepEqual(row(before, 0, 0), ["", "A:a0*", "", "", LUNCH, ""]);
    const saved = await edit([{ before: [""], after: [ARCHERY] }]);
    assert.deepEqual(saved.conflicts, []);
    assert.deepEqual(row(saved.schedule, 0, 0), [
      "A:a1+",
      "A:a0*",
      "",
      "",
      LUNCH,
      ""
    ]);
    assert.equal(saved.schedule.schedule.id, BUILT);
    assert.equal(
      saved.schedule.days[0]?.items.find(({ id }) => id === "a1")?.name,
      "Archery"
    );
    open(storage);
    const now = await inputs();
    assert.deepEqual(row(now, 0, 0), row(saved.schedule, 0, 0));
    assert.equal(now.revision, saved.revision);
    assert.notEqual(saved.revision, before.revision);
    // Left Open again, it has no mark.
    const cleared = await edit([
      { before: [ARCHERY], after: [""], seen: ["2"] }
    ]);
    assert.equal(row(cleared.schedule, 0, 0)[0], "");
  });

  it("marks a whole placement as it is left, and never a fixed activity (LOCK-1.3, LOCK-4.1)", async () => {
    const long = await edit([
      { first: 2, before: ["", ""], after: [CANOE, `^${CANOE}`] }
    ]);
    assert.deepEqual(row(long.schedule, 0, 0).slice(2, 4), ["A:a4+", "^A:a4+"]);
    // Moved by hand, a fixed activity isn't marked where it lands; its own cell stays empty through builds.
    const moved = await edit([
      { first: 4, before: [LUNCH, ""], after: ["", LUNCH] }
    ]);
    assert.deepEqual(row(moved.schedule, 0, 0).slice(4), ["+", LUNCH]);
  });

  it("swaps two groups' cells in one step, or neither", async () => {
    await edit([{ before: [""], after: [ARCHERY] }]);
    await edit([{ group: "g01", before: [""], after: [CANOE] }]);
    const seen = ["2"];
    const swap = [
      { before: [ARCHERY], after: [CANOE] },
      { group: "g01", before: [CANOE], after: [ARCHERY] }
    ];
    const beaten = await edit([
      swap[0] as Change,
      { group: "g01", before: [SWIM], after: [ARCHERY] }
    ]);
    assert.deepEqual(beaten.conflicts, [0]);
    assert.equal(row(beaten.schedule, 0, 0)[0], "A:a1+");
    const made = await edit(swap);
    assert.equal(row(made.schedule, 0, 0)[0], "A:a4+");
    assert.equal(row(made.schedule, 0, 1)[0], "A:a1+");
    // Undo leaves the marks from before (LOCK-5.2), though the cells are changed by hand now.
    const undone = await edit([
      { before: [CANOE], after: [ARCHERY], seen, leaves: [""] },
      { group: "g01", before: [ARCHERY], after: [CANOE], seen, leaves: [""] }
    ]);
    assert.deepEqual(undone.conflicts, []);
    assert.equal(row(undone.schedule, 0, 0)[0], ARCHERY);
    assert.equal(row(undone.schedule, 0, 1)[0], CANOE);
  });

  it("over a lock it didn't see is a conflict, over one it saw is refused by name, and unlocked is made (LOCK-4.4, LOCK-4.13)", async () => {
    const over = { first: 1, before: [SWIM], after: [ARCHERY] };
    const before = await inputs();
    assert.deepEqual((await edit([over])).conflicts, [0]);
    await assert.rejects(
      edit([{ ...over, seen: ["1"] }]),
      refusedWith("Locked: Acorns · Day 1 · Period 2")
    );
    assert.deepEqual(await inputs(), before);
    await lock({
      action: "Unlock",
      dateValue: MONDAY,
      groupId: "g00",
      blockId: "b1"
    });
    const made = await edit([over]);
    assert.deepEqual(made.conflicts, []);
    assert.equal(row(made.schedule, 0, 0)[1], "A:a1+");
  });

  it("names a group with its division when another has its name (DIV-1.4)", async () => {
    const groups = (await camp.setup(OPEN_SEASON)).groups;
    const twin = groups.find(({ id }) => id === "g09");
    await setup({
      do: "change",
      kind: "groups",
      row: { ...twin, name: "Acorns" }
    });
    await assert.rejects(
      edit([{ first: 1, before: [SWIM], after: [""], seen: ["1"] }]),
      refusedWith("Locked: Acorns (Lower Camp) · Day 1 · Period 2")
    );
  });

  it("that makes the placement just before it longer or shorter minds that one's lock too", async () => {
    const longer = { first: 2, before: [""], after: [`^${SWIM}`] };
    // As the editor sends it, the whole placement is in the run; a lone end is unreadable.
    await assert.rejects(edit([longer]), refusedWith(UNREADABLE));
    await edit([{ first: 2, before: ["", ""], after: [CANOE, `^${CANOE}`] }]);
    await lock({ dateValue: MONDAY, groupId: "g00", blockId: "b2" });
    const shorter = {
      first: 2,
      before: [CANOE, `^${CANOE}`],
      after: [CANOE, ""]
    };
    assert.deepEqual((await edit([shorter])).conflicts, [0]);
    await assert.rejects(
      edit([{ ...shorter, seen: ["1", "1"] }]),
      refusedWith("Locked: Acorns · Day 1 · Period 4")
    );
  });

  it("changes nothing where the cell isn't as it was seen, and says so", async () => {
    await edit([{ before: [""], after: [ARCHERY] }]);
    const before = await inputs();
    const beaten = await edit([{ before: [""], after: [CANOE] }]);
    assert.deepEqual(beaten.conflicts, [0]);
    assert.equal(row(beaten.schedule, 0, 0)[0], "A:a1+");
    assert.deepEqual(await inputs(), before);
  });

  it("from an older read is made, and a build from that read is still a conflict", async () => {
    const { revision } = await inputs();
    await edit([{ day: TUESDAY, before: [""], after: [CANOE] }]);
    const late = await edit([{ before: [""], after: [ARCHERY] }], { revision });
    assert.deepEqual(late.conflicts, []);
    assert.equal(late.revision, revision);
    const built = (await ask("GeneratedScheduleController.saveWeek", {
      request: {
        ...WEEK,
        scheduleId: BUILT,
        revision: late.revision,
        action: "FillOpen",
        option: 1,
        days: [],
        engineNotes: null
      }
    })) as { conflict: boolean };
    assert.equal(built.conflict, true);
  });

  it("drops the engine's reasons for the cells it changes, and keeps the others", async () => {
    open();
    const why = (group: string, block: string) => [
      MONDAY,
      group,
      block,
      "full"
    ];
    const notes = (...open: unknown[]) =>
      JSON.stringify({ v: 1, open, blank: [], floor: null, cut: 0 });
    await buildNothing(
      notes(why("g00", "b0"), why("g00", "b2"), why("g01", "b0"))
    );
    assert.ok((await inputs()).engine.notes);
    await edit([{ before: [""], after: [ARCHERY] }]);
    assert.deepEqual(
      JSON.parse((await inputs()).engine.notes ?? "null"),
      JSON.parse(notes(why("g00", "b2"), why("g01", "b0")))
    );
  });

  it("puts back what a file only named, when it is undone", async () => {
    const opened = await hereIn(camp).opened();
    await camp.records.replace(
      { season: "season", program: "p2", week: "w2" },
      (now) => ({
        week: {
          ...now,
          days: opened.schedule.days.map((day, d) =>
            d === 0
              ? {
                  ...day,
                  items: [
                    ...day.items,
                    { kind: "T" as const, id: null, name: "Overnight" }
                  ],
                  rows: [",2,3,,1,", ...day.rows.slice(1)]
                }
              : day
          )
        }
      })
    );
    const gone = await edit([
      { first: 2, before: ["T:Overnight"], after: [""] }
    ]);
    assert.deepEqual(gone.conflicts, []);
    assert.equal(row(gone.schedule, 0, 0)[2], "");
    const back = await edit([
      { first: 2, before: [""], after: ["T:Overnight"], leaves: [""] }
    ]);
    assert.equal(row(back.schedule, 0, 0)[2], "T:Overnight");
  });

  it("refuses what it can't read, what is deleted and a cut placement, each in today's words", async (t) => {
    t.mock.method(console, "error", () => undefined);
    const before = await inputs();
    await edit([{ first: 2, before: ["", ""], after: [CANOE, `^${CANOE}`] }]);
    const now = await inputs();
    assert.notDeepEqual(now, before);
    for (const [changes, more, words] of [
      [[], {}, UNREADABLE],
      [[{ before: [""], after: [ARCHERY] }], { edits: [] }, UNREADABLE],
      [
        [{ before: [""], after: ["A:gone"] }],
        {},
        "That activity was not found. It may have been deleted."
      ],
      [
        [{ day: "2026-07-20", before: [""], after: [ARCHERY] }],
        {},
        "That day is not in this schedule. Reload the page."
      ],
      [
        [{ first: 3, before: [`^${CANOE}`], after: [""] }],
        {},
        "That change would cut into the cell next to it. Reload the page and try again."
      ],
      [
        [{ before: [""], after: [ARCHERY] }],
        { scheduleId: "nowhere" },
        "That schedule was not found, or you do not have access to it."
      ],
      [
        [{ before: [""], after: [ARCHERY] }],
        { rainToo: true },
        "Nothing was saved: this copy can't keep all of that yet."
      ]
    ] as const) {
      await assert.rejects(edit(changes, more), refusedWith(words), words);
    }
    const twice = { runs: [run({ before: [""], after: [ARCHERY] })] };
    await assert.rejects(
      edit([], { edits: [twice, twice] }),
      refusedWith(UNREADABLE)
    );
    await assert.rejects(
      edit([], {
        edits: [{ ...twice, rain: [{ day: MONDAY, cells: ["x"] }] }]
      }),
      refusedWith(UNREADABLE)
    );
    const [one] = twice.runs;
    await assert.rejects(
      edit([], { edits: [{ runs: [{ ...one, rainPlan: true }] }] }),
      refusedWith("Nothing was saved: this copy can't keep all of that yet.")
    );
    assert.deepEqual(await inputs(), now);
  });

  it("isn't shown as saved when the tab is full", async () => {
    let full = false;
    open(tab(() => full));
    await buildNothing();
    const before = await inputs();
    full = true;
    await assert.rejects(
      edit([{ before: [""], after: [ARCHERY] }]),
      refusedWith(
        "This browser didn't keep it. Make some room on this device, then try again."
      )
    );
    assert.deepEqual(await inputs(), before);
  });

  it("keeps its cells through a build, and a build around them is saved", async () => {
    await edit([{ before: [""], after: [ARCHERY] }]);
    const { revision } = await inputs();
    const opened = await hereIn(camp).opened();
    const built = generated(opened, 2);
    const result = (await ask("GeneratedScheduleController.saveWeek", {
      request: {
        ...WEEK,
        scheduleId: BUILT,
        revision,
        action: "FillOpen",
        option: 2,
        days: built.days.map(({ date, ...day }) => ({
          ...day,
          dateValue: date
        })),
        engineNotes: JSON.stringify(built.notes)
      }
    })) as { conflict: boolean };
    assert.equal(result.conflict, false);
    const now = await inputs();
    assert.equal(row(now, 0, 0)[0], "A:a1+");
    assert.ok(row(now, 0, 1).some((one) => one.startsWith("A:")));
  });
});

describe("Lock and Unlock", () => {
  beforeEach(async () => {
    open();
    await buildNothing();
  });

  it("reach a cell, a day, a group and a group's day, never a set time (LOCK-1.2, LOCK-1.3)", async () => {
    await edit([{ before: [""], after: [ARCHERY] }]);
    await edit([{ group: "g01", before: [""], after: [ARCHERY] }]);
    const all = { action: "Unlock", dateValue: MONDAY };
    const none = await lock(all);
    assert.equal(none.conflict, false);
    // What was changed by hand still says so: Unlock takes off a lock alone (LOCK-1.2).
    assert.deepEqual(none.schedule.days[0]?.locks.slice(0, 3), [
      "2,,,,,",
      "2,,,,,",
      ",,,,,"
    ]);
    assert.equal(none.revision, (await inputs()).revision);

    const groupsDay = await lock({ dateValue: MONDAY, groupId: "g00" });
    assert.deepEqual(row(groupsDay.schedule, 0, 0), [
      "A:a1*+",
      "A:a0*",
      "",
      "",
      LUNCH,
      ""
    ]);
    assert.equal(row(groupsDay.schedule, 0, 1)[0], "A:a1+");
    const day = await lock({ dateValue: MONDAY });
    assert.equal(row(day.schedule, 0, 1)[0], "A:a1*+");
    // One Open cell by itself is kept empty; Unlock on its group reaches it.
    const empty = await lock({
      dateValue: MONDAY,
      groupId: "g00",
      blockId: "b2"
    });
    assert.equal(row(empty.schedule, 0, 0)[2], "*");
    const group = await lock({ action: "Unlock", groupId: "g00" });
    assert.ok(row(group.schedule, 0, 0).every((one) => !one.includes("*")));
    assert.equal(row(group.schedule, 0, 1)[0], "A:a1*+");
  });

  it("change nothing on a week someone saved since, nor when they name nothing", async (t) => {
    t.mock.method(console, "error", () => undefined);
    const { revision } = await inputs();
    await edit([{ before: [""], after: [ARCHERY] }]);
    const now = await inputs();
    const beaten = await lock(
      { action: "Unlock", dateValue: MONDAY },
      { revision }
    );
    assert.deepEqual(beaten, {
      conflict: true,
      message:
        "Someone else changed this schedule since you opened it. Open it again to see their changes, then make yours."
    });
    for (const change of [
      {},
      { action: "Bolt", dateValue: MONDAY },
      { blockId: "b0" },
      { dateValue: MONDAY, blockId: "b0" },
      { dateValue: "2026-08-01" },
      { groupId: "g99" }
    ]) {
      await assert.rejects(
        lock(change),
        refusedWith(UNREADABLE),
        JSON.stringify(change)
      );
    }
    const both = { action: "Lock", dateValue: MONDAY };
    await assert.rejects(
      lock({}, { changes: [both, both] }),
      refusedWith(UNREADABLE)
    );
    assert.deepEqual(await inputs(), now);
  });
});

describe("a hand edit on Manual Build", () => {
  beforeEach(async () => {
    open();
    await ask("ManualBuildController.startBlankWeek", WEEK);
  });
  const draft = async (): Promise<View> =>
    ((await ask("ManualBuildController.getDraft", WEEK)) as { schedule: View })
      .schedule;

  it("is made with no lock, on its own draft alone, and there after a reload (LOCK-4.8)", async () => {
    const before = await draft();
    const saved = await byHand({
      first: 2,
      before: ["", ""],
      after: [CANOE, `^${CANOE}`]
    });
    assert.deepEqual(saved.conflicts, []);
    assert.deepEqual(row(saved.schedule, 0, 0), [
      "",
      "",
      CANOE,
      `^${CANOE}`,
      LUNCH,
      ""
    ]);
    open(storage);
    const now = await draft();
    assert.deepEqual(now.days, saved.schedule.days);
    assert.equal(now.revisions, saved.schedule.revisions);
    assert.equal(Number(now.revisions), Number(before.revisions) + 1);
    // Generated Schedule's week is another schedule: still not built.
    assert.equal((await inputs()).scheduleId, null);
  });

  it("puts a set time back, moves one, and is never stopped by the locks of the built week", async () => {
    await buildNothing();
    const covered = await byHand({
      first: 4,
      before: [LUNCH],
      after: [ARCHERY]
    });
    assert.equal(row(covered.schedule, 0, 0)[4], ARCHERY);
    const back = await byHand({ first: 4, before: [ARCHERY], after: [LUNCH] });
    assert.equal(row(back.schedule, 0, 0)[4], LUNCH);
  });

  it("changes nothing where the cell isn't as it was seen, or can't be made", async () => {
    await byHand({ before: [""], after: [ARCHERY] });
    const now = await draft();
    const beaten = await byHand({ before: [""], after: [CANOE] });
    assert.deepEqual(beaten.conflicts, [0]);
    assert.deepEqual(beaten.schedule.days, now.days);
    await assert.rejects(
      byHand({ first: 1, before: [""], after: ["A:gone"] }),
      refusedWith("That activity was not found. It may have been deleted.")
    );
    await assert.rejects(byHand(), refusedWith(UNREADABLE));
    assert.deepEqual(await draft(), now);
  });

  it("is only ever made on a draft, and each screen's on its own", async () => {
    await buildNothing();
    const id = await ask("ManualBuildController.saveVersion", {
      scheduleId: MANUAL,
      name: "Mine"
    });
    const change = {
      edits: [{ runs: [run({ before: [""], after: [ARCHERY] })] }]
    };
    for (const scheduleId of [id, BUILT]) {
      await assert.rejects(
        ask("ManualBuildController.saveSlots", { scheduleId, ...change }),
        refusedWith("A saved version can't be changed.")
      );
    }
    await assert.rejects(
      edit([{ before: [""], after: [ARCHERY] }], { scheduleId: MANUAL }),
      refusedWith(
        "Only this Session's Generated Schedule can be saved here. Reload the page."
      )
    );
  });
});

for (const [screen, controller, scheduleId, remove] of [
  ["Generated Schedule", "GeneratedScheduleController", BUILT, "Generated"],
  ["Manual Build", "ManualBuildController", MANUAL, "ManualBuild"]
] as const) {
  describe(`an activity added from a cell of ${screen}`, () => {
    const add = (name: unknown): Promise<Option> =>
      ask(`${controller}.addActivity`, { scheduleId, name }) as Promise<Option>;
    const takeOff = (activityId: string): Promise<boolean> =>
      ask(`AddedActivityController.removeFrom${remove}`, {
        scheduleId,
        activityId
      }) as Promise<boolean>;
    const put = (before: string, after: string): Promise<Saved> =>
      screen === "Manual Build"
        ? byHand({ before: [before], after: [after] })
        : edit([
            {
              before: [before],
              after: [after],
              seen: [before === "" ? "" : "1"],
              leaves: [after === "" ? "" : "1"]
            }
          ]);
    beforeEach(async () => {
      open();
      await buildNothing();
      await ask("ManualBuildController.startBlankWeek", WEEK);
    });

    it("starts at zero times a week, for everyone, and can be placed at once (LOCK-4.12)", async () => {
      const zoo = await add("  Zoo \n trip ");
      const { record, ...option } = zoo;
      assert.deepEqual(option, {
        id: zoo.id,
        name: "Zoo trip",
        length: 1,
        minPerWeek: 0,
        maxPerWeek: 0,
        notFor: [],
        created: true
      });
      assert.deepEqual([record.Id, record.Name], [zoo.id, "Zoo trip"]);
      const kept = await activity(zoo.id);
      assert.deepEqual(
        [
          kept?.noWeeklyMax,
          kept?.priority,
          kept?.groupsAtOnce,
          kept?.sortOrder
        ],
        [false, "Low", 1, null]
      );
      const placed = await put("", `A:${zoo.id}`);
      assert.deepEqual(placed.conflicts, []);
      assert.match(row(placed.schedule, 0, 0)[0] ?? "", /^A:/);
    });

    it("is the season's own when it has one by that name, however it is spaced or written", async () => {
      const found = await add("arts&CRAFTS");
      assert.deepEqual(
        [found.id, found.name, found.created],
        ["a2", "Arts & Crafts", false]
      );
      assert.equal(await takeOff("a2"), false);
      assert.ok(await activity("a2"));
    });

    it("needs a name, of 80 characters at most", async () => {
      for (const none of ["", "  ", undefined]) {
        await assert.rejects(add(none), refusedWith("Type a name first."));
      }
      await assert.rejects(
        add("x".repeat(81)),
        refusedWith("Keep the name to 80 characters or fewer.")
      );
      assert.equal((await add("x".repeat(80))).created, true);
    });

    it("is taken off by Undo once nothing uses it, and the week goes on from there (LOCK-5.5)", async () => {
      const { revision } = await inputs();
      const { id } = await add("swsw");
      const placed = await put("", `A:${id}`);
      assert.equal(await takeOff(id), false);
      assert.ok(await activity(id));
      assert.deepEqual((await put(`A:${id}`, "")).conflicts, []);
      assert.equal(await takeOff(id), true);
      assert.equal(await activity(id), undefined);
      assert.equal(await takeOff(id), false);
      assert.ok(placed.schedule.revisions);
      // The person's own add is no one else's change: a lock from their screen's week still holds.
      const rev = (await inputs()).revision.split(".").at(-1) ?? "";
      const seen = `${revision.split(".")[0] ?? ""}.${rev}`;
      assert.equal(
        (await lock({ dateValue: MONDAY }, { revision: seen })).conflict,
        false
      );
    });

    it("stays once a version, another cell or setup uses it, or it was changed", async () => {
      const zoo = `A:${(await add("Zoo trip")).id}`;
      await put("", zoo);
      await ask(`${controller}.saveVersion`, { scheduleId, name: "With it" });
      await put(zoo, "");
      assert.equal(await takeOff(zoo.slice(2)), false);

      const pond = (await add("Pond")).id;
      await setup({
        do: "change",
        kind: "activities",
        row: { ...(await activity(pond)), timesPerWeekMax: 1 }
      });
      assert.equal(await takeOff(pond), false);

      const maze = (await add("Maze")).id;
      await setup({
        do: "add",
        kind: "eligibilities",
        row: { id: "el-new", activity: maze, division: null, group: "g00" }
      });
      assert.equal(await takeOff(maze), false);

      const rain = (await add("Films")).id;
      await setup({
        do: "change",
        kind: "activities",
        row: { ...(await activity("a0")), rainPlan: rain }
      });
      assert.equal(await takeOff(rain), false);
      for (const id of [zoo.slice(2), pond, maze, rain]) {
        assert.ok(await activity(id));
      }
    });

    it("isn't added or taken off from a schedule that isn't this screen's draft", async () => {
      const { id } = await add("Zoo trip");
      const other = remove === "Generated" ? MANUAL : BUILT;
      await assert.rejects(
        ask(`AddedActivityController.removeFrom${remove}`, {
          scheduleId: other,
          activityId: id
        })
      );
      const had = (await camp.setup(OPEN_SEASON)).activities.length;
      await assert.rejects(
        ask(`${controller}.addActivity`, { scheduleId: other, name: "Pond" })
      );
      assert.equal((await camp.setup(OPEN_SEASON)).activities.length, had);
      assert.ok(await activity(id));
    });
  });
}
