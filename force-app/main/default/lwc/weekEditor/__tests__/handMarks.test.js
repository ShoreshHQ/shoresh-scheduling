// A cell changed by hand, told apart from a locked one (LOCK-1.1, LOCK-4.1, LOCK-5.2). Nothing writes
// the marks yet, so each week here comes with them: "1" locked, "2" changed by hand, "3" both.
import { createElement } from "lwc";
import WeekEditor from "c/weekEditor";
import { buildTerms } from "c/terms";
import { nsRecord } from "test-support/namespace";
import { flush } from "test-support/flush";
import { inverse } from "c/undo";
import { handEdit, lockTargetOf, undoOf } from "../handEditSave";
import {
  foldRun,
  isLockedAt,
  lockedOnly,
  lockedSince,
  locksAfterSave,
  locksOfWeek,
  marks,
  newlyLocked,
  runsAsSent,
  seenAgain
} from "../locks";
import { WITH_SOCCER, WITH_SWIM, draft, schedule } from "./data/draftFixture";

// Bunk 1 on Monday: Period 2 and Lunch.
const P2 = "2026-06-29|g1|t2";
const LUNCH = "2026-06-29|g1|t3";
const BY_HAND = (key) => `${key}|hand`;
const RUN = { day: "2026-06-29", groupId: "g1", blockIds: ["t1", "t2", "t3"] };

/** The week with Monday's marks for Bunk 1. */
function marked(row, items = WITH_SWIM, rows = ["1,2,", "1,,"]) {
  const week = schedule(items, rows);
  week.days[0].locks = [row, ",,"];
  week.days[1].locks = [];
  return week;
}
const locksOf = (row, ...more) => locksOfWeek(marked(row, ...more).days);
const at = (block) => ({ day: 0, group: 0, block });

// Bunk 1's Period 2: Swim there, given Soccer.
const SOCCER_OVER_SWIM = {
  day: 0,
  group: 0,
  first: 1,
  before: ["A:a1"],
  after: ["A:a3"]
};

describe("the four marks, read and sent", () => {
  it("come back as they were saved, whichever they are", () => {
    expect(marks(locksOf("1,2,3"), RUN)).toEqual(["1", "2", "3"]);
    expect(marks(locksOf(",,"), RUN)).toEqual(["", "", ""]);
  });

  it("only 1 and 3 are locked; 2 is changed by hand, and 3 is both", () => {
    const week = marked("1,2,3").days;
    const locks = locksOfWeek(week);
    expect([0, 1, 2].map((b) => isLockedAt(week, locks, at(b)))).toEqual([
      true,
      false,
      true
    ]);
    expect([...lockedOnly(locks)].sort()).toEqual(
      ["2026-06-29|g1|t1", LUNCH].sort()
    );
    expect(lockedOnly(null)).toEqual(new Set());
  });
});

describe("a hand edit over a cell changed by hand", () => {
  it("is made, naming the mark it saw; over 1 or 3 it is refused", () => {
    const week = marked(",2,");
    const seen = locksOfWeek(week.days);
    const edit = handEdit([SOCCER_OVER_SWIM], week.days, seen);
    expect(edit.locked).toBeUndefined();
    expect(runsAsSent(edit.runs, seen)[0].locksBefore).toEqual(["2"]);
    for (const mark of ["1", "3"]) {
      const kept = marked(`,${mark},`);
      expect(
        handEdit([SOCCER_OVER_SWIM], kept.days, locksOfWeek(kept.days)).locked
      ).toEqual(at(1));
    }
  });

  it("marks what it places as changed by hand, never locked, and frees what it clears", () => {
    const week = marked(",2,");
    const seen = locksOfWeek(week.days);
    expect(handEdit([SOCCER_OVER_SWIM], week.days, seen).locks.after).toEqual(
      new Set([BY_HAND(P2)])
    );
    expect(
      handEdit([SOCCER_OVER_SWIM], week.days, new Set()).locks.after
    ).toEqual(new Set([BY_HAND(P2)]));
    const cleared = { ...SOCCER_OVER_SWIM, after: [""] };
    expect(handEdit([cleared], week.days, seen).locks.after).toEqual(new Set());
  });

  it("names the mark of the cell before, when it makes that one longer", () => {
    const week = marked(",2,");
    const seen = locksOfWeek(week.days);
    const longer = {
      day: 0,
      group: 0,
      first: 2,
      before: [""],
      after: ["^A:a1"]
    };
    const { runs } = handEdit([longer], week.days, seen);
    expect(runsAsSent(runs, seen)[0].previousLock).toBe("2");
    // Never taken for a lock put there since.
    expect(newlyLocked(seen, runsAsSent(runs, seen), week.days)).toBeNull();
  });
});

