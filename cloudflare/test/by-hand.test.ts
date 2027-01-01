/**
 * Changing a week by hand (screens/week/open-week.ts), through what a screen sees and does. Each
 * test names the protocol rule it holds (docs/engine/protocol.md). The camp is by-hand.ts's.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { refused } from "../../screens/records/failure.ts";
import type { Day, HandEdit } from "../../screens/records/records.ts";
import { DONE_UNSHOWN } from "../../screens/week/failures.ts";
import type { HandAction } from "../../screens/week/open-week.ts";
import {
  CHUGIM,
  dayOf,
  handCamp,
  MONDAY,
  NO_ANSWER,
  rowsOf,
  TUESDAY,
  type HandRecords
} from "./by-hand.ts";
import {
  opened,
  openedOn,
  unbuilt,
  until,
  type Screen
} from "./hand-screen.ts";

const cell = (
  g: number,
  b: number,
  date = MONDAY
): { date: string; group: string; timeBlock: string } => ({
  date,
  group: `g0${String(g)}`,
  timeBlock: `b${String(b)}`
});
type At = ReturnType<typeof cell>;
/** The cell(0, 0) above, as the menu says it. */
const FIRST_CELL = "Bunk 1 · Monday · Period 1";

const NAMES: Readonly<Record<string, { kind: "A" | "E"; id: string }>> = {
  Swim: { kind: "A", id: "swim" },
  Art: { kind: "A", id: "art" },
  Hike: { kind: "A", id: "hike" },
  Archery: { kind: "A", id: "archery" },
  Chugim: { kind: "E", id: CHUGIM }
};
const place = (at: At, name: string | null): HandAction => ({
  do: "place",
  at,
  item: name === null ? null : (NAMES[name] ?? null)
});
const move = (from: At, to: At): HandAction => ({ do: "move", from, to });
const undo: HandAction = { do: "undo" };
const redo: HandAction = { do: "redo" };

/** The edits sent, each as "Swim>Art" by cell, to follow a queue. */
function sentCells(records: HandRecords): string[] {
  const edits = records.sent.filter(
    (one): one is HandEdit => one.what === "handEdit"
  );
  return edits.map(({ runs }) =>
    runs
      .map((run) => `${run.before.join(",")}>${run.after.join(",")}`)
      .join(" & ")
  );
}

const cut = (row: string): string => row.slice(0, row.lastIndexOf(","));

/** A day with its last time block gone. */
function withoutLast(day: Day): Day {
  return {
    ...day,
    blocks: day.blocks.slice(0, -1),
    rows: day.rows.map(cut),
    locks: day.locks.map(cut)
  };
}

/** A day with a new time block just before its last, Open for everyone. */
function withOneBeforeLast(day: Day): Day {
  const [last] = day.blocks.slice(-1);
  assert.ok(last);
  const added = (row: string): string =>
    `${cut(row)},${row.slice(cut(row).length)}`;
  return {
    ...day,
    blocks: [
      ...day.blocks.slice(0, -1),
      { ...last, id: "new", name: "New" },
      last
    ],
    rows: day.rows.map(added),
    locks: day.locks.map(added)
  };
}

/** Someone else deletes Swim from setup. */
function withoutSwim({ records }: Screen): void {
  records.changeSetup({
    activities: records.week.activities.filter(({ id }) => id !== "swim")
  });
}

describe("one change by hand", () => {
  it("a cell given an activity is shown at once, then saved as changed by hand (LOCK-1.1)", async () => {
    const screen = await opened();
    screen.records.hold();
    const done = screen.do(place(cell(0, 1), "Art"));
    assert.equal(screen.shows(0), "Swim, Art, Lunch, Hike, ^");
    assert.equal(screen.now.byHand?.unsaved, 1);
    assert.equal(
      rowsOf(screen.records.week.schedule.days[0])[0],
      "Swim, , Lunch, Hike, ^"
    );
    screen.records.letGo(true);
    await done;
    screen.is(0, "Swim, Art+, Lunch, Hike, ^");
    assert.match(screen.said ?? "", /^Placed Art · Bunk 1 · Monday · Period 2/);
    assert.deepEqual(screen.now.byHand, {
      undo: "Placed Art · Bunk 1 · Monday · Period 2",
      redo: null,
      unsaved: 0,
      question: null
    });
  });

  it("a longer activity takes its length, or as much as fits, and is marked whole (LOCK-4.1, LOCK-4.3)", async () => {
    const screen = await opened([
      "Swim, , Lunch, , ",
      "Art, , , , Swim*",
      ", , , , ",
      ", , , , "
    ]);
    await screen.do(place(cell(0, 3), "Hike"));
    screen.is(0, "Swim, , Lunch, Hike+, ^+");
    await screen.do(place(cell(1, 3), "Hike"));
    screen.is(1, "Art, , , Hike+, Swim*");
    assert.match(
      screen.said ?? "",
      /^Placed Hike · Bunk 2 · Monday · Period 4 \(1 of 2\)/
    );
    await screen.do(place(cell(0, 1), "Hike"));
    screen.is(0, "Swim, Hike+, Lunch, Hike+, ^+");
  });

  it("a damaged row, short or starting by carrying on, is Open there and can be filled", async () => {
    const screen = await opened([
      "^, , Lunch",
      ", , , , ",
      ", , , , ",
      ", , , , "
    ]);
    assert.equal(screen.shows(0), ", , Lunch, , ");
    await screen.do(place(cell(0, 0), "Art"));
    await screen.do(place(cell(0, 4), "Swim"));
    screen.is(0, "Art+, , Lunch, , Swim+");
  });

  it("over a longer activity, the whole of it goes", async () => {
    const screen = await opened();
    await screen.do(place(cell(0, 4), "Art"));
    screen.is(0, "Swim, , Lunch, Art+, ");
  });

  it("moved to an Open cell: changed by hand where it lands, its old cell Open and unmarked (LOCK-1.1)", async () => {
    const screen = await opened();
    await screen.do(move(cell(0, 3), cell(1, 3)));
    screen.is(0, "Swim, , Lunch, , ");
    screen.is(1, "Art, , Lunch, Hike+, ^+");
    assert.match(
      screen.said ?? "",
      /^Moved Hike to Bunk 2 · Monday · Period 4/
    );
    assert.equal(screen.records.sent.length, 1, "one change, never half of it");
  });

  it("moved to another day", async () => {
    const screen = await opened();
    await screen.do(move(cell(0, 0), cell(3, 2, TUESDAY)));
    screen.is(0, ", , Lunch, Hike, ^");
    screen.is(3, ", , Swim+, , ", 1);
  });

  it("moved to a filled cell: swapped, both changed by hand (LOCK-1.1)", async () => {
    const screen = await opened();
    await screen.do(move(cell(0, 0), cell(1, 0)));
    screen.is(0, "Art+, , Lunch, Hike, ^");
    screen.is(1, "Swim+, , Lunch, , ");
    assert.match(screen.said ?? "", /^Swapped Swim and Art/);
  });

  it("what can't be moved is said, and nothing is sent", async () => {
    const screen = await opened();
    for (const [action, words] of [
      [move(cell(0, 3), cell(1, 4)), "Hike doesn't fit there."],
      [move(cell(0, 3), cell(1, 0)), "Longer activities don't swap."],
      [
        move(cell(0, 0), cell(2, 0)),
        "Can’t swap with an elective or an event. Move it to an empty cell instead."
      ],
      [move(cell(0, 0), cell(0, 0, TUESDAY)), "Color War stays where it is."],
      [
        { do: "resize", at: cell(0, 3), to: cell(0, 2) },
        "Hike can't end before it starts."
      ],
      [
        { do: "resize", at: cell(0, 0), to: cell(1, 1) },
        "Swim can only change length within Bunk 1 · Monday."
      ],
      [
        { do: "resize", at: cell(0, 0), to: cell(0, 3) },
        "Swim doesn't fit there."
      ]
    ] as const) {
      await screen.do(action);
      assert.equal(screen.said, words);
      assert.equal(screen.now.said?.tone, "problem");
    }
    // An elective or a note isn't picked up; what is put back where it was changes nothing.
    await screen.do(move(cell(2, 0), cell(2, 1)));
    await screen.do(move(cell(0, 0), cell(0, 0)));
    await screen.do({ do: "takeOut", at: cell(0, 1) });
    assert.deepEqual(screen.records.sent, []);
    assert.equal(screen.now.byHand?.undo, null);
  });

  it("put back where it was, or swapped with the same: nothing changes, and that is said", async () => {
    const screen = await opened([
      "Swim, Swim, , , ",
      ...Array<string>(3).fill(", , , , ")
    ]);
    await screen.do(move(cell(0, 0), cell(0, 1)));
    assert.equal(screen.said, "Put back.");
    screen.is(0, "Swim, Swim, , , ");
    assert.deepEqual(screen.records.sent, []);
    assert.equal(screen.now.byHand?.undo, null);
  });

  it("made longer, then shorter: marked just where it is (LOCK-4.1)", async () => {
    const screen = await opened();
    await screen.do({ do: "resize", at: cell(0, 0), to: cell(0, 1) });
    screen.is(0, "Swim+, ^+, Lunch, Hike, ^");
    assert.match(
      screen.said ?? "",
      /^Swim runs 2 time blocks · Bunk 1 · Monday · Period 1/
    );
    const other = await opened();
    await other.do({ do: "resize", at: cell(0, 4), to: cell(0, 3) });
    other.is(0, "Swim, , Lunch, Hike+, ");
    assert.match(
      other.said ?? "",
      /^Hike runs 1 time block · Bunk 1 · Monday · Period 4/
    );
  });

  it("taken out: the cell is Open and unlocked (LOCK-1.1)", async () => {
    const screen = await opened();
    await screen.do({ do: "takeOut", at: cell(0, 4) });
    screen.is(0, "Swim, , Lunch, , ");
    assert.match(
      screen.said ?? "",
      /^Cleared Hike · Bunk 1 · Monday · Period 5/
    );
    await screen.do(place(cell(0, 0), null));
    screen.is(0, ", , Lunch, , ");
    assert.match(screen.said ?? "", /^Cleared Bunk 1 · Monday · Period 1/);
  });

  it("a set time moves, its old cell kept empty, and it is never locked (LOCK-1.3, LOCK-4.6, GEN-9.9)", async () => {
    const screen = await opened();
    await screen.do(move(cell(0, 2), cell(0, 1)));
    screen.is(0, "Swim, Lunch, +, Hike, ^");
    await screen.do({ do: "takeOut", at: cell(1, 2) });
    screen.is(1, "Art, , +, , ");
  });

  it("a set time covered by hand is said (LOCK-4.9, GEN-9.9)", async () => {
    const screen = await opened();
    await screen.do(place(cell(0, 2), "Art"));
    screen.is(0, "Swim, , Art+, Hike, ^");
    assert.match(
      screen.said ?? "",
      /^Placed Art · Bunk 1 · Monday · Period 3 in place of Lunch/
    );
    await screen.do(place(cell(1, 2), "Chugim"));
    assert.match(
      screen.said ?? "",
      /^Placed Chugim · Bunk 2 · Monday · Period 3 in place of Lunch/
    );
  });

  it("an activity goes to a group it isn't set up for (LOCK-4.11, GEN-9.9)", async () => {
    const screen = await opened();
    await screen.do(place(cell(1, 1), "Archery"));
    screen.is(1, "Art, Archery+, Lunch, , ");
    const words = JSON.stringify(screen.now.checks);
    assert.match(
      words,
      /Bunk 2 · Monday · Period 2 · Archery/,
      "the checks say so"
    );
    assert.match(screen.said ?? "", /Archery/);
  });

  it("the checks and what is still Open follow each change", async () => {
    const screen = await opened();
    const before = screen.placed;
    await screen.do(place(cell(0, 1), "Art"));
    assert.equal(screen.placed, before + 1);
    await screen.do(undo);
    assert.equal(screen.placed, before);
  });
});

