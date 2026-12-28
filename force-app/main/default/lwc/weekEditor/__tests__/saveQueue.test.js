// The week editor's save queue on its own (saveQueue.js): what the editor's screen tests reach
// only through dragging and typing. A small host stands in for the editor's words and grid.
import {
  MAX_RESENDS,
  SaveQueue,
  doingOf,
  locksWithWaiting
} from "../saveQueue";
import { History } from "c/undo";
import { serverRunsOf } from "../handEdits";
import { answerQuestion } from "../stayPut";
import { slots } from "../slotEdits";
import { WITH_SOCCER, WITH_SWIM, draft, schedule } from "./data/draftFixture";
import { flush } from "test-support/flush";

// Bunk 1 on Monday: Period 2 is "date|groupId|blockId" P2, Lunch LUNCH.
const P2 = "2026-06-29|g1|t2";
const LUNCH = "2026-06-29|g1|t3";
// Bunk 1, Monday: Soccer (or Swim) in Period 2, made from an Open cell.
const SOCCER_AT_P2 = {
  day: 0,
  group: 0,
  first: 1,
  before: [""],
  after: ["A:a3"]
};
const SWIM_AT_LUNCH = {
  day: 0,
  group: 0,
  first: 2,
  before: [""],
  after: ["A:a1"]
};

const saved = (items, rows, conflicts = []) => ({
  status: "saved",
  conflicts,
  schedule: schedule(items, rows)
});

/** The editor, as far as the queue asks it: its week, its words, and its grid's answers. */
class Editor {
  constructor() {
    this.draft = draft();
    this.server = this.draft.schedule;
    this.queue = [];
    this.saving = false;
    this.waits = 0;
    this.conflict = null;
    this.lockBase = null;
    this.stepLocks = new Map();
    this.stepRain = new Map();
    this.lockChosenAt = new Map();
    this.history = new History();
    this.historyVersion = 0;
    this.stepSeq = 0;
    this.weekName = "Week 1";
    this.t = { sIn: (term) => term.toLowerCase() };
    this.checked = { placements: [] };
    this.events = [];
    this.said = [];
    this.announced = [];
    this.errors = [];
    this.saveRuns = jest.fn();
    this.replanTool = jest.fn();
    this.refuseLocked = jest.fn();
    this.undoAdded = jest.fn();
  }
  get schedule() {
    return this.draft.schedule;
  }
  refuseWhileRestoring() {
    return false;
  }
  toServerRuns(runs, week = this.schedule.days) {
    return serverRunsOf(runs, week);
  }
  edited() {}
  tell() {}
  whyRowsNow() {
    return [];
  }
  whyNews() {
    return null;
  }
  slotName(at, block) {
    return `${at.day}|${at.group}|${block}`;
  }
  dayGroupName(at) {
    return `${at.day}|${at.group}`;
  }
  nameOf(slot) {
    return slot || "Open";
  }
  itemFor(item) {
    return { kind: item[0], id: item.slice(2), name: item };
  }
  focusAfterQuestion() {}
  startHistoryOver() {
    this.history.clear();
  }
  // The quiet line the director sees (said again with the next save)...
  say(text) {
    this.said.push(text);
  }
  sayOnce(text) {
    this.said.push(text);
  }
  // ...and words only a screen reader hears.
  announce(text) {
    this.announced.push(text);
  }
  reportError(message) {
    this.errors.push(message);
  }
  dispatchEvent(event) {
    this.events.push(event.type);
  }
}

class Queue extends SaveQueue(Editor) {}

/** Bunk 1's Monday on the grid, slot by slot. */
const mondayOf = (editor) => slots(editor.schedule.days[0], 0);

/** An answer the test lets go of when it chooses. */
function held() {
  let answer;
  const promise = new Promise((resolve) => {
    answer = resolve;
  });
  return { promise, answer };
}

describe("locks with the edits still waiting", () => {
  it("is null when the host passed no locks", () => {
    expect(locksWithWaiting(null, [])).toBeNull();
  });

  it("makes each waiting Undo's lock target on top of the saved locks", () => {
    const waiting = {
      edit: {
        runs: [{ day: "2026-06-29", groupId: "g1", blockIds: ["t2", "t3"] }]
      },
      locksTarget: new Set([LUNCH])
    };
    const now = locksWithWaiting(new Set([P2]), [waiting]);
    expect([...now]).toEqual([LUNCH]);
  });
});

