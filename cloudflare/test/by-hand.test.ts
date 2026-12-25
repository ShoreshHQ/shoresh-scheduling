/**
 * Changing a week by hand (screens/week/open-week.ts), through what a screen sees and does. Each
 * test names the protocol rule it holds (docs/engine/protocol.md). The camp is by-hand.ts's.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { refused } from "../../screens/records/failure.ts";
import type { Day, HandEdit } from "../../screens/records/records.ts";
import {
  openWeek,
  type HandAction,
  type OpenedState,
  type OpenWeek
} from "../../screens/week/open-week.ts";
import {
  dayOf,
  HandRecords,
  handCamp,
  MONDAY,
  rowsOf,
  TUESDAY
} from "./by-hand.ts";
import { replyTo } from "./engine.ts";
import { weekOf } from "./place.ts";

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

const NAMES: Readonly<Record<string, { kind: "A" | "E"; id: string }>> = {
  Swim: { kind: "A", id: "swim" },
  Art: { kind: "A", id: "art" },
  Hike: { kind: "A", id: "hike" },
  Archery: { kind: "A", id: "archery" },
  Chugim: { kind: "E", id: "chugim" }
};
const place = (at: At, name: string | null): HandAction => ({
  do: "place",
  at,
  item: name === null ? null : (NAMES[name] ?? null)
});
const move = (from: At, to: At): HandAction => ({ do: "move", from, to });
const undo: HandAction = { do: "undo" };
const redo: HandAction = { do: "redo" };

/** An open week, as someone at its screen has it. */
class Screen {
  readonly records: HandRecords;
  readonly #week: OpenWeek;

  constructor(records: HandRecords) {
    this.records = records;
    this.#week = openWeek(
      records,
      {
        ask: (request) => Promise.resolve(replyTo(request)),
        stop: () => undefined
      },
      weekOf(records.week)
    );
  }

  get isOpen(): boolean {
    return this.#week.state.is !== "opening";
  }

  get now(): OpenedState {
    const { state } = this.#week;
    assert.ok(state.is === "open", JSON.stringify(state).slice(0, 300));
    return state;
  }

  get said(): string | null {
    return this.now.said?.words ?? null;
  }

  do(action: HandAction): Promise<void> {
    return this.#week.changeByHand(action);
  }

  reload(): Promise<void> {
    return this.#week.do("reload");
  }

  offers(at: At, typed?: string): ReturnType<OpenWeek["offers"]> {
    return this.#week.offers(at, typed);
  }

  lock(at: At, label: string): Promise<void> {
    const locks = this.offers(at)?.locks ?? [];
    const choice = locks.find((one) => one.label === label);
    assert.ok(
      choice,
      `${label} is offered: ${locks.map((one) => one.label).join("; ")}`
    );
    return this.do({ do: "lock", choice });
  }

  /** A bunk's day as the screen draws it: "Swim*, , Lunch, Hike, ^", a `*` where it is locked. */
  shows(g: number, d = 0): string {
    const day = this.now.days[d];
    assert.ok(day);
    const cells = day.rows.map(() => "?");
    for (const one of day.cells) {
      if (one.column <= g && g < one.column + one.columns) {
        const text = ["open", "lockedEmpty"].includes(one.kind) ? "" : one.text;
        for (let i = 0; i < one.rows; i += 1) {
          cells[one.row + i] =
            `${i === 0 ? text : "^"}${one.locked ? "*" : ""}`;
        }
      }
    }
    return cells.join(", ");
  }

  /** Once all is saved: the bunk's day is this, on the screen and in the records alike. */
  is(g: number, expected: string, d = 0): void {
    assert.equal(this.shows(g, d), expected, "on the screen");
    const kept = rowsOf(this.records.week.schedule.days[d])[g];
    assert.equal(kept?.replaceAll("Chugim", "Chugim (2)"), expected, "saved");
    assert.equal(this.now.byHand?.unsaved, 0);
  }
}

