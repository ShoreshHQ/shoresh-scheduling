// The editor's lock rule (locks.js foldRun) against the server's (GeneratedEdits.lock): the
// cases are read from the Apex test that runs them on the server (GeneratedEditLocksTest
// LOCK_CASES), and each must leave the same marks here. A change to either rule, or to the
// cases, fails one side or the other.
import { readFileSync } from "fs";
import { join } from "path";
import { keysOfMark, markAt } from "c/scheduleViews";
import { slots } from "../slotEdits";
import { foldRun, lockKey, lockedChange, noteRows } from "../locks";
import { day } from "./data/draftFixture";

const APEX = readFileSync(
  join(__dirname, "..", "..", "..", "classes", "GeneratedEditLocksTest.cls"),
  "utf8"
);
const DAY = "2026-06-29";
// The same items, in the same order, as the Apex test's grid.
const ITEMS = [
  { kind: "F", id: "f1", name: "Flagpole", gone: false },
  { kind: "A", id: "a1", name: "Swim", gone: false },
  { kind: "F", id: "f2", name: "Chapel", gone: false },
  { kind: "A", id: "a2", name: "Boating", gone: false }
];

/** The case lines of a list (LOCK_CASES, GATE_CASES), as the Apex test has them. */
function cases(name = "LOCK_CASES") {
  const list = APEX.match(
    new RegExp(`${name} = new List<String>\\{([\\s\\S]*?)\\};`)
  );
  return [...list[1].matchAll(/'([^']*)'/g)].map((m) => m[1]);
}

function words(text) {
  return text ? text.split(" ") : [];
}
// How a cell's mark is written after its number: "2" locked, "2h" changed by hand, "2b" both.
const SAID = { "": "", 1: "", 2: "h", 3: "b" };
/** The keys of a cell as the cases write it, in a set of locks. */
function keysOf(cell) {
  const [, group, block, said] = cell.match(/^(?:(g2):)?(\d)([hb]?)$/);
  const key = lockKey(DAY, group || "g1", `t${block}`);
  return keysOfMark(key, { "": "1", h: "2", b: "3" }[said]);
}
const setOf = (cells) => new Set(words(cells).flatMap(keysOf));

/** The runs as the editor sends them, on Bunk 1's row, each from what the one before left. */
function runsOf(week, runTexts) {
  const now = slots(week[0], 0);
  const runs = runTexts.map((text) => {
    const [at, rest] = text.split("|");
    const first = Number(at) - 1;
    const after = rest.split("+");
    const run = {
      day: DAY,
      groupId: "g1",
      firstBlockId: `t${first + 1}`,
      before: now.slice(first, first + after.length),
      after,
      blockIds: after.map((_, i) => `t${first + i + 1}`)
    };
    after.forEach((slot, i) => {
      now[first + i] = slot;
    });
    return run;
  });
  noteRows(week, runs);
  return runs;
}

/** The first locked cell the runs would alter, by the editor's gate, as the Apex test writes it. */
function gateAnswer(row, locked, runTexts, target) {
  const week = [day(DAY, ITEMS, [row, ",,"])];
  const runs = runsOf(week, runTexts);
  // An Undo or Redo is not asked (the save queue leaves it out).
  const kept = target === "-" ? lockedChange(setOf(locked), runs, week) : null;
  return kept ? kept.blockId.slice(1) : "-";
}

/** The cells with a mark after the runs, by the editor's rule, written as the Apex test writes them. */
function editorAnswer(row, locked, runTexts, target) {
  const week = [day(DAY, ITEMS, [row, ",,"])];
  const runs = runsOf(week, runTexts);
  const restore = target === "-" ? undefined : setOf(target);
  const after = runs.reduce(
    (state, run) => foldRun(state, run, restore),
    setOf(locked)
  );
  return ["g1", "g2"]
    .flatMap((g) =>
      [1, 2, 3]
        .map((b) => [b, markAt(after, lockKey(DAY, g, `t${b}`))])
        .filter(([, mark]) => mark !== "")
        .map(([b, mark]) => `${g === "g1" ? "" : "g2:"}${b}${SAID[mark]}`)
    )
    .join(" ");
}

describe("the editor's lock rule is the server's (GeneratedEditLocksTest)", () => {
  it("reads the server's cases", () => {
    expect(cases().length).toBeGreaterThanOrEqual(25);
  });

  it.each(cases().map((line) => [line.split(";")[0], line]))(
    "%s",
    (name, line) => {
      const [, row, locked, runs, target, expected] = line
        .split(";")
        .map((part) => part.trim());
      expect(editorAnswer(row, locked, runs.split(" / "), target)).toBe(
        expected
      );
    }
  );
});

// LOCK-4.13
describe("the editor's lock gate is the server's (GeneratedEditLocksTest GATE_CASES)", () => {
  it("reads the server's cases", () => {
    expect(cases("GATE_CASES").length).toBeGreaterThanOrEqual(13);
  });

  it.each(cases("GATE_CASES").map((line) => [line.split(";")[0], line]))(
    "%s",
    (name, line) => {
      const [, row, locked, runs, target, expected] = line
        .split(";")
        .map((part) => part.trim());
      expect(gateAnswer(row, locked, runs.split(" / "), target)).toBe(expected);
    }
  );
});
