// A hand edit from its runs to saved and held for Undo (handEditSave.js): the runs, the lock gate,
// the locks either side, the stamp as sent and the locks an Undo leaves, which the week editor's
// save queue and the AI's connector (connect/cells.js, connect/undo.js) share, and the Undo the
// connector holds (LOCK-4.13, API-1.14, API-1.38).
import {
  handEdit,
  heldEdit,
  lockTargetOf,
  locksAround,
  undoOf
} from "../handEditSave";
import { LIMIT } from "c/undo";
import { lockKey, runsAsSent } from "../locks";
import { inverse } from "c/undo";
import { serverRunsOf } from "../handEdits";
import { WITH_SOCCER, schedule } from "./data/draftFixture";

// Bunk 1 on Monday: Period 2 is "date|groupId|blockId" P2, Lunch LUNCH.
const P2 = "2026-06-29|g1|t2";
const LUNCH = "2026-06-29|g1|t3";
// The mark of a cell changed by hand, beside its lock.
const P2_BY_HAND = `${P2}|hand`;
const week = () => schedule(WITH_SOCCER).days;
// Bunk 1, Monday: Soccer in Period 2, made from an Open cell.
const SOCCER_AT_P2 = {
  day: 0,
  group: 0,
  first: 1,
  before: [""],
  after: ["A:a3"]
};

describe("handEdit: the runs sent, the lock gate and the locks either side", () => {
  it("refuses an edit over a locked cell, naming the cell in the runs' own places", () => {
    const edit = handEdit([SOCCER_AT_P2], week(), new Set([P2]));
    expect(edit).toEqual({ locked: { day: 0, group: 0, block: 1 } });
  });

  it("sends Manual Build's runs as they are: no locks to stamp or keep", () => {
    const edit = handEdit([SOCCER_AT_P2], week(), null);
    expect(edit.runs).toEqual(serverRunsOf([SOCCER_AT_P2], week()));
    expect(runsAsSent(edit.runs, null)).toBe(edit.runs);
    expect(edit.locks).toBeNull();
  });

  it("stamps the locks the director saw, and marks what it places changed by hand", () => {
    const seen = new Set([LUNCH]);
    const edit = handEdit([SOCCER_AT_P2], week(), seen);
    expect(edit.runs[0]).toMatchObject({
      day: "2026-06-29",
      groupId: "g1",
      firstBlockId: "t2",
      blockIds: ["t2"]
    });
    expect(edit.runs[0].locksBefore).toBeUndefined();
    const [sent] = runsAsSent(edit.runs, seen);
    expect(sent.locksBefore).toEqual([""]);
    expect(sent.locksAfter).toBeUndefined();
    expect(edit.locks.before).toBe(seen);
    expect([...edit.locks.after].sort()).toEqual([P2_BY_HAND, LUNCH].sort());
  });

  it("locksAround is null with no locks, and folds the runs otherwise", () => {
    const { runs } = handEdit([SOCCER_AT_P2], week(), null);
    expect(locksAround(null, runs)).toBeNull();
    expect([...locksAround(new Set(), runs).after]).toEqual([P2_BY_HAND]);
  });
});

describe("the locks an Undo or Redo leaves", () => {
  // The step changed whether Period 2 is locked; Lunch stayed unlocked.
  const record = { before: new Set(), after: new Set([P2]) };

  it("takes off the lock the step brought, on Undo", () => {
    const target = lockTargetOf(record, 3, "undo", new Set([P2]), new Map());
    expect(target.has(P2)).toBe(false);
  });

  it("puts back the step's lock, on Redo", () => {
    const target = lockTargetOf(record, 3, "redo", new Set(), new Map());
    expect(target.has(P2)).toBe(true);
  });

  it("keeps a lock the director chose from the Lock menu since the step", () => {
    const chosen = new Map([[P2, 3]]);
    const target = lockTargetOf(record, 3, "undo", new Set([P2]), chosen);
    expect(target.has(P2)).toBe(true);
  });

  it("leaves every cell the step didn't change as it is now", () => {
    const target = lockTargetOf(
      record,
      3,
      "undo",
      new Set([P2, LUNCH]),
      new Map()
    );
    expect([...target]).toEqual([LUNCH]);
  });

  it("is null for an edit, and for a step with no locks kept", () => {
    expect(lockTargetOf(record, 3, "edit", new Set(), new Map())).toBeNull();
    expect(lockTargetOf(undefined, 3, "undo", new Set(), new Map())).toBeNull();
  });
});