// LOCK-5.2
describe("Undo and Redo of an edit over a cell changed by hand", () => {
  const week = marked(",2,").days;
  const seen = locksOfWeek(week);
  const edit = handEdit([SOCCER_OVER_SWIM], week, seen);
  const step = {
    id: 1,
    sent: edit.runs,
    before: edit.locks.before,
    after: edit.locks.after
  };

  it("Undo leaves it changed by hand again, never blank", () => {
    const { runs, locks } = undoOf(step, edit.locks.after, new Map());
    expect(runs[0]).toMatchObject({
      after: ["A:a1"],
      locksBefore: ["2"],
      locksAfter: ["2"]
    });
    expect(locks).toEqual(new Set([BY_HAND(P2)]));
  });

  it("Undo of a clear does the same", () => {
    const clear = handEdit([{ ...SOCCER_OVER_SWIM, after: [""] }], week, seen);
    const { runs } = undoOf(
      { ...step, sent: clear.runs, after: clear.locks.after },
      clear.locks.after,
      new Map()
    );
    expect(runs[0]).toMatchObject({ locksBefore: [""], locksAfter: ["2"] });
  });

  it("a Lock the person chose since stays, and the cell is changed by hand again under it", () => {
    const { runs } = undoOf(
      step,
      new Set([P2, BY_HAND(P2)]),
      new Map([[P2, 1]])
    );
    expect(runs[0].locksAfter).toEqual(["3"]);
  });

  it("Redo leaves what the edit left", () => {
    const target = lockTargetOf(step, 1, "redo", seen, new Map());
    expect(target).toEqual(new Set([BY_HAND(P2)]));
    const [run] = runsAsSent(edit.runs, seen, target);
    expect(run).toMatchObject({ locksBefore: ["2"], locksAfter: ["2"] });
  });

  it("the locks after it are the whole marks it left, both ways", () => {
    const back = inverse(edit.runs)[0];
    expect(foldRun(new Set([P2]), back, new Set([BY_HAND(P2)]))).toEqual(
      new Set([BY_HAND(P2)])
    );
    expect(
      foldRun(new Set([BY_HAND(P2)]), back, new Set([P2, BY_HAND(P2)]))
    ).toEqual(new Set([P2, BY_HAND(P2)]));
    expect(foldRun(new Set([P2, BY_HAND(P2)]), back, new Set())).toEqual(
      new Set()
    );
  });
});

describe("someone else changed a mark since", () => {
  const entry = (before) => ({
    seen: before,
    edit: { runs: [{ ...RUN, blockIds: ["t2"], before: [""], after: [""] }] }
  });

  it("changed by hand isn't a lock that came since", () => {
    expect(lockedSince(locksOf(",2,"), entry(new Set()))).toEqual(new Set());
    expect(lockedSince(locksOf(",3,"), entry(new Set()))).toEqual(
      new Set([P2])
    );
  });

  it("a cell seen locked and changed by hand is not one locked since, nor is the one before it", () => {
    const { days } = marked(",3,3");
    const run = {
      ...RUN,
      firstBlockId: "t3",
      blockIds: ["t3"],
      before: [""],
      after: [""]
    };
    const seen = { ...run, locksBefore: ["3"] };
    expect(newlyLocked(locksOfWeek(days), [seen], days)).toBeNull();
    const longer = { ...seen, after: ["^A:a1"], previousLock: "3" };
    expect(newlyLocked(locksOfWeek(days), [longer], days)).toBeNull();
    const changed = { ...longer, previousLock: "2" };
    expect(newlyLocked(locksOfWeek(days), [changed], days)).toMatchObject({
      block: -1,
      blockId: "t2"
    });
  });

  it("what was seen follows a mark that came or went, and a lock taken off, on this edit's cells alone", () => {
    expect(seenAgain(locksOf(",2,2"), entry(new Set()))).toEqual({
      seen: new Set([BY_HAND(P2)]),
      unlocked: false
    });
    expect(seenAgain(locksOf(",,"), entry(new Set([BY_HAND(P2)])))).toEqual({
      seen: new Set(),
      unlocked: false
    });
    expect(
      seenAgain(locksOf(",2,"), entry(new Set([P2, BY_HAND(P2)])))
    ).toEqual({ seen: new Set([BY_HAND(P2)]), unlocked: true });
    expect(seenAgain(locksOf(",2,"), entry(new Set([BY_HAND(P2)])))).toBeNull();
    expect(seenAgain(null, entry(new Set()))).toBeNull();
    expect(seenAgain(locksOf(",2,"), { ...entry(null) })).toBeNull();
  });

  it("a save's answer gives every mark of the week it sent", () => {
    const result = { conflicts: [], schedule: marked(",2,3") };
    expect(locksAfterSave(new Set(), entry(new Set()), result)).toEqual(
      new Set([BY_HAND(P2), LUNCH, BY_HAND(LUNCH)])
    );
  });
});