describe("the engine's reason for a cell", () => {
  it("goes from the checks as soon as a person changes the cell, before it is saved", async () => {
    const camp = handCamp();
    const { schedule } = camp;
    assert.ok(schedule.notes);
    const screen = await opened(undefined, {
      schedule: {
        ...schedule,
        notes: {
          ...schedule.notes,
          open: [[MONDAY, "g00", "b1", "searched"]]
        }
      }
    });
    const why = (): string[] =>
      (screen.now.checks?.sections ?? [])
        .flatMap(({ lines }) => lines.map(({ words }) => words))
        .filter((line) => line.startsWith("Bunk 1 · Monday · Period 2"));
    assert.deepEqual(why(), [
      "Bunk 1 · Monday · Period 2: Everything that fits this day is already placed"
    ]);
    screen.records.hold();
    void screen.do(place(cell(0, 1), "Art"));
    const last = screen.do(undo);
    assert.equal(screen.shows(0), "Swim, , Lunch, Hike, ^", "Open again");
    await until(() => why().length === 0);
    assert.equal(screen.now.byHand?.unsaved, 2);
    screen.records.letGo(true);
    await last;
  });
});

describe("a week two people built the same", () => {
  const generate = async (screen: Screen): Promise<void> => {
    assert.deepEqual(screen.now.can, ["generate"]);
    await screen.generate();
  };
  const anotherLocks = async (records: HandRecords): Promise<void> => {
    const other = await openedOn(records);
    const [choice] = other.offers(cell(0, 0))?.locks ?? [];
    assert.ok(choice);
    await other.do({ do: "lock", choice });
  };

  it("a lock put on it before the second Generate is shown, and stays (LOCK-4.4)", async () => {
    const mine = await unbuilt();
    const { records } = mine;
    const other = await openedOn(records);
    await generate(other);
    await anotherLocks(records);
    await generate(mine);
    assert.match(mine.said ?? "", /^Week 1 generated\. \d+ of \d+ placed\.$/);
    assert.match(mine.shows(0), /^[^,]+\*, /, "their lock is on the screen");
    assert.equal(mine.now.busy, null);
    await mine.do(place(cell(1, 0), null));
    assert.equal(records.sent.at(-1)?.seen, "1.3", "from the week with it");
  });

  it("Save Again after no answer shows a lock put on it since (CORE-6.26)", async () => {
    const mine = await unbuilt();
    const { records } = mine;
    records.next.push("reply lost");
    await generate(mine);
    await anotherLocks(records);
    await mine.saveAgain();
    assert.match(mine.shows(0), /^[^,]+\*, /);
  });

  it("saved, but it can't be read again: says it was done, and only Reload is left (CORE-6.25)", async () => {
    const mine = await unbuilt();
    const { records } = mine;
    records.next.push("reply lost");
    await generate(mine);
    records.unreadable = true;
    await mine.saveAgain();
    assert.deepEqual(mine.can, ["reload"]);
    assert.equal(mine.said, DONE_UNSHOWN, "CORE-6.25");
    records.unreadable = false;
    await mine.reload();
    assert.notEqual(mine.now.byHand, null);
  });
});

describe("cells joined across groups", () => {
  it("an elective set is changed in all the groups it is drawn over", async () => {
    const screen = await opened();
    await screen.do(place(cell(3, 0), "Art"));
    screen.is(3, "Art+, , Lunch, , ");
    screen.is(2, "Chugim (2), , Lunch, , ");
    const other = await opened();
    await other.do(place(cell(2, 0), null));
    other.is(2, ", , Lunch, , ");
    other.is(3, ", , Lunch, , ");
    assert.match(
      other.said ?? "",
      /^Cleared Chugim \(2\) · Bunk 3 to Bunk 4 · Monday · Period 1/
    );
    assert.equal(other.records.sent.length, 1);
    await other.do(undo);
    other.is(2, "Chugim (2), , Lunch, , ");
    other.is(3, "Chugim (2), , Lunch, , ");
  });

  it("one that runs longer is drawn apart, and stays", async () => {
    const screen = await opened([
      ", , , , ",
      ", , , , ",
      "Chugim, , , , ",
      "Chugim, ^, , , "
    ]);
    await screen.do(place(cell(2, 0), null));
    screen.is(2, ", , , , ");
    screen.is(3, "Chugim (2), ^, , , ");
  });

  it("one with a lock is drawn apart, and stays (LOCK-4.1)", async () => {
    const screen = await opened([
      ", , , , ",
      ", , , , ",
      "Chugim, , , , ",
      "Chugim*, , , , "
    ]);
    await screen.do(place(cell(2, 0), null));
    screen.is(2, ", , , , ");
    screen.is(3, "Chugim (2)*, , , , ");
  });
});