describe("heldEdit and undoOf: a saved hand edit, held and taken back", () => {
  it("holds the runs and locks, the screen's history limit, and a rainy day's marks from before", () => {
    const edit = handEdit([SOCCER_AT_P2], week(), new Set());
    const held = heldEdit(
      edit,
      [{ day: "2026-06-29", cells: ["g1|t2"] }],
      ["g2|t3"]
    );
    expect(held.sent).toBe(edit.runs);
    expect(held.before).toBe(edit.locks.before);
    expect(held.after).toBe(edit.locks.after);
    expect(held.rain).toEqual([{ day: "2026-06-29", cells: ["g2|t3"] }]);
    expect(held.limit).toBe(LIMIT);
    expect(LIMIT).toBe(50);
  });

  it("holds Manual Build's edit without locks or rain", () => {
    const held = heldEdit(handEdit([SOCCER_AT_P2], week(), null));
    expect([held.before, held.after, held.rain]).toEqual([null, null, null]);
  });

  it("undoes Manual Build's edit by its runs back, with no locks", () => {
    const held = heldEdit(handEdit([SOCCER_AT_P2], week(), null));
    expect(undoOf({ id: 1, ...held }, null, new Map())).toEqual({
      runs: inverse(held.sent),
      locks: null
    });
  });

  it("undoes an edit held with locks by its runs back alone when no week locks are held now", () => {
    const held = heldEdit(handEdit([SOCCER_AT_P2], week(), new Set()));
    expect(undoOf({ id: 1, ...held }, null, new Map())).toEqual({
      runs: inverse(held.sent),
      locks: null
    });
  });

  it("undoes an edit with its runs back, the mark it brought taken off", () => {
    const held = heldEdit(handEdit([SOCCER_AT_P2], week(), new Set()));
    const undo = undoOf({ id: 1, ...held }, held.after, new Map());
    expect(undo.runs[0]).toMatchObject({
      before: ["A:a3"],
      after: [""],
      locksBefore: ["2"],
      locksAfter: [""]
    });
    expect([...undo.locks]).toEqual([]);
  });

  it("keeps a lock a Lock or Unlock chose since the edit", () => {
    const held = heldEdit(handEdit([SOCCER_AT_P2], week(), new Set()));
    const chosen = new Map([[lockKey("2026-06-29", "g1", "t2"), 1]]);
    const locked = new Set([...held.after, P2]);
    const undo = undoOf({ id: 1, ...held }, locked, chosen);
    expect(undo.runs[0].locksAfter).toEqual(["1"]);
    expect([...undo.locks]).toEqual([P2]);
  });

  // LOCK-5.2: someone changed Period 2 by hand since it was read, to what it held.
  it("puts back the mark the save found that wasn't as read", () => {
    const edit = handEdit([SOCCER_AT_P2], week(), new Set());
    const found = [
      { dateValue: "2026-06-29", groupId: "g1", blockId: "t2", mark: "2" }
    ];
    const held = heldEdit(edit, null, null, found);
    const undo = undoOf({ id: 1, ...held }, held.after, new Map());
    expect(undo.runs[0]).toMatchObject({
      locksBefore: ["2"],
      locksAfter: ["2"]
    });
    expect([...undo.locks]).toEqual([P2_BY_HAND]);
  });
});