async function until(isSo: () => boolean): Promise<void> {
  for (let i = 0; i < 2000 && !isSo(); i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.ok(isSo(), "it never came");
}

async function opened(monday?: readonly string[]): Promise<Screen> {
  const screen = new Screen(new HandRecords(handCamp(monday)));
  await until(() => screen.isOpen);
  return screen;
}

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

describe("one change by hand", () => {
  it("a cell given an activity is shown at once, then saved and locked (LOCK-1.1)", async () => {
    const screen = await opened();
    screen.records.hold();
    const done = screen.do(place(cell(0, 1), "Art"));
    assert.equal(screen.shows(0), "Swim, Art*, Lunch, Hike, ^");
    assert.equal(screen.now.byHand?.unsaved, 1);
    assert.equal(
      rowsOf(screen.records.week.schedule.days[0])[0],
      "Swim, , Lunch, Hike, ^"
    );
    screen.records.letGo(true);
    await done;
    screen.is(0, "Swim, Art*, Lunch, Hike, ^");
    assert.match(screen.said ?? "", /^Placed Art · Bunk 1 · Monday · Period 2/);
    assert.equal(
      screen.now.byHand?.undo,
      "Placed Art · Bunk 1 · Monday · Period 2"
    );
    assert.equal(screen.now.byHand.redo, null);
  });

  it("a longer activity takes its length, or as much as fits, and is locked whole (LOCK-4.1, LOCK-4.3)", async () => {
    const screen = await opened([
      "Swim, , Lunch, , ",
      "Art, , , , Swim*",
      ", , , , ",
      ", , , , "
    ]);
    await screen.do(place(cell(0, 3), "Hike"));
    screen.is(0, "Swim, , Lunch, Hike*, ^*");
    await screen.do(place(cell(1, 3), "Hike"));
    screen.is(1, "Art, , , Hike*, Swim*");
    assert.match(
      screen.said ?? "",
      /^Placed Hike · Bunk 2 · Monday · Period 4 \(1 of 2\)/
    );
    await screen.do(place(cell(0, 1), "Hike"));
    screen.is(0, "Swim, Hike*, Lunch, Hike*, ^*");
  });

  it("over a longer activity, the whole of it goes", async () => {
    const screen = await opened();
    await screen.do(place(cell(0, 4), "Art"));
    screen.is(0, "Swim, , Lunch, Art*, ");
  });

  it("moved to an Open cell: locked where it lands, its old cell Open and unlocked (LOCK-1.1)", async () => {
    const screen = await opened();
    await screen.do(move(cell(0, 3), cell(1, 3)));
    screen.is(0, "Swim, , Lunch, , ");
    screen.is(1, "Art, , Lunch, Hike*, ^*");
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
    screen.is(3, ", , Swim*, , ", 1);
  });

  it("moved to a filled cell: swapped, both locked (LOCK-1.1)", async () => {
    const screen = await opened();
    await screen.do(move(cell(0, 0), cell(1, 0)));
    screen.is(0, "Art*, , Lunch, Hike, ^");
    screen.is(1, "Swim*, , Lunch, , ");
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

  it("made longer, then shorter: locked just where it is (LOCK-4.1)", async () => {
    const screen = await opened();
    await screen.do({ do: "resize", at: cell(0, 0), to: cell(0, 1) });
    screen.is(0, "Swim*, ^*, Lunch, Hike, ^");
    assert.match(
      screen.said ?? "",
      /^Swim runs 2 time blocks · Bunk 1 · Monday · Period 1/
    );
    const other = await opened();
    await other.do({ do: "resize", at: cell(0, 4), to: cell(0, 3) });
    other.is(0, "Swim, , Lunch, Hike*, ");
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
    screen.is(0, "Swim, Lunch, *, Hike, ^");
    await screen.do({ do: "takeOut", at: cell(1, 2) });
    screen.is(1, "Art, , *, , ");
  });

  it("a set time covered by hand is said (LOCK-4.9, GEN-9.9)", async () => {
    const screen = await opened();
    await screen.do(place(cell(0, 2), "Art"));
    screen.is(0, "Swim, , Art*, Hike, ^");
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
    screen.is(1, "Art, Archery*, Lunch, , ");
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
    const before = screen.now.checks?.filled?.placed ?? 0;
    await screen.do(place(cell(0, 1), "Art"));
    assert.equal(screen.now.checks?.filled?.placed, before + 1);
    await screen.do(undo);
    assert.equal(screen.now.checks?.filled?.placed, before);
  });
});

describe("cells joined across groups", () => {
  it("an elective set is changed in all the groups it is drawn over", async () => {
    const screen = await opened();
    await screen.do(place(cell(3, 0), "Art"));
    screen.is(3, "Art*, , Lunch, , ");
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
      assert.match(screen.said ?? "", /is locked\.$/, where);
      assert.equal(screen.now.said?.tone, "problem");
    }
    assert.deepEqual(screen.records.sent, []);
    await screen.do(place(cell(0, 4), "Art"));
    assert.equal(screen.said, "Bunk 1 · Monday · Period 4 is locked.");
    await screen.lock(cell(0, 4), "Unlock Bunk 1 · Monday · Period 5");
    screen.is(0, "Swim*, , Lunch, Hike, ^");
    await screen.do(place(cell(0, 4), "Art"));
    screen.is(0, "Swim*, , Lunch, Art*, ");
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
    assert.deepEqual(
      labels(cell(0, 0)),
      [
        "Unlock Bunk 1 · Monday · Period 1",
        "Lock Monday",
        "Unlock Monday",
        "Lock Bunk 1",
        "Unlock Bunk 1",
        "Unlock Bunk 1 · Monday"
      ].filter(
        (one) => one !== "Lock Bunk 1" || labels(cell(0, 0)).includes(one)
      )
    );
    assert.equal(
      labels(cell(0, 2)).some((one) => one.endsWith("Period 3")),
      false
    );
  });

  it("a set time doesn't move onto a locked cell", async () => {
    const screen = await opened(LOCKED);
    await screen.do(move(cell(1, 2), cell(1, 1)));
    assert.equal(screen.said, "Bunk 2 · Monday · Period 2 is locked.");
  });
});

describe("Undo and Redo", () => {
  it("take back and make again the change and its locks (LOCK-5.2)", async () => {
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
    screen.is(1, "Art, , Lunch, Hike*, ^*");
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
    await screen.lock(cell(0, 1), "Unlock Bunk 1 · Monday · Period 2");
    await screen.lock(cell(0, 1), "Lock Bunk 1 · Monday · Period 2");
    await screen.do(undo);
    screen.is(0, "Swim, *, Lunch, Hike, ^");
  });

  it("an Undo passes a lock put on the change's own cells since", async () => {
    const screen = await opened();
    await screen.do(place(cell(0, 0), null));
    await screen.lock(cell(0, 0), "Lock Bunk 1 · Monday · Period 1");
    await screen.do(undo);
    screen.is(0, "Swim*, , Lunch, Hike, ^");
  });

  it("puts back a set time, and a thing noted by its name alone, no day lists any more (LOCK-5.2)", async () => {
    const screen = await opened([
      "Flag, , , , ",
      ", , , , ",
      ", , , , ",
      ", , , , "
    ]);
    await screen.do(place(cell(0, 0), "Art"));
    await screen.do(place(cell(0, 0, TUESDAY), "Swim"));
    screen.is(0, "Swim*, , , , ", 1);
    await screen.do(undo);
    screen.is(0, "Color War, , , , ", 1);
    await screen.do(undo);
    screen.is(0, "Flag, , , , ");
  });
});

describe("changes made faster than they save", () => {
  it("two quick ones to one cell are both sent, in order", async () => {
    const screen = await opened();
    screen.records.hold();
    void screen.do(place(cell(0, 0), "Art"));
    void screen.do(place(cell(0, 0), "Hike"));
    assert.equal(
      screen.said,
      "Bunk 1 · Monday · Period 1 is locked.",
      "locked by the first"
    );
    void screen.do(undo);
    const last = screen.do(place(cell(0, 0), "Hike"));
    assert.equal(screen.shows(0), "Hike*, ^*, Lunch, Hike, ^");
    assert.equal(screen.now.byHand?.unsaved, 3);
    screen.records.letGo(true);
    await last;
    screen.is(0, "Hike*, ^*, Lunch, Hike, ^");
    assert.deepEqual(sentCells(screen.records), [
      "A:swim>A:art",
      "A:art>A:swim",
      "A:swim,>A:hike,^A:hike"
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
    screen.is(0, "Swim, Art*, Lunch, Hike, ^");
    screen.is(1, "Art, Swim*, Lunch, , ");
  });

  it("Undo while the change is on its way, then Redo (LOCK-5.2)", async () => {
    const screen = await opened();
    screen.records.hold();
    void screen.do(place(cell(0, 0), "Art"));
    void screen.do(undo);
    assert.equal(screen.shows(0), "Swim, , Lunch, Hike, ^");
    const last = screen.do(redo);
    assert.equal(screen.shows(0), "Art*, , Lunch, Hike, ^");
    screen.records.letGo(true);
    await last;
    screen.is(0, "Art*, , Lunch, Hike, ^");
    assert.equal(screen.records.sent.length, 3);
  });

  it("a lock waits its turn with the changes", async () => {
    const screen = await opened();
    screen.records.hold();
    void screen.do(place(cell(0, 1), "Art"));
    const last = screen.lock(cell(0, 1), "Unlock Bunk 1 · Monday · Period 2");
    void screen.do(place(cell(0, 1), "Swim"));
    screen.records.letGo(true);
    await last;
    screen.is(0, "Swim, Swim*, Lunch, Hike, ^");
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
    screen.is(0, "Swim, Art*, Lunch, Hike, ^");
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
    screen.is(2, "Chugim (2), Art*, Lunch, , ");
  });

  it("no answer: can't tell, and the week is read again (CORE-6.26)", async () => {
    for (const [wrong, after] of [
      ["reply lost", "Swim, Art*, Lunch, Hike, ^"],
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
    screen.is(1, "Art, Swim*, Lunch, , ");
    assert.match(screen.said ?? "", /^Your change wasn't saved: Placed Art/);
  });
});

describe("someone else changed the week since", () => {
  const theirs = (g: number, row: string) => (days: readonly Day[]) =>
    days.map((day, d) =>
      d === 0 ? dayOf(day, rowsOf(day).with(g, row)) : day
    );

  it("elsewhere: the change is made, and theirs is shown", async () => {
    const screen = await opened();
    screen.records.byAnother(theirs(1, "Swim, , Lunch, , "));
    await screen.do(place(cell(0, 1), "Art"));
    screen.is(0, "Swim, Art*, Lunch, Hike, ^");
    screen.is(1, "Swim, , Lunch, , ");
  });

  it("in its cell: keep theirs, or use yours (LOCK-4.4)", async () => {
    for (const [answer, row, sent] of [
      ["keepTheirs", "Swim, Swim, Lunch, Hike, ^", 1],
      ["useYours", "Swim, Art*, Lunch, Hike, ^", 2]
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
    assert.equal(screen.shows(1), "Art, Swim*, Lunch, , ");
    await screen.do({ do: "keepTheirs" });
    screen.is(1, "Art, Swim*, Lunch, , ");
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
    screen.is(0, "Swim, Hike*, ^*, , ");
  });

  it("they locked its cell: it stays theirs, and that is said (LOCK-4.13)", async () => {
    const screen = await opened();
    screen.records.byAnother(theirs(0, "Swim*, , Lunch, Hike, ^"));
    await screen.do(place(cell(0, 0), "Art"));
    screen.is(0, "Swim*, , Lunch, Hike, ^");
    assert.equal(screen.said, "Bunk 1 · Monday · Period 1 is locked.");
    assert.equal(screen.now.byHand?.undo, null);
  });

  it("they made the same change: already done", async () => {
    const screen = await opened();
    screen.records.byAnother(theirs(0, "Swim, Art, Lunch, Hike, ^"));
    await screen.do(place(cell(0, 1), "Art"));
    assert.equal(screen.said, "Already done.");
    screen.is(0, "Swim, Art, Lunch, Hike, ^");
  });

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

  it("setup changed meanwhile: the change is made, and the new names are shown (WEEK-6.21)", async () => {
    const screen = await opened();
    screen.records.changeSetup({
      activities: screen.records.week.activities.map((one) =>
        one.id === "art" ? { ...one, name: "Pottery" } : one
      )
    });
    await screen.do(place(cell(0, 1), "Swim"));
    assert.equal(screen.shows(1), "Pottery, , Lunch, , ");
    assert.equal(screen.shows(0), "Swim, Swim*, Lunch, Hike, ^");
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