describe("locked cells", () => {
  const LOCKED = [
    "Swim*, , Lunch, Hike*, ^*",
    "Art, *, Lunch, , ",
    ", , , , ",
    ", , , , "
  ];

  it("nothing changes one until it is unlocked (LOCK-4.1, LOCK-4.3, LOCK-4.13)", async () => {
    const screen = await opened(LOCKED);
    for (const [action, where] of [
      [place(cell(0, 0), "Art"), "Bunk 1 · Monday · Period 1"],
      [place(cell(0, 0), null), "Bunk 1 · Monday · Period 1"],
      [place(cell(0, 4), "Art"), "Bunk 1 · Monday · Period 4"],
      [{ do: "takeOut", at: cell(0, 4) }, "Bunk 1 · Monday · Period 4"],
      [
        { do: "resize", at: cell(0, 4), to: cell(0, 3) },
        "Bunk 1 · Monday · Period 4"
      ],
      [move(cell(0, 0), cell(1, 0)), "Bunk 1 · Monday · Period 1"],
      [move(cell(1, 0), cell(0, 0)), "Bunk 2 · Monday · Period 1"],
      [move(cell(1, 0), cell(1, 1)), "Bunk 2 · Monday · Period 2"],
      [place(cell(1, 1), "Swim"), "Bunk 2 · Monday · Period 2"]
    ] as const) {
      await screen.do(action);
      assert.match(screen.said ?? "", /^Locked: /, where);
      assert.equal(screen.now.said?.tone, "problem");
    }
    assert.deepEqual(screen.records.sent, []);
    await screen.do(place(cell(0, 4), "Art"));
    assert.equal(screen.said, "Locked: Bunk 1 · Monday · Period 4");
    await screen.lock(cell(0, 4), "Unlock Bunk 1 · Monday · Period 5");
    screen.is(0, "Swim*, , Lunch, Hike, ^");
    await screen.do(place(cell(0, 4), "Art"));
    screen.is(0, "Swim*, , Lunch, Art+, ");
  });

  it("a lock on any of its time blocks keeps the whole of a longer one (LOCK-4.1)", async () => {
    const screen = await opened([
      "Hike, ^*, , , ",
      ...Array<string>(3).fill(", , , , ")
    ]);
    await screen.do(place(cell(0, 0), "Art"));
    assert.equal(screen.said, "Locked: Bunk 1 · Monday · Period 1");
    assert.equal(screen.offers(cell(0, 0))?.locked, true);
    assert.deepEqual(screen.records.sent, []);
  });

  it("where a group is away, a lock left there can be taken off and none is made (LOCK-6.2)", async () => {
    const { groups } = handCamp();
    const screen = await opened(
      [", *, , , ", ...Array<string>(3).fill(", , , , ")],
      {
        groups: groups.map((one) =>
          one.id === "g00" ? { ...one, availability: "AfternoonOnly" } : one
        )
      }
    );
    const ofCell = (b: number): string[] =>
      (screen.offers(cell(0, b))?.locks ?? [])
        .filter(({ scope }) => scope === "cell")
        .map(({ label }) => label);
    assert.deepEqual(ofCell(0), []);
    assert.deepEqual(ofCell(1), ["Unlock Bunk 1 · Monday · Period 2"]);
    assert.deepEqual(ofCell(4), ["Lock Bunk 1 · Monday · Period 5"]);
  });

  it("a cell, a group's day, a group or a day is locked and unlocked (LOCK-1.2, LOCK-1.3)", async () => {
    const screen = await opened();
    await screen.lock(cell(0, 1), "Lock Bunk 1 · Monday · Period 2");
    screen.is(0, "Swim, *, Lunch, Hike, ^");
    assert.equal(screen.said, "Locked Bunk 1, Monday, Period 2.");
    await screen.lock(cell(0, 0), "Lock Bunk 1 · Monday");
    screen.is(0, "Swim*, *, Lunch, Hike*, ^*");
    await screen.lock(cell(0, 0), "Lock Monday");
    screen.is(1, "Art*, , Lunch, , ");
    screen.is(3, "Chugim (2)*, , Lunch, , ");
    await screen.lock(cell(0, 0), "Unlock Bunk 1");
    screen.is(0, "Swim, , Lunch, Hike, ^");
    screen.is(1, "Art*, , Lunch, , ");
    assert.equal(screen.said, "Unlocked Bunk 1.");
  });

  it("only a lock that would change something is offered, and never one on a set time (LOCK-1.3)", async () => {
    const screen = await opened(LOCKED);
    const labels = (at: At): string[] =>
      (screen.offers(at)?.locks ?? []).map(({ label }) => label);
    // Bunk 1 has nothing left to lock; an Open cell isn't something a day's Lock reaches.
    assert.deepEqual(labels(cell(0, 0)), [
      "Unlock Bunk 1 · Monday · Period 1",
      "Lock Monday",
      "Unlock Monday",
      "Lock Bunk 1",
      "Unlock Bunk 1",
      "Unlock Bunk 1 · Monday"
    ]);
    assert.deepEqual(labels(cell(1, 1)).slice(0, 1), [
      "Unlock Bunk 2 · Monday · Period 2"
    ]);
    // Lunch itself can't be locked; the choices about its day are still there.
    assert.deepEqual(labels(cell(0, 2)), labels(cell(0, 0)).slice(1));
  });

  it("clearing one kept empty says it is locked (LOCK-1.2)", async () => {
    const screen = await opened(LOCKED);
    await screen.do(place(cell(1, 1), null));
    assert.equal(screen.said, "Locked: Bunk 2 · Monday · Period 2");
  });

  it("a set time doesn't move onto a locked cell", async () => {
    const screen = await opened(LOCKED);
    await screen.do(move(cell(1, 2), cell(1, 1)));
    assert.equal(screen.said, "Locked: Bunk 2 · Monday · Period 2");
  });
});

/** Someone else makes a group's Monday this. */
const theirs = (g: number, row: string) => (days: readonly Day[]) =>
  days.map((day, d) => (d === 0 ? dayOf(day, rowsOf(day).with(g, row)) : day));

describe("Undo and Redo", () => {
  const bare = Array<string>(3).fill(", , , , ");
  it("take back and make again the change and its marks (LOCK-5.2)", async () => {
    const screen = await opened();
    await screen.do(move(cell(0, 3), cell(1, 3)));
    await screen.do(undo);
    screen.is(0, "Swim, , Lunch, Hike, ^");
    screen.is(1, "Art, , Lunch, , ");
    assert.match(
      screen.said ?? "",
      /^Undone: Moved Hike to Bunk 2 · Monday · Period 4/
    );
    assert.equal(screen.now.byHand?.undo, null);
    assert.equal(
      screen.now.byHand.redo,
      "Moved Hike to Bunk 2 · Monday · Period 4"
    );
    await screen.do(redo);
    screen.is(0, "Swim, , Lunch, , ");
    screen.is(1, "Art, , Lunch, Hike+, ^+");
    assert.match(screen.said ?? "", /^Redone: /);
    await screen.do(undo);
    await screen.do(place(cell(2, 1), "Art"));
    assert.equal(
      screen.now.byHand.redo,
      null,
      "a new change ends what could be redone"
    );
  });

  it("a lock the person chose since is left as they chose it (LOCK-5.2)", async () => {
    const screen = await opened();
    await screen.do(place(cell(0, 1), "Art"));
    await screen.lock(cell(0, 1), "Lock Bunk 1 · Monday · Period 2");
    await screen.lock(cell(0, 1), "Unlock Bunk 1 · Monday · Period 2");
    screen.is(0, "Swim, Art+, Lunch, Hike, ^");
    await screen.lock(cell(0, 1), "Lock Bunk 1 · Monday · Period 2");
    screen.is(0, "Swim, Art*+, Lunch, Hike, ^");
    await screen.do(undo);
    screen.is(0, "Swim, *, Lunch, Hike, ^");
    // The same while the locks are still on their way.
    const quick = await opened();
    await quick.do(place(cell(0, 1), "Art"));
    quick.records.hold();
    void quick.lock(cell(0, 1), "Lock Bunk 1 · Monday · Period 2");
    const last = quick.do(undo);
    quick.records.letGo(true);
    await last;
    quick.is(0, "Swim, *, Lunch, Hike, ^");
  });

  it("leave a cell changed by hand as it was, whatever lock the person chose since (LOCK-5.2)", async () => {
    const screen = await opened(["Swim+, , , , ", ...bare]);
    await screen.do(place(cell(0, 0), "Art"));
    assert.equal(screen.shows(0), "Art, , , , ", "no padlock");
    await screen.do(undo);
    screen.is(0, "Swim+, , , , ");
    await screen.do(place(cell(0, 0), null));
    screen.is(0, ", , , , ");
    await screen.lock(cell(0, 0), `Lock ${FIRST_CELL}`);
    await screen.do(undo);
    screen.is(0, "Swim*+, , , , ");
  });

  it("an Undo puts back a mark someone else's change by hand left under the change, seen or not (LOCK-5.2)", async () => {
    // The same activity, then a cell they emptied by hand: nothing to ask, so the save tells of it.
    for (const [was, now] of [
      ["Swim, , , , ", "Swim+, , , , "],
      [", , , , ", "+, , , , "]
    ] as const) {
      for (const isWaiting of [false, true]) {
        const screen = await opened([was, ...bare]);
        screen.records.byAnother(theirs(0, now));
        screen.records.hold();
        const placed = screen.do(place(cell(0, 0), "Art"));
        const undone = isWaiting ? screen.do(undo) : null;
        screen.records.letGo(true);
        await placed;
        await (undone ?? screen.do(undo));
        screen.is(0, now);
        assert.equal(screen.now.byHand?.question, null);
        await screen.do(redo);
        screen.is(0, "Art+, , , , ");
      }
    }
  });

  it("is made at once over the same cell someone else only changed by hand: nothing locked, nothing asked", async () => {
    const screen = await opened(["Swim, , , , ", ...bare]);
    await screen.do(place(cell(0, 0), null));
    screen.records.byAnother(theirs(0, "+, , , , "));
    const before = screen.records.sent.length;
    await screen.do(undo);
    screen.is(0, "Swim+, , , , ");
    assert.equal(screen.records.sent.length - before, 2, "sent once more");
    assert.equal(screen.now.byHand?.question, null);
  });

  it("a cell someone else changed by hand is asked about, not called locked (LOCK-4.4)", async () => {
    const screen = await opened(["Swim, , , , ", ...bare]);
    screen.records.byAnother(theirs(0, "Swim+, Art+, , , "));
    await screen.do(place(cell(0, 0), "Hike"));
    assert.deepEqual(
      screen.now.byHand?.question?.rows.map(({ where }) => where),
      ["Bunk 1 · Monday · Period 2"]
    );
  });

  it("an Undo passes a lock put on the change's own cells since", async () => {
    const screen = await opened();
    await screen.do(place(cell(0, 0), null));
    await screen.lock(cell(0, 0), `Lock ${FIRST_CELL}`);
    await screen.do(undo);
    screen.is(0, "Swim*, , Lunch, Hike, ^");
  });

  it("keeps the last 50 changes", async () => {
    const screen = await opened();
    for (let i = 0; i < 26; i += 1) {
      await screen.do(place(cell(0, 1), "Art"));
      await screen.do(place(cell(0, 1), null));
    }
    let taken = 0;
    while (screen.now.byHand?.undo) {
      await screen.do(undo);
      taken += 1;
    }
    assert.equal(taken, 50);
  });

  it("one whose cell has left the week is said, and gone from Undo", async () => {
    const screen = await opened();
    await screen.do(place(cell(0, 4, TUESDAY), "Art"));
    await screen.do(place(cell(0, 1), "Art"));
    screen.records.byAnother((days) =>
      days.map((day, d) => (d === 1 ? withoutLast(day) : day))
    );
    // Seen once something is saved: the answer says the week isn't the one that was read.
    await screen.do(undo);
    await screen.do(undo);
    assert.equal(
      screen.said,
      "Can't undo Placed Art · Bunk 1 · Tuesday · Period 5: the week has changed."
    );
    assert.equal(screen.now.byHand?.undo, null);
    assert.equal(
      screen.now.byHand.redo,
      "Placed Art · Bunk 1 · Monday · Period 2"
    );
  });

  it("puts back a set time, and a thing noted by its name alone, no day lists any more (LOCK-5.2)", async () => {
    for (const setTime of ["Flag", "Lunch"]) {
      const screen = await opened([
        `${setTime}, , , , `,
        ", , , , ",
        ", , , , ",
        ", , , , "
      ]);
      await screen.do(place(cell(0, 0), "Art"));
      await screen.do(place(cell(0, 0, TUESDAY), "Swim"));
      screen.is(0, "Swim+, , , , ", 1);
      await screen.do(undo);
      screen.is(0, "Color War, , , , ", 1);
      await screen.do(undo);
      screen.is(0, `${setTime}, , , , `);
    }
  });
});

