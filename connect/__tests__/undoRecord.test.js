/**
 * The shared Undo record examples (staticresources/UndoRecordExamples.json), which Apex must also
 * pass (AgentUndoRecordTest): each kind of change's record as Salesforce makes it is the one the
 * connector holds and sends back for undo_last_change (API-1.14, API-1.148, API-1.176). Each
 * record goes through the connector's own holding (connect/undo.js), as its answer would.
 */
const fs = require("fs");
const path = require("path");
const undoHeld = require("../undo");

const { records } = JSON.parse(
  fs.readFileSync(
    path.join(
      __dirname,
      "../../force-app/main/default/staticresources/UndoRecordExamples.json"
    ),
    "utf8"
  )
);

const ORG = "camp@example.org";
const MADE = "2026-12-01T15:42:00.000Z";
const byName = new Map(records.map((example) => [example.name, example]));

/** The record as a change's answer carries it: with when it was made. */
function answered(example) {
  return { ...example.record, made: MADE };
}

/** Held as the connector holds an answer's record (client.js, cells.js, week.js). */
function hold(example, back) {
  undoHeld.hold(ORG, answered(example), back);
}

describe("shared Undo record examples", () => {
  beforeEach(() => undoHeld.forgetAll());

  it("has every kind the connector holds", () => {
    expect(new Set(records.map((example) => example.record.kind))).toEqual(
      new Set(["edit", "build", "none", "kept", "lock", "undone"])
    );
  });

  it.each(records.map((example) => [example.name, example]))(
    "%s: the connector holds what Undo needs",
    (name, example) => {
      for (const before of example.connector.after) {
        const first = byName.get(before);
        hold(first, first.connector.back);
      }
      hold(example, example.connector.back);
      const held = undoHeld.heldNow(ORG)[example.record.schedule] ?? null;
      expect(held).toEqual(example.connector.holds);
    }
  );

  it("an answer's record is taken off the answer, the rest kept as it was", () => {
    const example = byName.get("a cell locked");
    const { response, undo } = undoHeld.takeUndo({
      status: 200,
      body: JSON.stringify({ said: "Locked.", undo: answered(example) })
    });
    expect(undo).toEqual(answered(example));
    expect(JSON.parse(response.body)).toEqual({ said: "Locked." });
  });
});

// LOCK-5.2: Unlock takes off the lock alone, so an Undo after it names the cell as it now is.
it.each([
  ["Unlock", false, "2"],
  ["Lock", true, "3"]
])(
  "an AI's %s keeps that a cell was changed by hand",
  async (_, locks, mark) => {
    undoHeld.forgetAll();
    const { undoOf } =
      await import("../../force-app/main/default/lwc/weekEditor/handEditSave");
    const CELL = "2026-06-29|g1|t2";
    const run = {
      day: "2026-06-29",
      groupId: "g1",
      firstBlockId: "t2",
      blockIds: ["t2"],
      before: ["A:a1"],
      after: ["A:a3"]
    };
    const undo = { schedule: "week", label: "Placed Soccer", made: MADE };
    const both = new Set([CELL, `${CELL}|hand`]);
    undoHeld.hold(
      ORG,
      { ...undo, kind: "edit" },
      { sent: [run], before: new Set(), after: both, rain: null, limit: 5 }
    );
    undoHeld.hold(ORG, { ...undo, kind: "lock" }, { keys: [CELL], locks });
    const { runs } = undoHeld.heldNow(ORG, { undoOf }).week;
    expect(runs[0].locksBefore).toEqual([mark]);
  }
);