describe("on the grid", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  async function render(row, saveRuns = jest.fn(), rows = ["1,2,", "1,,"]) {
    const element = createElement("c-week-editor", { is: WeekEditor });
    element.terms = buildTerms([
      { term: "Group", singular: "Bunk", plural: "Bunks", isCustom: true }
    ]);
    element.setup = nsRecord({ activities: [], locations: [] });
    element.weekName = "Week 1";
    element.programName = "Main";
    element.saveRuns = saveRuns;
    element.locks = [...locksOf(row, WITH_SWIM, rows)];
    document.body.appendChild(element);
    element.show(draft(WITH_SWIM, rows), true);
    await flush();
    return element;
  }
  const q = (element, selector) => element.shadowRoot.querySelector(selector);
  const cell = (element, key) =>
    q(element, '[data-id="edit-grid"]').shadowRoot.querySelector(
      `[data-cell="${key}"]`
    );
  async function press(target, key) {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, composed: true })
    );
    await flush();
  }

  // GEN-9.7: nothing about a hand edit is on the grid, not even on hover (Greg, 2026-10-25).
  it("a cell changed by hand, or cleared by hand, is drawn exactly as any other", async () => {
    const drawn = async (row) => {
      const element = await render(row);
      return ["0-1", "0-2"].map((key) => cell(element, key));
    };
    const plain = await drawn(",,");
    const alike = (cells) => cells.map((one, i) => one.isEqualNode(plain[i]));
    expect(alike(await drawn(",2,2"))).toEqual([true, true]);
    expect(alike(await drawn(",1,1"))).toEqual([false, false]);
  });

  it("one also locked has its padlock and Locked, as any locked cell", async () => {
    const element = await render(",3,");
    expect(
      cell(element, "0-1").querySelector('[data-id="lock-words"]').textContent
    ).toBe("Locked");
    expect(cell(element, "0-1").title).toBe("Swim");
  });

  it("an activity held over the grid is offered a cell cleared by hand, never one locked empty", async () => {
    const offered = async (row) => {
      const element = await render(row);
      q(element, "c-build-palette").dispatchEvent(
        new CustomEvent("pickactivity", { detail: { id: "a3" } })
      );
      await flush();
      return q(element, '[data-id="edit-grid"]').held.fits;
    };
    const plain = await offered(",,");
    expect(plain).toContain("0-2");
    expect(await offered(",,2")).toEqual(plain);
    expect(await offered(",,1")).toEqual(plain.filter((k) => k !== "0-2"));
  });

  it("a longer activity held over the grid is offered where it would cover a cell cleared by hand, never one locked empty", async () => {
    // Boating takes two time blocks: it is dropped on Period 2 and runs into Lunch.
    const offered = async (row) => {
      const element = await render(row, jest.fn(), ["1,,", "1,,"]);
      q(element, "c-build-palette").dispatchEvent(
        new CustomEvent("pickactivity", { detail: { id: "a2" } })
      );
      await flush();
      return q(element, '[data-id="edit-grid"]').held.fits;
    };
    expect(await offered(",,")).toContain("0-1");
    expect(await offered(",,2")).toContain("0-1");
    expect(await offered(",2,2")).toContain("0-1");
    expect(await offered(",,1")).not.toContain("0-1");
  });

  // Someone else's mark came to a cell that holds the same as this screen shows, so the edit is saved
  // with no question asked: the answer says which marks it found (marksFound), and Undo puts them back.
  it.each([
    ["the same activity, changed by hand", "1,2,", false],
    ["a cell cleared by hand, Open here too", "1,,", false],
    ["the same activity, Undo pressed while it saves", "1,2,", true],
    ["a cell cleared by hand, Undo pressed while it saves", "1,,", true]
  ])("over %s: Undo leaves the mark they put there", async (_, row, waits) => {
    const mark = "2";
    const items = [
      ...WITH_SWIM,
      { kind: "A", id: "a3", name: "Soccer", gone: false }
    ];
    let release = () => {};
    const released = new Promise((resolve) => {
      release = resolve;
    });
    if (!waits) {
      release();
    }
    const saveRuns = jest
      .fn()
      .mockReturnValueOnce(
        released.then(() => ({
          status: "saved",
          conflicts: [],
          schedule: marked(",2,", items, ["1,3,", "1,,"]),
          marksFound: [
            { dateValue: "2026-06-29", groupId: "g1", blockId: "t2", mark }
          ]
        }))
      )
      .mockResolvedValue({
        status: "saved",
        conflicts: [],
        schedule: marked(`,${mark},`, items, [row, "1,,"])
      });
    const element = await render(",,", saveRuns, [row, "1,,"]);
    element.show(draft(items, [row, "1,,"]), true);
    await flush();
    await press(cell(element, "0-1"), "Enter");
    const input = q(element, '[data-id="slot-input"]');
    input.value = "soccer";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    q(element, '[data-id="undo"]').click();
    await flush();
    release();
    await flush();
    expect(saveRuns).toHaveBeenCalledTimes(2);
    expect(saveRuns.mock.calls[1][0][0].runs[0]).toMatchObject({
      locksBefore: ["2"],
      locksAfter: [mark]
    });
  });

  // Greg, 2026-12-27: no padlock on a hand edit, and it changes by hand like any other cell.
  it("a cell placed by hand has no padlock, at once and after the save, and is changed again without Unlock", async () => {
    const answer = (row, locks) => ({
      status: "saved",
      conflicts: [],
      schedule: marked(locks, WITH_SOCCER, [row, "1,,"])
    });
    let release;
    const saveRuns = jest
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () => resolve(answer("1,2,", ",2,"));
          })
      )
      .mockResolvedValue(answer("1,,", ",,"));
    const element = await render(",,", saveRuns, ["1,,", "1,,"]);
    const padlock = () =>
      cell(element, "0-1").querySelector('[data-id="lock-words"]');
    await press(cell(element, "0-1"), "Enter");
    const input = q(element, '[data-id="slot-input"]');
    input.value = "soccer";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    expect(cell(element, "0-1").textContent).toContain("Soccer");
    expect(padlock()).toBeNull();
    release();
    await flush();
    expect(padlock()).toBeNull();
    await press(cell(element, "0-1"), "Delete");
    expect(saveRuns).toHaveBeenCalledTimes(2);
    expect(saveRuns.mock.calls[1][0][0].runs[0]).toMatchObject({
      after: [""],
      locksBefore: ["2"]
    });
  });

  it("an event put over cells changed by hand names them, and one Undo puts each back with its mark", async () => {
    const saveRuns = jest.fn().mockResolvedValue({
      status: "saved",
      conflicts: [],
      schedule: marked(
        ",2,2",
        [...WITH_SWIM, { kind: "S", id: "ev1", name: "Color War" }],
        ["1,3,^", "1,,"]
      )
    });
    const element = await render(",2,2", saveRuns, ["1,2,", "1,,"]);
    element.setup = nsRecord({
      activities: [],
      locations: [],
      special: { specialEvents: [{ Id: "ev1", Name: "Color War" }] }
    });
    await flush();
    const grid = q(element, '[data-id="edit-grid"]');
    grid.dispatchEvent(
      new CustomEvent("cellfocus", { detail: { key: "0-1" } })
    );
    await flush();
    grid.dispatchEvent(
      new CustomEvent("cellselect", { detail: { key: "0-2", extend: true } })
    );
    await flush();
    q(element, "c-build-palette").dispatchEvent(
      new CustomEvent("pickevent", { detail: { id: "ev1" } })
    );
    await flush();
    const line = q(element, '[data-id="tool-notice"]');
    expect(line.textContent).toContain(
      "Replaced 2 changed by hand: Swim · Bunk 1 · Monday; Cleared by hand · Bunk 1 · Monday."
    );
    line.querySelector("button").click();
    await flush();
    expect(saveRuns).toHaveBeenCalledTimes(2);
    expect(saveRuns.mock.calls[1][0][0].runs).toEqual([
      expect.objectContaining({
        after: ["A:a1", ""],
        locksBefore: ["2", "2"],
        locksAfter: ["2", "2"]
      })
    ]);
    expect(q(element, '[data-id="tool-notice"]')).toBeNull();
  });

  // Soccer placed in Period 2 and Swim at Lunch, both undone. Someone else then puts Soccer at
  // Lunch, which comes with the first Redo's save, so the second Redo is asked about.
  it.each(["1", "2", "3"])(
    "Redo, then Use Yours over what someone else put there marked %s: Undo gives back their activity and its mark",
    async (mark) => {
      const items = [
        ...WITH_SOCCER,
        { kind: "A", id: "a1", name: "Swim", gone: false }
      ];
      const answer = (row, locks, conflicts = []) => ({
        status: "saved",
        conflicts,
        schedule: marked(locks, items, [row, "1,,"])
      });
      const saveRuns = jest
        .fn()
        .mockResolvedValueOnce(answer("1,2,", ",2,"))
        .mockResolvedValueOnce(answer("1,2,3", ",2,2"))
        .mockResolvedValueOnce(answer("1,2,", ",2,"))
        .mockResolvedValueOnce(answer("1,,", ",,"))
        .mockResolvedValueOnce(answer("1,2,2", `,2,${mark}`))
        .mockResolvedValueOnce(answer("1,2,2", `,2,${mark}`, [0]))
        .mockResolvedValueOnce(answer("1,2,3", ",2,2"))
        .mockResolvedValue(answer("1,2,2", `,2,${mark}`));
      const element = await render(",,", saveRuns, ["1,,", "1,,"]);
      const place = async (key, name) => {
        await press(cell(element, key), "Enter");
        const input = q(element, '[data-id="slot-input"]');
        input.value = name;
        input.dispatchEvent(new CustomEvent("input"));
        await flush();
        await press(input, "Enter");
      };
      const click = async (id) => {
        q(element, `[data-id="${id}"]`).click();
        await flush();
      };
      await place("0-1", "soccer");
      await place("0-2", "swim");
      await click("undo");
      await click("undo");
      await click("redo");
      await click("redo");
      await click("use-yours");
      await click("undo");
      const [[last]] = saveRuns.mock.calls.at(-1);
      expect(last.runs).toEqual([
        expect.objectContaining({
          blockIds: ["t3"],
          after: ["A:a3"],
          locksBefore: ["2"],
          locksAfter: [mark]
        })
      ]);
    }
  );

  it("Use Yours over a cell they changed by hand: Undo leaves it as they had it, marked", async () => {
    const theirs = marked(",2,", WITH_SOCCER);
    const yours = marked(",2,");
    const saveRuns = jest
      .fn()
      .mockResolvedValueOnce({
        status: "saved",
        conflicts: [0],
        schedule: theirs
      })
      .mockResolvedValue({ status: "saved", conflicts: [], schedule: yours });
    const element = await render(",,", saveRuns, ["1,,", "1,,"]);
    await press(cell(element, "0-1"), "Enter");
    const input = q(element, '[data-id="slot-input"]');
    input.value = "swim";
    input.dispatchEvent(new CustomEvent("input"));
    await flush();
    await press(input, "Enter");
    q(element, '[data-id="use-yours"]').click();
    await flush();
    q(element, '[data-id="undo"]').click();
    await flush();
    expect(saveRuns).toHaveBeenCalledTimes(3);
    expect(saveRuns.mock.calls[2][0][0].runs[0]).toMatchObject({
      after: ["A:a3"],
      locksBefore: ["2"],
      locksAfter: ["2"]
    });
  });

  it("a tool worked out again around someone else's change still clears a cell they changed by hand, and leaves one they locked", async () => {
    const clearedAround = async (mark) => {
      const theirs = marked(
        `,${mark},`,
        [...WITH_SWIM, { kind: "A", id: "a3", name: "Soccer", gone: false }],
        ["1,2,3", "1,,"]
      );
      const cleared = marked(",,", theirs.days[0].items, ["1,,3", "1,,"]);
      const saveRuns = jest
        .fn()
        .mockResolvedValueOnce({
          status: "saved",
          conflicts: [0],
          schedule: theirs
        })
        .mockResolvedValue({
          status: "saved",
          conflicts: [],
          schedule: cleared
        });
      const element = await render(",,", saveRuns, ["1,2,2", "1,,"]);
      element.runTool({
        kind: "clear",
        dates: ["2026-06-29"],
        name: "Monday"
      });
      await flush();
      const keep = q(element, '[data-id="keep-theirs"]');
      if (keep) {
        keep.click();
        await flush();
      }
      const undo = q(element, '[data-id="undo"]');
      if (!undo.disabled) {
        undo.click();
        await flush();
      }
      return saveRuns.mock.calls
        .slice(1)
        .flatMap(([[{ runs }]]) => runs)
        .map((run) => [run.blockIds, run.after, run.locksAfter]);
    };
    // The clear, then its Undo, which leaves the cell as they had it.
    expect(await clearedAround("2")).toEqual([
      [["t2"], [""], undefined],
      [["t2"], ["A:a1"], ["2"]]
    ]);
    expect(await clearedAround("1")).toEqual([]);
  });

  it("is cleared with one key, then Undo asks for it back as it was", async () => {
    const saveRuns = jest
      .fn()
      .mockResolvedValueOnce({
        status: "saved",
        conflicts: [],
        schedule: marked(",,", WITH_SWIM, ["1,,", "1,,"])
      })
      .mockResolvedValueOnce({
        status: "saved",
        conflicts: [],
        schedule: marked(",2,")
      });
    const element = await render(",2,", saveRuns);
    await press(cell(element, "0-1"), "Delete");
    expect(saveRuns.mock.calls[0][0][0].runs[0]).toMatchObject({
      after: [""],
      locksBefore: ["2"]
    });
    q(element, '[data-id="undo"]').click();
    await flush();
    expect(saveRuns.mock.calls[1][0][0].runs[0]).toMatchObject({
      after: ["A:a1"],
      locksBefore: [""],
      locksAfter: ["2"]
    });
    expect(cell(element, "0-1").title).toBe("Swim");
  });

  /** The week as saved, its first change made with the keyboard, then undone. */
  async function madeThenUndone(element, make) {
    await make();
    q(element, '[data-id="undo"]').click();
    await flush();
    await flush();
  }
  const answers = (conflicts, week) => ({
    status: "saved",
    conflicts,
    schedule: week
  });

  it("an Undo refused because someone else cleared the same cell by hand is sent again, their mark named and kept", async () => {
    const saveRuns = jest
      .fn()
      .mockResolvedValueOnce(answers([], marked(",,", WITH_SWIM, ["1,,"])))
      // Meanwhile they filled and cleared the same cell: it is Open still, and marked.
      .mockResolvedValueOnce(answers([0], marked(",2,", WITH_SWIM, ["1,,"])))
      .mockResolvedValueOnce(answers([], marked(",2,")));
    const element = await render(",,", saveRuns);
    await madeThenUndone(element, () => press(cell(element, "0-1"), "Delete"));
    expect(saveRuns).toHaveBeenCalledTimes(3);
    expect(saveRuns.mock.calls[2][0][0].runs[0]).toMatchObject({
      after: ["A:a1"],
      locksBefore: ["2"],
      locksAfter: ["2"]
    });
  });

  it("an Undo of a cell someone else locked since isn't sent again: their lock stays, and is said", async () => {
    const saveRuns = jest
      .fn()
      .mockResolvedValueOnce(answers([], marked(",2,", WITH_SOCCER)))
      .mockResolvedValue(answers([0], marked(",3,", WITH_SOCCER)));
    const element = await render(",,", saveRuns);
    await madeThenUndone(element, async () => {
      await press(cell(element, "0-1"), "Enter");
      const input = q(element, '[data-id="slot-input"]');
      input.value = "soccer";
      input.dispatchEvent(new CustomEvent("input"));
      await flush();
      await press(input, "Enter");
    });
    expect(saveRuns).toHaveBeenCalledTimes(2);
    expect(cell(element, "0-1").textContent).toContain("Soccer");
    expect(
      cell(element, "0-1").querySelector('[data-id="lock-words"]')
    ).not.toBeNull();
    expect(element.shadowRoot.textContent).toContain("Locked");
  });
});