describe("the save queue", () => {
  it("shows every edit at once and sends them one at a time, in order", async () => {
    const editor = new Queue();
    const first = held();
    editor.saveRuns
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(saved(WITH_SWIM, ["1,2,1", "1,,"]));
    editor.commit([SOCCER_AT_P2], "Soccer", null);
    editor.commit([SWIM_AT_LUNCH], "Swim", null);

    expect(mondayOf(editor)).toEqual(["F:f1", "A:a3", "A:a1"]);
    expect(editor.saveRuns).toHaveBeenCalledTimes(1);
    expect(editor.queue).toHaveLength(2);

    first.answer(saved(WITH_SOCCER, ["1,2,", "1,,"]));
    await flush();

    expect(editor.saveRuns).toHaveBeenCalledTimes(2);
    const [[[sentFirst]], [[sentSecond]]] = editor.saveRuns.mock.calls;
    expect(sentFirst.runs[0]).toMatchObject({
      firstBlockId: "t2",
      after: ["A:a3"]
    });
    expect(sentSecond.runs[0]).toMatchObject({
      firstBlockId: "t3",
      after: ["A:a1"]
    });
    expect(editor.queue).toEqual([]);
    expect(editor.announced).toEqual(["Soccer", "Swim"]);
    expect(editor.history.canUndo).toBe(true);
  });

  it("CORE-6.25: on a save with no answer, says it can't tell whether it was done, how many after it weren't sent, and reads the week again", async () => {
    // The failure's support code is kept (errors logs it): quiet here.
    const logged = jest.spyOn(console, "error").mockImplementation(() => {});
    const editor = new Queue();
    editor.saveRuns.mockRejectedValueOnce(new Error("offline"));
    editor.commit([SOCCER_AT_P2], "Soccer", null);
    editor.commit([SWIM_AT_LUNCH], "Swim", null);
    await flush();

    expect(editor.errors[0]).toMatch(
      /^Shoresh can't tell whether your change \(Soccer\) was saved\. The week is read again: check it before making the change again\. For support: [A-Z0-9]{3}-[A-Z0-9]{3}\. 1 more change after it wasn't sent\.$/
    );
    expect(editor.queue).toEqual([]);
    expect(editor.saveRuns).toHaveBeenCalledTimes(1);
    // What is saved is no longer known: Undo starts over.
    expect(editor.history.canUndo).toBe(false);
    expect(editor.events).toContain("reload");
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it("treats the host's refusal as a failed save, in the host's words", async () => {
    const editor = new Queue();
    editor.saveRuns.mockResolvedValueOnce({
      status: "refused",
      message: "This week is being published."
    });
    editor.commit([SOCCER_AT_P2], "Soccer", null);
    await flush();

    expect(editor.errors[0]).toContain("Your change wasn't saved: Soccer.");
    expect(editor.errors[0]).toContain("This week is being published.");
    expect(editor.events).toContain("reload");
  });
});

describe("someone else changed it", () => {
  it("asks keep theirs or use yours, and holds the edits after it until the answer", async () => {
    const editor = new Queue();
    // Someone put Swim in Period 2 first: the server kept theirs.
    editor.saveRuns.mockResolvedValueOnce(
      saved(WITH_SWIM, ["1,2,", "1,,"], [{ day: "2026-06-29" }])
    );
    editor.commit([SOCCER_AT_P2], "Soccer", null);
    editor.commit([SWIM_AT_LUNCH], "Swim", null);
    await flush();

    expect(editor.conflict.rows).toEqual([
      { key: "0|0|1", where: "0|0|1", theirs: "A:a1", yours: "A:a3" }
    ]);
    expect(editor.saveRuns).toHaveBeenCalledTimes(1);
    // Theirs shows, with the waiting edit on top.
    expect(mondayOf(editor)).toEqual(["F:f1", "A:a1", "A:a1"]);

    editor.saveRuns.mockResolvedValueOnce(saved(WITH_SWIM, ["1,2,2", "1,,"]));
    editor.handleKeepTheirs();
    await flush();

    expect(editor.conflict).toBeNull();
    expect(editor.saveRuns).toHaveBeenCalledTimes(2);
    expect(editor.saveRuns.mock.calls[1][0][0].runs[0].firstBlockId).toBe("t3");
    // Their change stands: Undo holds only the edit that was made.
    expect(editor.history.undos.map((step) => step.label)).toEqual(["Swim"]);
  });

  it("Use yours sends exactly what the question showed, before the edits that waited", async () => {
    const editor = new Queue();
    editor.saveRuns.mockResolvedValueOnce(
      saved(WITH_SWIM, ["1,2,", "1,,"], [{ day: "2026-06-29" }])
    );
    editor.commit([SOCCER_AT_P2], "Soccer", null);
    editor.commit([SWIM_AT_LUNCH], "Swim", null);
    await flush();

    editor.saveRuns.mockResolvedValue(saved(WITH_SOCCER, ["1,2,", "1,,"]));
    editor.handleUseYours();

    expect(editor.queue.map((entry) => entry.label)).toEqual([
      "Soccer",
      "Swim"
    ]);
    expect(editor.queue[0].resent).toBe(1);
    const resent = editor.saveRuns.mock.calls[1][0][0].runs[0];
    expect(resent).toMatchObject({
      firstBlockId: "t2",
      before: ["A:a1"],
      after: ["A:a3"]
    });
    // Undo now takes back what was really sent: Soccer over their Swim.
    const step = editor.history.undos.find((s) => s.label === "Soccer");
    expect(step.runs[0]).toMatchObject({ before: ["A:a1"], after: ["A:a3"] });
  });

  it(`gives up after ${MAX_RESENDS} resends that come back with nothing new to ask`, async () => {
    const editor = new Queue();
    // The server keeps answering "conflict" over a week that still holds what the director saw.
    editor.saveRuns.mockImplementation(() =>
      Promise.resolve(saved(undefined, ["1,,", "1,,"], [{ day: "2026-06-29" }]))
    );
    editor.commit([SOCCER_AT_P2], "Soccer", null);
    await flush();

    expect(editor.saveRuns).toHaveBeenCalledTimes(MAX_RESENDS + 1);
    expect(editor.conflict).toBeNull();
    expect(editor.queue).toEqual([]);
    expect(editor.said).toContain(
      "Your change wasn't saved: Soccer. The week kept changing while it was saved. Try again."
    );
    expect(editor.history.canUndo).toBe(false);
  });

  it(`gives up after ${MAX_RESENDS} resends when the cell's mark for changed by hand keeps coming and going`, async () => {
    const editor = new Queue();
    editor.lockBase = new Set();
    let times = 0;
    editor.saveRuns.mockImplementation(() => {
      times += 1;
      if (times > 50) {
        throw new Error("Sent again without end");
      }
      return Promise.resolve({
        ...saved(undefined, ["1,,", "1,,"], [{ day: "2026-06-29" }]),
        locks: times % 2 ? [`${P2}|hand`] : []
      });
    });
    editor.commit([SOCCER_AT_P2], "Soccer", null);
    await flush();
    await flush();
    expect(times).toBe(MAX_RESENDS + 1);
    expect(
      editor.saveRuns.mock.calls
        .slice(0, 3)
        .map(([[edit]]) => edit.runs[0].locksBefore)
    ).toEqual([[""], ["2"], [""]]);
    expect(editor.queue).toEqual([]);
    expect(editor.said).toContain(
      "Your change wasn't saved: Soccer. The week kept changing while it was saved. Try again."
    );
  });

  it("drops an edit over a cell someone locked meanwhile, and names the lock", async () => {
    const editor = new Queue();
    editor.lockBase = new Set();
    editor.saveRuns.mockResolvedValueOnce({
      ...saved(WITH_SWIM, ["1,2,", "1,,"], [{ day: "2026-06-29" }]),
      locks: [P2]
    });
    editor.commit([SOCCER_AT_P2], "Soccer", null);
    await flush();

    expect(editor.saveRuns.mock.calls[0][0][0].runs[0].locksBefore).toEqual([
      ""
    ]);
    expect(editor.refuseLocked).toHaveBeenCalledWith({
      day: 0,
      group: 0,
      block: 1
    });
    expect(editor.conflict).toBeNull();
    expect(editor.history.canUndo).toBe(false);
    expect(mondayOf(editor)).toEqual(["F:f1", "A:a1", ""]);
  });
});

// LOCK-4.13: the one lock gate, whatever step or tool made the change (a step builder that forgot
// its own check, a tool to come, Use yours, a tool worked out again).
describe("the lock gate", () => {
  it("refuses a new change that would alter a locked cell, and names the lock", () => {
    const editor = new Queue();
    editor.lockBase = new Set([P2]);

    expect(editor.commit([SOCCER_AT_P2], "Soccer", null)).toBe(false);

    expect(editor.refuseLocked).toHaveBeenCalledWith({
      day: 0,
      group: 0,
      block: 1
    });
    expect(editor.saveRuns).not.toHaveBeenCalled();
    expect(editor.history.canUndo).toBe(false);
    expect(mondayOf(editor)).toEqual(["F:f1", "", ""]);
  });

  it("never makes a locked placement longer, and names the placement's lock", () => {
    const editor = new Queue();
    editor.draft = draft(WITH_SWIM, ["1,2,", "1,,"]);
    editor.server = editor.draft.schedule;
    editor.lockBase = new Set([P2]);
    const longer = {
      day: 0,
      group: 0,
      first: 2,
      before: [""],
      after: ["^A:a1"]
    };

    expect(editor.commit([longer], "Swim runs 2 periods", null)).toBe(false);

    expect(editor.refuseLocked).toHaveBeenCalledWith({
      day: 0,
      group: 0,
      block: 1
    });
    expect(editor.saveRuns).not.toHaveBeenCalled();
  });

  it("never sends a waiting edit over a lock the director saw, whatever queued it", async () => {
    const editor = new Queue();
    editor.lockBase = new Set();
    const runs = editor.toServerRuns([SOCCER_AT_P2]);
    editor.stepSeq = 1;
    editor.history.record({ id: 1, runs, label: "Soccer" });
    editor.queue = [
      {
        edit: { runs },
        key: null,
        label: "Soccer",
        stepId: 1,
        kind: "edit",
        baseLabel: "Soccer",
        seen: new Set([P2])
      }
    ];

    editor.saveNext();
    await flush();

    expect(editor.saveRuns).not.toHaveBeenCalled();
    expect(editor.refuseLocked).toHaveBeenCalledWith({
      day: 0,
      group: 0,
      block: 1
    });
    expect(editor.queue).toEqual([]);
    expect(editor.history.canUndo).toBe(false);
  });

  // LOCK-4.4: the server answers a conflict (GeneratedEdits) when the placement a run makes longer
  // was locked since; the lock is named and nothing else is lost.
  it("names a lock someone put on the placement being made longer, and keeps the rest", async () => {
    const editor = new Queue();
    editor.draft = draft(WITH_SWIM, ["1,2,", "1,,"]);
    editor.server = editor.draft.schedule;
    editor.lockBase = new Set();
    editor.saveRuns.mockResolvedValueOnce({
      ...saved(WITH_SWIM, ["1,2,", "1,,"], [0]),
      locks: [P2]
    });
    const longer = {
      day: 0,
      group: 0,
      first: 2,
      before: [""],
      after: ["^A:a1"]
    };

    expect(editor.commit([longer], "Swim runs 2 periods", null)).toBe(true);
    await flush();

    expect(editor.refuseLocked).toHaveBeenCalledWith({
      day: 0,
      group: 0,
      block: 1
    });
    expect(editor.errors.filter(Boolean)).toEqual([]);
    expect(editor.events).not.toContain("reload");
    expect(editor.conflict).toBeNull();
  });

  it("doesn't work a tool out again for the block before a run it already left out, so it never resends without end", async () => {
    const editor = new Queue();
    editor.draft = draft(WITH_SWIM, ["1,2,", "1,,"]);
    editor.server = editor.draft.schedule;
    editor.lockBase = new Set();
    const answer = held();
    editor.saveRuns.mockReturnValueOnce(answer.promise);
    const longer = {
      day: 0,
      group: 0,
      first: 2,
      before: [""],
      after: ["^A:a1"]
    };
    editor.commit([longer], "Swim runs 2 periods", null);
    // As a tool queues it: Period 2 was already left out as locked.
    editor.queue[0].tool = { kind: "clear", locked: new Set([P2]) };
    answer.answer({
      ...saved(WITH_SWIM, ["1,2,", "1,,"], [0]),
      locks: [P2]
    });
    await flush();

    expect(editor.replanTool).not.toHaveBeenCalled();
    expect(editor.refuseLocked).toHaveBeenCalledWith({
      day: 0,
      group: 0,
      block: 1
    });
    expect(editor.saveRuns).toHaveBeenCalledTimes(1);
  });

  it("lets an Undo take back the director's own step over a Lock they put on it since", async () => {
    const HAND = `${P2}|hand`;
    const editor = new Queue();
    editor.lockBase = new Set();
    editor.saveRuns
      .mockResolvedValueOnce({
        ...saved(WITH_SOCCER, ["1,2,", "1,,"]),
        locks: [HAND]
      })
      .mockResolvedValueOnce({
        ...saved(undefined, ["1,,", "1,,"]),
        locks: []
      });
    editor.commit([SOCCER_AT_P2], "Soccer", null);
    await flush();
    expect(editor.liveLocks).toEqual(new Set([HAND]));
    editor.lockBase = new Set([P2, HAND]);

    const { step, runs } = editor.history.undo();
    editor.send(
      runs,
      `Undone: ${step.label}`,
      null,
      step.id,
      null,
      "undo",
      step.label
    );
    await flush();

    expect(editor.saveRuns).toHaveBeenCalledTimes(2);
    expect(editor.saveRuns.mock.calls[1][0][0].runs[0]).toMatchObject({
      after: [""],
      locksBefore: ["3"],
      locksAfter: ["1"]
    });
    expect(editor.refuseLocked).not.toHaveBeenCalled();
  });
});

// The host reads the week again as soon as nothing is held, so a gap here loses what waits.
describe("held through a change that a lock stops", () => {
  /** The editor telling its host each time it is held or free. */
  class Told extends Queue {
    constructor() {
      super();
      this.told = [];
      this.isBuilt = true;
    }
    tell() {
      if (!this.isBuilt) {
        return;
      }
      const isHeld =
        this.saving ||
        this.queue.length > 0 ||
        !!this.conflict ||
        this.waits > 0;
      if (this.told.at(-1) !== isHeld) {
        this.told.push(isHeld);
      }
    }
    get queue() {
      return this._queue;
    }
    set queue(value) {
      this._queue = value;
      this.tell();
    }
    get saving() {
      return this._saving;
    }
    set saving(value) {
      this._saving = value;
      this.tell();
    }
    get conflict() {
      return this._conflict;
    }
    set conflict(value) {
      this._conflict = value;
      this.tell();
    }
  }

  it("a lock on a cell that can't be found: the change is asked about or sent, with no moment free between", async () => {
    const editor = new Told();
    editor.lockBase = new Set();
    const first = held();
    const second = held();
    editor.saveRuns
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    editor.commit([SOCCER_AT_P2], "Soccer", null);
    editor.commit([SWIM_AT_LUNCH], "Swim", null);
    // The second was made over a lock the director saw, on a row the week no longer has.
    const [sending, waiting] = editor.queue;
    editor.queue = [sending, { ...waiting, seen: new Set([LUNCH]) }];
    editor.locate = () => null;
    editor.told = [];
    first.answer(saved(WITH_SOCCER, ["1,2,", "1,,"]));
    await flush();
    expect(editor.saveRuns).toHaveBeenCalledTimes(2);
    expect(editor.told).toEqual([true]);
    second.answer(saved(WITH_SOCCER, ["1,2,", "1,,"]));
    await flush();
    expect(editor.told).toEqual([true, false]);
    expect(editor.waits).toBe(0);
  });

  it("an answer to a question already answered does nothing", () => {
    const editor = new Told();
    const act = jest.fn();
    editor.told = [];
    answerQuestion(editor, act);
    editor.handleKeepTheirs();
    editor.handleUseYours();
    expect(act).not.toHaveBeenCalled();
    expect(editor.saveRuns).not.toHaveBeenCalled();
    expect(editor.told).toEqual([]);
    expect(editor.waits).toBe(0);
  });
});

// Review of #641: the step is said as what was being done, in the editor's words (CORE-6.25).
describe("doingOf (CORE-6.25)", () => {
  it("CORE-6.25: a step's label reads as what was being done", () => {
    expect(doingOf("Placed Swim · Bunk 1 · Monday · Period 2")).toBe(
      "placing Swim for Bunk 1, Monday, Period 2"
    );
    expect(doingOf("Moved Swim to Bunk 1 · Tuesday · Period 3")).toBe(
      "moving Swim to Bunk 1, Tuesday, Period 3"
    );
    expect(doingOf("Cleared Swim · Bunk 1 · Monday")).toBe(
      "clearing Swim, Bunk 1, Monday"
    );
    expect(doingOf('Add "Drama" to activities')).toBe(
      'adding "Drama" to activities'
    );
    expect(doingOf("Rainy Monday")).toBe("your change (Rainy Monday)");
  });
});
