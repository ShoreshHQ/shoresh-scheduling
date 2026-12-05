/**
 * A run as the editor sends it is a run as Shoresh's save takes it (SlotEdits.Run): every field
 * the editor writes is one SlotEdits.Run has, for a hand edit (serverRunOf), its Undo (inverse)
 * and either with its locks (stampLocks). Shoresh reads an AI's runs straight into SlotEdits.Run
 * (RunsBody, CORE-6.22), so a field only one side knows would be dropped there unseen.
 */
import { serverRunOf, serverRunsOf } from "../handEdits";
import { inverse } from "../moves";
import { stampLocks, lockKey } from "../locks";

/** SlotEdits.Run's fields, read from the Apex class itself. */
function apexRunFields() {
  const text = require("fs").readFileSync(
    require("path").join(__dirname, "../../../classes/SlotEdits.cls"),
    "utf8"
  );
  const start = text.indexOf("public class Run {");
  const body = text.slice(start, text.indexOf("public Boolean fits(", start));
  return new Set(
    [...body.matchAll(/public\s+[\w<>]+\s+(\w+)\s*\{\s*get;\s*set;\s*\}/g)].map(
      (match) => match[1]
    )
  );
}

const week = [
  {
    dateValue: "2026-06-29",
    groups: [{ id: "g1" }, { id: "g2" }],
    blocks: [{ id: "b1" }, { id: "b2" }],
    items: [],
    rows: [",", ","]
  }
];

describe("a run as the editor sends it (CORE-6.22)", () => {
  const fields = apexRunFields();

  test("SlotEdits.Run's fields are read from its class", () => {
    expect([...fields].sort()).toEqual(
      [
        "after",
        "before",
        "blockIds",
        "day",
        "firstBlockId",
        "groupId",
        "locksAfter",
        "locksBefore",
        "previousLock"
      ].sort()
    );
  });

  test("a hand edit's run, its Undo's and both with locks have only SlotEdits.Run's fields", () => {
    const sent = serverRunOf(
      { day: 0, group: 1, first: 0, before: ["A:x", ""], after: ["", "A:y"] },
      week
    );
    const back = inverse([sent]);
    const locked = new Set([lockKey("2026-06-29", "g2", "b1")]);
    const stamped = stampLocks([sent], locked);
    const stampedBack = stampLocks(back, locked, new Set());
    for (const run of [sent, ...back, ...stamped, ...stampedBack]) {
      for (const key of Object.keys(run)) {
        expect(fields.has(key)).toBe(true);
      }
    }
    // Every field the editor writes is covered here: the two lock lists only Undo sends, and the
    // lock of the block before a run that makes the placement there longer (LOCK-4.13).
    const [longer] = stampLocks(
      serverRunsOf(
        [{ day: 0, group: 1, first: 1, before: [""], after: ["^A:x"] }],
        week
      ),
      locked,
      new Set()
    );
    expect(longer.previousLock).toBe("1");
    expect(
      [
        ...new Set([...Object.keys(stampedBack[0]), ...Object.keys(longer)])
      ].sort()
    ).toEqual([...fields].sort());
  });
});