describe("changes made faster than they save", () => {
  it("two quick ones to one cell are both sent, in order", async () => {
    const screen = await opened();
    screen.records.hold();
    void screen.do(place(cell(0, 0), "Art"));
    const last = screen.do(place(cell(0, 0), "Hike"));
    assert.equal(screen.said, null, "the first locked nothing");
    assert.equal(screen.shows(0), "Hike, ^, Lunch, Hike, ^");
    assert.equal(screen.now.byHand?.unsaved, 2);
    screen.records.letGo(true);
    await last;
    screen.is(0, "Hike+, ^+, Lunch, Hike, ^");
    assert.deepEqual(sentCells(screen.records), [
      "A:swim>A:art",
      "A:art,>A:hike,^A:hike"
    ]);
  });

  it("one made while another saves waits for it, and starts from what it left", async () => {
    const screen = await opened();
    screen.records.hold();
    void screen.do(place(cell(0, 1), "Art"));
    const last = screen.do(place(cell(1, 1), "Swim"));
    await until(() => screen.records.sent.length > 0);
    assert.equal(screen.records.sent.length, 1);
    screen.records.letGo();
    await until(() => screen.records.sent.length > 1);
    assert.equal(screen.records.sent[1]?.seen, screen.records.seen);
    screen.records.letGo(true);
    await last;
    screen.is(0, "Swim, Art+, Lunch, Hike, ^");
    screen.is(1, "Art, Swim+, Lunch, , ");
  });

  it("Undo while the change is on its way, then Redo (LOCK-5.2)", async () => {
    const screen = await opened();
    screen.records.hold();
    void screen.do(place(cell(0, 0), "Art"));
    void screen.do(undo);
    assert.equal(screen.shows(0), "Swim, , Lunch, Hike, ^");
    const last = screen.do(redo);
    assert.equal(screen.shows(0), "Art, , Lunch, Hike, ^");
    screen.records.letGo(true);
    await last;
    screen.is(0, "Art+, , Lunch, Hike, ^");
    assert.equal(screen.records.sent.length, 3);
  });

  it("a lock waits its turn with the changes", async () => {
    const screen = await opened();
    screen.records.hold();
    void screen.do(place(cell(0, 1), "Art"));
    const last = screen.lock(cell(0, 1), "Lock Bunk 1 · Monday · Period 2");
    void screen.do(place(cell(0, 1), "Swim"));
    assert.equal(screen.said, "Locked: Bunk 1 · Monday · Period 2");
    screen.records.letGo(true);
    await last;
    screen.is(0, "Swim, Art*+, Lunch, Hike, ^");
  });

  it("one refused in the middle: the rest are not sent, all of it is said, and the week is as saved (CORE-6.25)", async () => {
    const screen = await opened();
    screen.records.hold();
    screen.records.next.push(null, refused("notSetUp", { activity: "swim" }));
    void screen.do(place(cell(0, 1), "Art"));
    void screen.do(place(cell(1, 1), "Swim"));
    void screen.do(place(cell(2, 1), "Art"));
    const last = screen.do(place(cell(3, 1), "Art"));
    screen.records.letGo(true);
    await last;
    screen.is(0, "Swim, Art+, Lunch, Hike, ^");
    screen.is(1, "Art, , Lunch, , ");
    screen.is(2, "Chugim (2), , Lunch, , ");
    assert.equal(screen.records.sent.length, 2);
    assert.match(
      screen.said ?? "",
      /^Your change wasn't saved: Placed Swim · Bunk 2 · Monday · Period 2\. .* 2 more changes after it weren't sent\.$/
    );
    assert.equal(
      screen.now.byHand?.undo,
      null,
      "what is saved isn't known well enough to undo"
    );
    await screen.do(place(cell(2, 1), "Art"));
    screen.is(2, "Chugim (2), Art+, Lunch, , ");
  });

  it("no answer: can't tell, and the week is read again (CORE-6.26)", async () => {
    for (const [wrong, after] of [
      ["reply lost", "Swim, Art+, Lunch, Hike, ^"],
      [{ failure: { kind: "noAnswer" } }, "Swim, , Lunch, Hike, ^"]
    ] as const) {
      const screen = await opened();
      screen.records.next.push(wrong);
      await screen.do(place(cell(0, 1), "Art"));
      screen.is(0, after);
      assert.equal(
        screen.said,
        "Shoresh can't tell whether placing Art for Bunk 1, Monday, Period 2 was saved. The week is read again: check it before making the change again."
      );
    }
  });

  it("nothing can be read either: it says so, and only Reload is left", async () => {
    const screen = await opened();
    screen.records.next.push({ failure: { kind: "noAnswer" } });
    screen.records.unreadable = true;
    await screen.do(place(cell(0, 1), "Art"));
    assert.equal(screen.now.byHand, null);
    assert.deepEqual(screen.now.can, ["reload"]);
    assert.equal(screen.offers(cell(0, 1)), null);
    const { length } = screen.records.sent;
    await screen.do(place(cell(0, 1), "Swim"));
    assert.equal(screen.records.sent.length, length);
    screen.records.unreadable = false;
    await screen.reload();
    screen.is(0, "Swim, , Lunch, Hike, ^");
    await screen.do(move(cell(0, 0), cell(0, 0)));
    assert.equal(screen.said, "Put back.", "the old problem is gone");
  });

  it("a change made while the week is read again after a failure isn't lost", async () => {
    const screen = await opened();
    const { records } = screen;
    const read = records.read.bind(records);
    let isMade = false;
    let second: Promise<void> | undefined;
    records.next.push(refused("notSetUp", { activity: "art" }));
    records.read = () => {
      if (!isMade) {
        isMade = true;
        second = screen.do(place(cell(1, 1), "Swim"));
      }
      return read();
    };
    await screen.do(place(cell(0, 1), "Art"));
    await second;
    screen.is(0, "Swim, , Lunch, Hike, ^");
    screen.is(1, "Art, Swim+, Lunch, , ");
    assert.match(screen.said ?? "", /^Your change wasn't saved: Placed Art/);
  });

  it("Reload waits for a change on its way, so it is never shown without it", async () => {
    const screen = await opened();
    const { records } = screen;
    const read = records.read.bind(records);
    let second: Promise<void> | undefined;
    records.next.push(NO_ANSWER);
    records.read = () => {
      records.hold();
      second = screen.do(place(cell(1, 1), "Swim"));
      return Promise.resolve(NO_ANSWER);
    };
    const first = screen.do(place(cell(0, 1), "Art"));
    await until(() => screen.now.can.includes("reload"));
    // A slow read: what it answers is the week as it was when it was asked.
    const slow = Promise.withResolvers<undefined>();
    records.read = async () => {
      const reply = await read();
      await slow.promise;
      return reply;
    };
    let reads = 0;
    const counted = records.read.bind(records);
    records.read = () => {
      reads += 1;
      return counted();
    };
    const reloaded = screen.reload();
    assert.deepEqual(screen.now.can, [], "a second click does nothing");
    void screen.reload();
    records.letGo(true);
    await Promise.all([first, second]);
    assert.deepEqual(screen.now.can, [], "nor once the change is saved");
    void screen.reload();
    slow.resolve(undefined);
    await reloaded;
    assert.equal(reads, 1);
    screen.is(1, "Art, Swim+, Lunch, , ");
  });
});

describe("a save done whose answer the page can't read", () => {
  it("a change by hand: says it was done, keeps it on screen, and only Reload is offered for it (CORE-6.25)", async () => {
    const screen = await opened();
    screen.records.next.push("unshown");
    screen.records.unreadable = true;
    await screen.do(place(cell(0, 1), "Art"));
    assert.deepEqual(screen.now.said, {
      tone: "problem",
      words: DONE_UNSHOWN,
      needsFreshPage: true
    });
    assert.equal(screen.shows(0), "Swim, Art, Lunch, Hike, ^");
    assert.deepEqual(screen.now.can, ["reload"]);
    assert.equal(screen.now.byHand, null);
    assert.equal(screen.records.sent.length, 1);
  });

  it("the changes behind it are still sent, once each, and nothing is sent again (CORE-6.25)", async () => {
    const screen = await opened();
    screen.records.hold();
    screen.records.next.push("unshown", null, "unshown");
    screen.records.unreadable = true;
    void screen.do(place(cell(0, 1), "Art"));
    void screen.do(place(cell(1, 1), "Swim"));
    const last = screen.do(place(cell(2, 1), "Art"));
    screen.records.letGo(true);
    await last;
    assert.equal(screen.records.sent.length, 3);
    assert.equal(screen.said, DONE_UNSHOWN, "said once");
    assert.deepEqual(
      [0, 1, 2].map((g) => screen.shows(g)),
      [
        "Swim, Art, Lunch, Hike, ^",
        "Art, Swim, Lunch, , ",
        "Chugim (2), Art, Lunch, , "
      ]
    );
    screen.records.unreadable = false;
    await screen.reload();
    screen.is(0, "Swim, Art+, Lunch, Hike, ^");
    screen.is(1, "Art, Swim+, Lunch, , ");
    screen.is(2, "Chugim (2), Art+, Lunch, , ");
  });

  it("a Lock waiting behind it, on a week that can't be read, isn't sent, and nobody else is blamed (CORE-6.25)", async () => {
    const screen = await opened();
    screen.records.hold();
    screen.records.next.push("unshown");
    screen.records.unreadable = true;
    void screen.do(place(cell(0, 1), "Art"));
    const last = screen.lock(cell(0, 1), "Lock Bunk 1 · Monday · Period 2");
    screen.records.letGo(true);
    await last;
    assert.equal(screen.records.sent.length, 1);
    assert.equal(
      screen.said,
      `${DONE_UNSHOWN} Bunk 1 · Monday · Period 2 wasn't locked: the week couldn't be read again. Reload the page and try again.`
    );
  });

  const SWIM_BUNK_2 = "Placed Swim · Bunk 2 · Monday · Period 2";

  for (const whose of ["ours", "already made by someone else"]) {
    it(`Undo doesn't offer a change so answered, ${whose}, nor an earlier one on its cell (CORE-6.25, LOCK-5.2)`, async () => {
      const screen = await opened();
      await screen.do(place(cell(0, 1), "Art"));
      await screen.do(place(cell(1, 1), "Swim"));
      if (whose !== "ours") {
        screen.records.byAnother((days) =>
          days.map((day, d) =>
            d === 0
              ? dayOf(day, [
                  "Swim, Archery+, Lunch, Hike, ^",
                  "Art, Swim+, Lunch, , ",
                  "Chugim, , Lunch, , ",
                  "Chugim, , Lunch, , "
                ])
              : day
          )
        );
      }
      screen.records.next.push("unshown");
      await screen.do(place(cell(0, 1), "Archery"));
      assert.equal(screen.said, DONE_UNSHOWN);
      assert.equal(screen.now.byHand?.undo, SWIM_BUNK_2);
      await screen.do(undo);
      assert.equal(screen.now.byHand.undo, null);
      screen.is(0, "Swim, Archery+, Lunch, Hike, ^");
      screen.is(1, "Art, , Lunch, , ");
    });
  }

  it("an earlier step on other cells stays undoable, even one before a step that isn't (LOCK-5.2)", async () => {
    const screen = await opened();
    await screen.do(place(cell(1, 1), "Swim"));
    await screen.do(place(cell(0, 1), "Art"));
    screen.records.next.push("unshown");
    await screen.do(place(cell(0, 1), "Archery"));
    assert.equal(screen.now.byHand?.undo, SWIM_BUNK_2);
    await screen.do(undo);
    assert.equal(screen.now.byHand.undo, null);
    screen.is(0, "Swim, Archery+, Lunch, Hike, ^");
    screen.is(1, "Art, , Lunch, , ");
  });

  it("a step that reaches its cell only through another that does isn't undoable (LOCK-5.2)", async () => {
    const screen = await opened();
    await screen.do(place(cell(2, 1), "Art"));
    await screen.do(place(cell(1, 1), "Swim"));
    await screen.do(move(cell(1, 1), cell(0, 1)));
    screen.records.next.push("unshown");
    await screen.do(place(cell(0, 1), "Art"));
    assert.equal(
      screen.now.byHand?.undo,
      "Placed Art · Bunk 3 · Monday · Period 2"
    );
    await screen.do(undo);
    assert.equal(screen.now.byHand.undo, null);
  });

  it("an edit behind it that the week can't be read for is refused without blaming anyone (CORE-6.25)", async () => {
    const screen = await opened();
    screen.records.hold();
    screen.records.next.push("unshown");
    screen.records.unreadable = true;
    void screen.do(place(cell(0, 1), "Art"));
    void screen.do(undo);
    const last = screen.do(place(cell(0, 1), "Archery"));
    screen.records.letGo(true);
    await last;
    assert.equal(screen.records.sent.length, 2);
    assert.equal(
      screen.said,
      `${DONE_UNSHOWN} Undo wasn't made. Your change wasn't saved: Placed Archery · Bunk 1 · Monday · Period 2. Shoresh can't tell what the week holds now. Reload the page and try again.`
    );
    assert.deepEqual(screen.can, ["reload"]);
  });

  it("an edit behind a dropped Undo, refused on the week as read, is not asked about as another's (CORE-6.25)", async () => {
    const screen = await opened();
    screen.records.hold();
    screen.records.next.push("unshown");
    void screen.do(place(cell(0, 1), "Art"));
    void screen.do(undo);
    const last = screen.do(place(cell(0, 1), "Archery"));
    screen.records.letGo(true);
    await last;
    assert.equal(screen.records.sent.length, 2);
    assert.equal(screen.now.byHand?.question, null);
    assert.equal(
      screen.said,
      `${DONE_UNSHOWN} Undo wasn't made. Your change wasn't made: Placed Archery · Bunk 1 · Monday · Period 2. The week is shown as it is now.`
    );
    assert.equal(screen.shows(0), "Swim, Art, Lunch, Hike, ^");
    assert.deepEqual(screen.can, ["reload"]);
  });

  for (const when of ["before", "after"]) {
    it(`what was moved on from its cell carries it: an edit of where it went, made ${when} the Undo was dropped, asks nobody either (CORE-6.25)`, async () => {
      const screen = await opened();
      screen.records.hold();
      screen.records.next.push("unshown");
      void screen.do(place(cell(0, 1), "Art"));
      void screen.do(undo);
      void screen.do(place(cell(0, 1), "Swim"));
      void screen.do(move(cell(0, 1), cell(1, 1)));
      if (when === "after") {
        screen.records.letGo();
        await until(() => screen.records.sent.length === 2);
      }
      const last = screen.do(place(cell(1, 1), "Art"));
      screen.records.letGo(true);
      await last;
      assert.equal(screen.records.sent.length, 4);
      assert.equal(screen.now.byHand?.question, null);
      assert.equal(screen.said?.split("Your change wasn't made:").length, 4);
      assert.equal(screen.shows(1), "Art, , Lunch, , ");
    });
  }

  it("an edit made while the week is read again over a refused one carries it, and asks nobody (CORE-6.25)", async () => {
    const screen = await opened();
    const { records } = screen;
    const read = records.read.bind(records);
    let reads = 0;
    let during: Promise<void> | undefined;
    records.read = () => {
      reads += 1;
      // The second is the one that follows the refusal: the refused value is still on the screen.
      if (reads === 2) {
        during = screen.do(place(cell(0, 1), "Archery"));
      }
      return read();
    };
    records.hold();
    records.next.push("unshown");
    void screen.do(place(cell(0, 1), "Art"));
    void screen.do(undo);
    const last = screen.do(place(cell(0, 1), "Swim"));
    records.letGo(true);
    await last;
    await during;
    assert.equal(records.sent.length, 3);
    assert.equal(screen.now.byHand?.question, null);
    assert.equal(screen.said?.split("Your change wasn't made:").length, 3);
    assert.equal(screen.shows(0), "Swim, Art, Lunch, Hike, ^");
  });

  it("an Undo or a Redo of it waiting behind it isn't sent, and that is said (CORE-6.25, LOCK-5.2)", async () => {
    const screen = await opened();
    screen.records.hold();
    screen.records.next.push("unshown");
    screen.records.unreadable = true;
    void screen.do(place(cell(0, 1), "Art"));
    const last = screen.do(undo);
    screen.records.letGo(true);
    await last;
    assert.equal(screen.records.sent.length, 1);
    assert.equal(screen.said, `${DONE_UNSHOWN} Undo wasn't made.`);
    assert.equal(screen.shows(0), "Swim, Art, Lunch, Hike, ^");
  });

  it("a Redo so answered isn't offered for Undo (CORE-6.25, LOCK-5.2)", async () => {
    const screen = await opened();
    await screen.do(place(cell(0, 1), "Art"));
    await screen.do(undo);
    screen.records.next.push("unshown");
    await screen.do(redo);
    assert.equal(screen.now.byHand?.undo, null);
    assert.equal(screen.now.byHand.redo, null);
    screen.is(0, "Swim, Art+, Lunch, Hike, ^");
  });

  it("Reload isn't offered until the changes behind it are sent: it loads the page again (CORE-6.25)", async () => {
    const screen = await opened();
    screen.records.hold();
    screen.records.next.push("unshown");
    screen.records.unreadable = true;
    void screen.do(place(cell(0, 1), "Art"));
    const last = screen.do(place(cell(1, 1), "Swim"));
    screen.records.letGo();
    await until(() => screen.records.sent.length === 2);
    assert.equal(screen.said, DONE_UNSHOWN);
    assert.deepEqual(screen.can, []);
    screen.records.letGo(true);
    await last;
    assert.deepEqual(screen.can, ["reload"]);
  });

  it("a Redo that wasn't made is still said when Use yours is so answered (CORE-6.25, LOCK-5.2)", async () => {
    const screen = await opened();
    screen.records.byAnother((days) =>
      days.map((day, d) =>
        d === 0
          ? dayOf(day, [
              "Swim, Swim, Lunch, Hike, ^",
              "Art, , Lunch, , ",
              "Chugim, , Lunch, , ",
              "Chugim, , Lunch, , "
            ])
          : day
      )
    );
    screen.records.hold();
    void screen.do(place(cell(0, 1), "Art"));
    void screen.do(undo);
    void screen.do(redo);
    screen.records.letGo();
    await until(() => screen.now.byHand?.question != null);
    screen.records.next.push("unshown");
    const answered = screen.do({ do: "useYours" });
    screen.records.letGo(true);
    await answered;
    assert.equal(screen.said, `${DONE_UNSHOWN} Redo wasn't made.`);
  });

  it("Use yours so answered is saved, not asked or sent again (CORE-6.25)", async () => {
    const screen = await opened();
    screen.records.byAnother((days) =>
      days.map((day, d) =>
        d === 0
          ? dayOf(day, [
              "Swim, Swim, Lunch, Hike, ^",
              "Art, , Lunch, , ",
              "Chugim, , Lunch, , ",
              "Chugim, , Lunch, , "
            ])
          : day
      )
    );
    await screen.do(place(cell(0, 1), "Art"));
    assert.notEqual(screen.now.byHand?.question, null);
    screen.records.next.push("unshown");
    await screen.do({ do: "useYours" });
    assert.equal(screen.records.sent.length, 2);
    assert.equal(screen.said, DONE_UNSHOWN);
    assert.equal(screen.now.byHand?.question, null);
    screen.is(0, "Swim, Art+, Lunch, Hike, ^");
  });

  it("a change answered as read, but the week can't be: says it was done (CORE-6.25)", async () => {
    const screen = await opened();
    screen.records.byAnother((days) => [...days]);
    screen.records.unreadable = true;
    await screen.do(place(cell(0, 1), "Art"));
    assert.equal(screen.said, DONE_UNSHOWN);
    assert.deepEqual(screen.now.can, ["reload"]);
  });

  it("a built week: says it was done, keeps it on screen, and offers no Save Again (CORE-6.25)", async () => {
    const screen = await unbuilt();
    screen.records.next.push("unshown");
    await screen.generate();
    assert.deepEqual(screen.now.said, {
      tone: "problem",
      words: DONE_UNSHOWN,
      needsFreshPage: true
    });
    assert.equal(screen.now.isBuilt, true);
    assert.notEqual(screen.placed, 0);
    assert.deepEqual(screen.can, ["reload"]);
    await screen.saveAgain();
    await screen.generate();
    assert.equal(screen.records.sent.length, 1);
  });
});

describe("someone else changed the week since", () => {
  it("elsewhere: the change is made, and theirs is shown", async () => {
    const screen = await opened();
    screen.records.byAnother(theirs(1, "Swim, , Lunch, , "));
    await screen.do(place(cell(0, 1), "Art"));
    screen.is(0, "Swim, Art+, Lunch, Hike, ^");
    screen.is(1, "Swim, , Lunch, , ");
  });

  it("in its cell: keep theirs, or use yours (LOCK-4.4)", async () => {
    for (const [answer, row, sent] of [
      ["keepTheirs", "Swim, Swim, Lunch, Hike, ^", 1],
      ["useYours", "Swim, Art+, Lunch, Hike, ^", 2]
    ] as const) {
      const screen = await opened();
      screen.records.byAnother(theirs(0, "Swim, Swim, Lunch, Hike, ^"));
      await screen.do(place(cell(0, 1), "Art"));
      assert.deepEqual(screen.now.byHand?.question, {
        words: "Bunk 1 · Monday · Period 2 changed since you opened it.",
        rows: [
          { where: "Bunk 1 · Monday · Period 2", theirs: "Swim", yours: "Art" }
        ]
      });
      assert.equal(
        screen.shows(0),
        "Swim, Swim, Lunch, Hike, ^",
        "theirs is what is saved"
      );
      assert.equal(screen.now.byHand.unsaved, 1);
      await screen.do({ do: answer });
      screen.is(0, row);
      assert.equal(screen.now.byHand.question, null);
      assert.equal(screen.records.sent.length, sent);
      assert.equal(
        screen.now.byHand.undo,
        answer === "useYours" ? "Placed Art · Bunk 1 · Monday · Period 2" : null
      );
      if (answer === "useYours") {
        await screen.do(undo);
        screen.is(0, "Swim, Swim, Lunch, Hike, ^");
      }
    }
  });

  it("the changes behind a question wait for its answer", async () => {
    const screen = await opened();
    screen.records.byAnother(theirs(0, "Swim, Swim, Lunch, Hike, ^"));
    void screen.do(place(cell(0, 1), "Art"));
    await screen.do(place(cell(1, 1), "Swim"));
    assert.equal(screen.records.sent.length, 1);
    assert.equal(screen.now.byHand?.unsaved, 2);
    assert.equal(screen.shows(1), "Art, Swim, Lunch, , ");
    await screen.do({ do: "keepTheirs" });
    screen.is(1, "Art, Swim+, Lunch, , ");
  });

  it("a longer change asks about every cell of theirs it would cover, whole", async () => {
    const screen = await opened([
      "Swim, , , , ",
      ", , , , ",
      ", , , , ",
      ", , , , "
    ]);
    screen.records.byAnother(theirs(0, "Swim, , Hike, ^, "));
    await screen.do(place(cell(0, 1), "Hike"));
    assert.deepEqual(
      screen.now.byHand?.question?.rows.map(({ where, theirs: one, yours }) => [
        where,
        one,
        yours
      ]),
      [
        ["Bunk 1 · Monday · Period 3", "Hike", "Hike"],
        ["Bunk 1 · Monday · Period 4", "Hike", "Open"]
      ]
    );
    assert.equal(
      screen.now.byHand.question.words,
      "2 cells changed since you opened it."
    );
    await screen.do({ do: "useYours" });
    screen.is(0, "Swim, Hike+, ^+, , ");
  });

  it("while a change waits over one they made longer, what is left of theirs shows Open", async () => {
    const screen = await opened([
      "Hike, , , , ",
      ...Array<string>(3).fill(", , , , ")
    ]);
    screen.records.hold();
    void screen.do(place(cell(1, 0), "Art"));
    const done = screen.do(place(cell(0, 0), "Art"));
    screen.records.byAnother(theirs(0, "Hike, ^, , , "));
    screen.records.letGo();
    await until(() => screen.now.byHand?.unsaved === 1);
    assert.equal(screen.shows(0), "Art, , , , ");
    screen.records.letGo(true);
    await done;
    assert.equal(
      screen.now.byHand?.question?.rows[0]?.where,
      "Bunk 1 · Monday · Period 2"
    );
    await screen.do({ do: "useYours" });
    screen.is(0, "Art+, , , , ");
  });

  it("asked again only about what they haven't answered for (LOCK-4.4)", async () => {
    const screen = await opened(Array<string>(4).fill(", , , , "));
    screen.records.byAnother(theirs(0, "Swim, , , , "));
    await screen.do(place(cell(0, 0), "Hike"));
    const asked = (): string[] =>
      (screen.now.byHand?.question?.rows ?? []).map(({ where }) => where);
    assert.deepEqual(asked(), ["Bunk 1 · Monday · Period 1"]);
    screen.records.byAnother(theirs(0, "Swim, Art, , , "));
    await screen.do({ do: "useYours" });
    assert.deepEqual(asked(), ["Bunk 1 · Monday · Period 2"]);
    await screen.do({ do: "useYours" });
    screen.is(0, "Hike+, ^+, , , ");
  });

  it("they locked its cell: it stays theirs, and that is said (LOCK-4.13)", async () => {
    const screen = await opened();
    screen.records.byAnother(theirs(0, "Swim*, , Lunch, Hike, ^"));
    await screen.do(place(cell(0, 0), "Art"));
    screen.is(0, "Swim*, , Lunch, Hike, ^");
    assert.equal(screen.said, "Locked: Bunk 1 · Monday · Period 1");
    assert.equal(screen.now.byHand?.undo, null);
  });

  it("they made the same change: already done", async () => {
    const screen = await opened();
    screen.records.byAnother(theirs(0, "Swim, Art, Lunch, Hike, ^"));
    await screen.do(place(cell(0, 1), "Art"));
    assert.equal(screen.said, "Already done.");
    screen.is(0, "Swim, Art, Lunch, Hike, ^");
    // LOCK-5.2: nothing of this edit was saved, so there is no Undo that would take their Art out.
    assert.equal(screen.now.byHand?.undo, null);
  });

  it("they made the same change and marked it by hand: already done, and no Undo takes their Art out (LOCK-5.2)", async () => {
    const screen = await opened();
    screen.records.byAnother(theirs(0, "Swim, Art+, Lunch, Hike, ^"));
    await screen.do(place(cell(0, 1), "Art"));
    assert.equal(screen.said, "Already done.");
    assert.equal(screen.now.byHand?.undo, null);
  });

  it("they locked it already: a Lock the week holds says what it did, as any Lock does (LOCK-5.2)", async () => {
    const screen = await opened();
    screen.records.byAnother(theirs(0, "Swim*, Flag, Lunch, Hike, ^"));
    await screen.lock(cell(0, 0), `Lock ${FIRST_CELL}`);
    assert.equal(screen.said, `Locked ${FIRST_CELL.replaceAll(" ·", ",")}.`);
    screen.is(0, "Swim*, Flag, Lunch, Hike, ^");
  });

  for (const theirArt of ["Art+", "Art"]) {
    it(`after an Undo they put the same ${theirArt} back: Redo is already done, and no Undo takes their Art out (LOCK-5.2)`, async () => {
      const screen = await opened();
      await screen.do(place(cell(0, 1), "Art"));
      await screen.do(undo);
      screen.records.byAnother(theirs(0, `Swim, ${theirArt}, Lunch, Hike, ^`));
      await screen.do(redo);
      assert.equal(screen.said, "Already done.");
      screen.is(0, `Swim, ${theirArt}, Lunch, Hike, ^`);
      assert.equal(screen.now.byHand?.undo, null);
    });
  }

  it("a set time they put there stays; one the person saw and covered doesn't (GEN-9.9)", async () => {
    const screen = await opened();
    screen.records.byAnother(theirs(0, "Swim, Flag, Lunch, Hike, ^"));
    await screen.do(place(cell(0, 1), "Art"));
    assert.equal(screen.said, "Flag stays where it is set up.");
    screen.is(0, "Swim, Flag, Lunch, Hike, ^");
    screen.records.byAnother(theirs(1, "Art, Swim, Lunch, , "));
    await screen.do({ do: "resize", at: cell(1, 0), to: cell(1, 1) });
    assert.notEqual(screen.said, "Lunch stays where it is set up.");
  });

  it("a set time swapped with a cell they put another in: theirs is the one that stays, by name (GEN-9.9)", async () => {
    const screen = await opened();
    screen.records.byAnother(theirs(1, "Art, Flag, Lunch, , "));
    await screen.do(move(cell(0, 2), cell(1, 1)));
    assert.equal(screen.said, "Flag stays where it is set up.");
    screen.is(0, "Swim, , Lunch, Hike, ^");
    screen.is(1, "Art, Flag, Lunch, , ");
  });

  it("its time block has left the week: it isn't made, and why is said by name", async () => {
    const screen = await opened();
    screen.records.byAnother((days) =>
      days.map((day, d) => (d === 1 ? withoutLast(day) : day))
    );
    await screen.do(place(cell(0, 4, TUESDAY), "Art"));
    assert.equal(
      screen.said,
      "Bunk 1 · Tuesday · Period 5 isn't in the week any more."
    );
    assert.equal(screen.now.days[1]?.rows.length, 4);
    assert.equal(screen.now.byHand?.undo, null);
  });

  it("a time block was put between its two: it isn't made, and they are asked to try again", async () => {
    const screen = await opened();
    screen.records.byAnother((days) =>
      days.map((day, d) => (d === 1 ? withOneBeforeLast(day) : day))
    );
    await screen.do(place(cell(1, 3, TUESDAY), "Hike"));
    assert.equal(screen.said, "Bunk 2 · Tuesday has changed. Try again.");
    assert.equal(screen.now.byHand?.undo, null);
  });

  it("they keep changing it: given up after the third time, and said", async () => {
    const screen = await opened([
      "Hike, ^, , , ",
      ...Array<string>(3).fill(", , , , ")
    ]);
    const { records } = screen;
    const save = records.save.bind(records);
    let isLong = true;
    // Each time it arrives, their Hike has just been made longer or shorter past its cells.
    records.save = (change) => {
      isLong = !isLong;
      records.byAnother(theirs(0, isLong ? "Hike, ^, , , " : "Hike, , , , "));
      return save(change);
    };
    await screen.do(place(cell(0, 0), "Art"));
    assert.equal(
      screen.said,
      "Your change wasn't saved: Placed Art · Bunk 1 · Monday · Period 1. The week kept changing while it was saved. Try again."
    );
    assert.equal(records.sent.length, 3);
    assert.equal(screen.now.byHand?.undo, null);
  });

  it("a lock with no answer: can't tell, and the week is read again (CORE-6.26)", async () => {
    const screen = await opened();
    screen.records.next.push("reply lost");
    await screen.lock(cell(0, 0), `Lock ${FIRST_CELL}`);
    screen.is(0, "Swim*, , Lunch, Hike, ^");
    assert.equal(
      screen.said,
      "Shoresh can't tell whether Bunk 1 · Monday · Period 1 was locked. The week is read again: check it before making the change again."
    );
  });

  it("a lock from the older week isn't made: it says so and shows the week as it is", async () => {
    const screen = await opened();
    const lock = screen.offers(cell(0, 0))?.locks[0];
    assert.ok(lock);
    screen.records.byAnother(theirs(0, "Art, , Lunch, Hike, ^"));
    await screen.do({ do: "lock", choice: lock });
    assert.equal(
      screen.said,
      "Bunk 1 · Monday · Period 1 wasn't locked. Someone else changed this schedule since you opened it."
    );
    screen.is(0, "Art, , Lunch, Hike, ^");
  });

  const wasnt = (name: string): string =>
    `${name} wasn't unlocked. Someone else changed this schedule since you opened it.`;

  it("an Unlock waiting behind a change isn't made once theirs is read: they never saw it (LOCK-4.4)", async () => {
    const screen = await opened([
      "Swim*, , Lunch, Hike, ^",
      "Art, , Lunch, , "
    ]);
    screen.records.hold();
    const placed = screen.do(place(cell(0, 1), "Art"));
    const unlocked = screen.lock(cell(0, 1), "Unlock Monday");
    // Only a lock of theirs, on what was there already.
    screen.records.byAnother(theirs(1, "Art*, , Lunch, , "));
    screen.records.letGo(true);
    await Promise.all([placed, unlocked]);
    screen.is(0, "Swim*, Art+, Lunch, Hike, ^");
    screen.is(1, "Art*, , Lunch, , ");
    assert.equal(screen.said, wasnt("Monday"));
    assert.equal(screen.records.sent.length, 1);
    // Made again on the week as they see it now, it is theirs to make.
    await screen.lock(cell(0, 1), "Unlock Monday");
    screen.is(1, "Art, , Lunch, , ");
  });

  it("two Unlocks in a row on an older week: neither is made, and both are said (LOCK-4.4)", async () => {
    const screen = await opened([
      "Swim*, , Lunch, , ",
      ...Array<string>(3).fill(", , , , ")
    ]);
    screen.records.hold();
    const first = screen.lock(cell(0, 0), "Unlock Bunk 1");
    // A second lock on what they still see locked: Tuesday's, made before the first is answered.
    screen.records.byAnother(theirs(1, "Hike*, ^*, , , "));
    const second = screen.do({
      do: "lock",
      choice: {
        scope: "day",
        name: "Monday",
        label: "Unlock Monday",
        done: "Unlocked Monday.",
        change: { lock: false, date: MONDAY, group: null, timeBlock: null },
        cells: []
      }
    });
    screen.records.letGo(true);
    await Promise.all([first, second]);
    screen.is(0, "Swim*, , Lunch, , ");
    screen.is(1, "Hike*, ^*, , , ");
    assert.equal(screen.said, `${wasnt("Bunk 1")} ${wasnt("Monday")}`);
  });

  it("locks and changes of their own, however many wait, are all made", async () => {
    const screen = await opened();
    screen.records.hold();
    void screen.do(place(cell(0, 1), "Art"));
    void screen.lock(cell(0, 1), "Lock Bunk 1");
    void screen.lock(cell(1, 0), "Lock Bunk 2");
    void screen.do(place(cell(3, 1), "Swim"));
    const last = screen.lock(cell(3, 1), "Lock Bunk 4");
    screen.records.letGo(true);
    await last;
    screen.is(0, "Swim*, Art*+, Lunch, Hike*, ^*");
    screen.is(1, "Art*, , Lunch, , ");
    screen.is(3, "Chugim (2)*, Swim*+, Lunch, , ");
    assert.equal(screen.said, "Locked Bunk 4.");
  });

  it("setup alone changed: a waiting Lock is still made, as nobody touched a cell", async () => {
    const screen = await opened();
    screen.records.hold();
    void screen.do(place(cell(0, 1), "Art"));
    const last = screen.lock(cell(1, 0), "Lock Bunk 2");
    screen.records.changeSetup({ electiveSets: [] });
    screen.records.letGo(true);
    await last;
    screen.is(1, "Art*, , Lunch, , ");
    assert.equal(screen.said, "Locked Bunk 2.");
  });

  it("a Lock made while the answer to a question saves is still made", async () => {
    const screen = await opened();
    screen.records.byAnother(theirs(0, "Swim, Swim, Lunch, Hike, ^"));
    await screen.do(place(cell(0, 1), "Art"));
    const locked = screen.lock(cell(1, 0), "Lock Bunk 2");
    await screen.do({ do: "useYours" });
    await locked;
    screen.is(0, "Swim, Art+, Lunch, Hike, ^");
    screen.is(1, "Art*, , Lunch, , ");
  });

  it("a Lock made while the week is read again after no answer: made, unless it is someone else's week", async () => {
    for (const [isTheirs, row, tail] of [
      [false, "Art*, , Lunch, , ", ""],
      [
        true,
        "Swim, , Lunch, , ",
        " Bunk 2 wasn't locked. Someone else changed this schedule since you opened it."
      ]
    ] as const) {
      const screen = await opened();
      const { records } = screen;
      const read = records.read.bind(records);
      let second: Promise<void> | undefined;
      records.next.push("reply lost");
      records.read = () => {
        second ??= screen.lock(cell(1, 0), "Lock Bunk 2");
        return read();
      };
      if (isTheirs) {
        records.byAnother(theirs(1, "Swim, , Lunch, , "));
      }
      await screen.do(place(cell(0, 1), "Art"));
      await second;
      screen.is(0, "Swim, Art+, Lunch, Hike, ^");
      screen.is(1, row);
      assert.equal(
        screen.said,
        `Shoresh can't tell whether placing Art for Bunk 1, Monday, Period 2 was saved. The week is read again: check it before making the change again.${tail}`
      );
    }
  });

  it("a waiting Lock isn't made on a week where someone else only changed a cell by hand to what it held (LOCK-4.4)", async () => {
    const screen = await opened();
    const { records } = screen;
    const read = records.read.bind(records);
    let second: Promise<void> | undefined;
    records.next.push("reply lost");
    records.read = () => {
      second ??= screen.lock(cell(1, 0), "Lock Bunk 2");
      return read();
    };
    records.byAnother(theirs(1, "Art+, , Lunch, , "));
    await screen.do(place(cell(0, 1), "Art"));
    await second;
    assert.equal(
      rowsOf(records.week.schedule.days[0])[1],
      "Art+, , Lunch, , ",
      "no lock"
    );
    assert.match(screen.said ?? "", /Bunk 2 wasn't locked\./);
  });

  it("a Lock that wasn't made chose nothing: Undo still puts back its step's own marks (LOCK-5.2)", async () => {
    const screen = await opened();
    await screen.do(place(cell(0, 1), "Art"));
    screen.records.byAnother(theirs(1, "Swim, , Lunch, , "));
    await screen.lock(cell(0, 1), "Lock Bunk 1 · Monday · Period 2");
    assert.equal(
      screen.said,
      wasnt("Bunk 1 · Monday · Period 2").replace("unlocked", "locked")
    );
    screen.is(0, "Swim, Art+, Lunch, Hike, ^");
    await screen.do(undo);
    screen.is(0, "Swim, , Lunch, Hike, ^");
  });

  it("an Undo sent again after they took a lock off leaves it off (LOCK-5.2)", async () => {
    const screen = await opened();
    await screen.do(place(cell(0, 0), null));
    await screen.lock(cell(0, 0), `Lock ${FIRST_CELL}`);
    screen.records.byAnother(theirs(0, ", , Lunch, Hike, ^"));
    await screen.do(undo);
    screen.is(0, "Swim, , Lunch, Hike, ^");
    assert.equal(screen.said, "Undone: Cleared Bunk 1 · Monday · Period 1");
  });

  it("an activity deleted from setup since: neither placed nor put back, and that is said by name", async () => {
    const gone = "Swim was not found. It may have been deleted.";
    const placing = await opened();
    withoutSwim(placing);
    // On a day that has it already it may stay, as today.
    await placing.do(place(cell(1, 1, TUESDAY), "Swim"));
    assert.equal(
      placing.said,
      `Your change wasn't saved: Placed Swim · Bunk 2 · Tuesday · Period 2. ${gone}`
    );
    placing.is(1, ", , , , ", 1);
    // Undone at once, or once the week without it has been read.
    for (const isReadFirst of [false, true]) {
      const screen = await opened();
      await screen.do(place(cell(0, 0), null));
      withoutSwim(screen);
      if (isReadFirst) {
        await screen.do(place(cell(1, 1), "Art"));
        await screen.do(undo);
      }
      await screen.do(undo);
      assert.equal(
        screen.said,
        `Your change wasn't saved: Undone: Cleared Bunk 1 · Monday · Period 1. ${gone}`
      );
      screen.is(0, ", , Lunch, Hike, ^");
    }
  });

  it("an activity deleted since is still called by its name in the question about it (LOCK-4.4)", async () => {
    const screen = await opened();
    withoutSwim(screen);
    screen.records.byAnother((days) =>
      days.map((day) =>
        day.date === TUESDAY
          ? dayOf(day, rowsOf(day).with(1, ", Art, , , "))
          : day
      )
    );
    await screen.do(place(cell(1, 1, TUESDAY), "Swim"));
    assert.deepEqual(screen.now.byHand?.question?.rows, [
      { where: "Bunk 2 · Tuesday · Period 2", theirs: "Art", yours: "Swim" }
    ]);
  });

  it("a deleted activity covered, or moved within its day: what that did to its check is said", async () => {
    for (const [action, said] of [
      [
        place(cell(0, 0), "Archery"),
        "Placed Archery · Bunk 1 · Monday · Period 1. Bunk 1 · Monday · Period 1: fine now"
      ],
      [
        move(cell(0, 0), cell(0, 1)),
        "Moved Swim to Bunk 1 · Monday · Period 2. Bunk 1 · Monday · Period 2: Deleted from setup"
      ]
    ] as const) {
      const screen = await opened();
      withoutSwim(screen);
      // The week without it is read with this one.
      await screen.do(place(cell(1, 1), "Art"));
      await screen.do(action);
      assert.equal(screen.said, said);
    }
  });

  it("setup changed meanwhile: the change is made, and the new names are shown (WEEK-6.21)", async () => {
    const screen = await opened();
    screen.records.changeSetup({
      activities: screen.records.week.activities.map((one) =>
        one.id === "art" ? { ...one, name: "Pottery" } : one
      )
    });
    await screen.do(place(cell(0, 1), "Swim"));
    assert.equal(screen.shows(1), "Pottery, , Lunch, , ");
    assert.equal(screen.shows(0), "Swim, Swim, Lunch, Hike, ^");
  });
});

describe("what a cell offers", () => {
  const offered = (screen: Screen, at: At, typed?: string): string[] =>
    (screen.offers(at, typed)?.offers ?? []).map(({ label, note }) =>
      note === null ? label : `${label} [${note}]`
    );

  it("Open, the elective sets, what the group is set up for, then the rest, said (LOCK-4.11)", async () => {
    const screen = await opened();
    assert.deepEqual(offered(screen, cell(0, 0)), [
      "Open",
      "Chugim (2)",
      "Archery",
      "Art",
      "Hike",
      "Swim"
    ]);
    assert.deepEqual(offered(screen, cell(1, 1)), [
      "Chugim (2)",
      "Art",
      "Hike",
      "Swim",
      "Archery [Not set up for Bunk 2]"
    ]);
  });

  it("by what is typed, spaces and capitals aside, or else the closest names", async () => {
    const screen = await opened();
    assert.deepEqual(offered(screen, cell(0, 0), " AR"), ["Archery", "Art"]);
    assert.deepEqual(offered(screen, cell(0, 0), "chu gim"), ["Chugim (2)"]);
    assert.deepEqual(offered(screen, cell(0, 0), "swmi"), ["Swim"]);
    assert.deepEqual(offered(screen, cell(0, 0), "basketball"), []);
  });

  it("the closest name first, whatever setup's order (LOCK-4.11)", async () => {
    const { activities } = handCamp();
    const [like] = activities;
    assert.ok(like);
    const screen = await opened(undefined, {
      activities: [...activities, { ...like, id: "arch", name: "Arch" }]
    });
    assert.deepEqual(offered(screen, cell(0, 0), "archry"), [
      "Archery",
      "Arch"
    ]);
  });

  it("two groups of one name are told apart, there and in what is said (DIV-1.4)", async () => {
    const { groups, divisions, schedule } = handCamp();
    const [first] = divisions;
    assert.ok(first);
    const named = <T extends { id: string; name: string }>(one: T): T =>
      one.id === "g01" ? { ...one, name: "Bunk 1" } : one;
    const screen = await opened(undefined, {
      divisions: [
        { ...first, name: "Juniors" },
        { ...first, id: "older", name: "Seniors" }
      ],
      groups: groups.map((one) =>
        named(one.id === "g01" ? { ...one, division: "older" } : one)
      ),
      schedule: {
        ...schedule,
        days: schedule.days.map((day) => ({
          ...day,
          groups: day.groups.map(named)
        }))
      }
    });
    assert.equal(
      screen.offers(cell(1, 1))?.where,
      "Bunk 1 (Seniors) · Monday · Period 2"
    );
    await screen.do(place(cell(1, 1), "Swim"));
    assert.equal(
      screen.now.byHand?.undo,
      "Placed Swim · Bunk 1 (Seniors) · Monday · Period 2"
    );
  });

  it("where it is, and whether it can be changed or moved", async () => {
    const screen = await opened([
      "Swim*, , Lunch, , ",
      "Chugim, , , , ",
      ", , , , ",
      ", , , , "
    ]);
    const say = (g: number, b: number): unknown[] => {
      const found = screen.offers(cell(g, b));
      return [found?.where, found?.locked, found?.movable];
    };
    assert.deepEqual(say(0, 0), ["Bunk 1 · Monday · Period 1", true, true]);
    assert.deepEqual(say(0, 2), ["Bunk 1 · Monday · Period 3", false, true]);
    assert.deepEqual(say(1, 0), ["Bunk 2 · Monday · Period 1", false, false]);
    assert.equal(screen.offers({ ...cell(0, 0), group: "nobody" }), null);
  });
});
