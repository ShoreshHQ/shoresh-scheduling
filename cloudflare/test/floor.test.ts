/**
 * What a build says of the week imported before it (GEN-8.23), from the core's `generate` answer to
 * the words kept with the week: each of the rulebook's imported weeks, asked the way a browser asks.
 * What is kept and said is the rulebook's own answer (rulebook/cases/why/floor.json), Salesforce's.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  generateRequest,
  whyOfBuilt,
  whyOfKept,
  type BuiltWeek
} from "../../screens/records/generate.ts";
import {
  notes as notesShape,
  type Day,
  type Notes
} from "../../screens/records/records.ts";
import { readAs } from "../../screens/records/shape.ts";
import { campOf } from "../local/made-up.ts";
import { answerTo } from "./engine.ts";
import { weekCases, workCounts } from "./rulebook.ts";

interface Said {
  readonly floorReason: string | null;
  readonly notes: Notes;
}

const { cases } = JSON.parse(
  readFileSync(
    path.resolve(import.meta.dirname, "../../rulebook/cases/why/floor.json"),
    "utf8"
  )
) as { cases: { id: string; why: { state: Said } }[] };
const wanted = new Map(cases.map(({ id, why }) => [id, why.state]));

describe("what a build says of the week imported before it", () => {
  const kinds = new Set<string | undefined>();
  for (const { id, ask } of weekCases("floor.json", workCounts())) {
    it(id, () => {
      const want = wanted.get(id);
      assert.ok(want);
      const { camp: asked } = JSON.parse(ask) as {
        camp: Record<string, unknown>;
      };
      const { imported = [], importedName = null, mode, ...rest } = asked;
      const made = campOf(rest);
      assert.ok("camp" in made, JSON.stringify(made));
      const { camp } = made;
      const built = answerTo(
        generateRequest(camp, 1, mode === "fillOpen" ? mode : "full", {
          name: importedName as string | null,
          days: (imported as { dateValue: string }[]).map((day) => ({
            ...day,
            date: day.dateValue
          })) as unknown as Day[]
        })
      ) as BuiltWeek;

      const said = answerTo(whyOfBuilt(camp, 1, built)) as Said;
      assert.deepEqual(said.notes.floor, want.notes.floor);
      assert.equal(said.floorReason, want.floorReason);
      assert.equal(said.floorReason, built.floor.reason, "the build says so");

      // Kept with the week, and said the same once it is opened again.
      const notes = notesShape(said.notes, "notes");
      const again = answerTo(
        whyOfKept({ ...camp, schedule: { ...camp.schedule, option: 1, notes } })
      ) as Said;
      assert.equal(again.floorReason, want.floorReason);
      kinds.add(notes.floor?.kind);
    });
  }

  it("in each of its kinds, and nothing when there is nothing to say", () => {
    assert.deepEqual(kinds, new Set([undefined, "emptier", "frame"]));
  });

  it("from a code: a build's sentence isn't one, so it doesn't compile there", () => {
    type Kind = NonNullable<Notes["floor"]>["kind"];
    const taken: BuiltWeek["floor"]["reason"] extends Kind | null
      ? true
      : false = false;
    assert.equal(taken, false);
  });

  it("and kept only as a build could have said it", () => {
    const emptier = { kind: "emptier", name: "2026", built: 5, imported: 9 };
    const isKept = (floor: object): boolean =>
      "answer" in
      readAs(notesShape, { v: 1, open: [], blank: [], floor, cut: 0 });
    const frame = { ...emptier, kind: "frame", imported: null };
    assert.ok(isKept(emptier) && isKept(frame));
    for (const wrong of [
      { ...emptier, imported: null },
      { ...frame, imported: 9 },
      { ...emptier, kind: "Built 5 of 9" },
      { ...emptier, kind: "constructor" },
      { ...emptier, built: -1 },
      { ...emptier, imported: -1 }
    ]) {
      assert.ok(!isKept(wrong), JSON.stringify(wrong));
    }
  });
});
