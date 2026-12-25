/**
 * Imports in a camp with several seasons, and the copy of a season as an import (Apex SeasonCopier,
 * ImportUndo, ImportUndoAsItWasTest): Undo last import takes the whole copy away, and keeps what a
 * person changed in it. The sentences are the ones Salesforce says, stated here by hand.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/camp.ts";
import { startedFrom } from "../app/door/since.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  hereIn,
  tab
} from "./app-doors.ts";
import { generated } from "./engine.ts";
import {
  byHand,
  named,
  says,
  undid,
  undo,
  type Read,
  type Saved,
  type Undone
} from "./import-asks.ts";

const FIRST = "season";
const ALREADY = "That import was already undone, or it was not found.";
let camp: CampInTab;
let storage: Storage;

const copy = async (from = FIRST, newName = "Next summer"): Promise<string> =>
  (await ask("SeasonSetupController.copySeason", {
    seasonId: from,
    newName,
    newStartDate: "2031-06-23"
  })) as string;
const review = async (seasonId: string): Promise<Read> =>
  (await ask("ImportController.getSetupToReview", {
    seasonId,
    campId: "camp"
  })) as Read;
const lastIn = async (seasonId: string): Promise<string> => {
  const { lastImport } = await review(seasonId);
  assert.ok(lastImport);
  return String(lastImport["Id"]);
};
const undoLastIn = async (
  seasonId: string
): Promise<Undone & { readonly seasonRemoved: boolean }> =>
  (await undo(await lastIn(seasonId))) as Undone & { seasonRemoved: boolean };
const addPlace = async (seasonId: string, name: string): Promise<Saved> =>
  (await ask("ImportController.saveList", {
    plan: JSON.stringify({
      seasonId,
      seen: (await review(seasonId)).seen,
      files: "list.csv",
      records: [
        {
          kind: "Location",
          key: `Location:${name}`,
          fields: { Name: name, GroupsThatFit__c: 2 }
        }
      ]
    })
  })) as Saved;
/** All the camp holds: each season's setup, its weeks, and what every family keeps. */
const everything = async (file: string): Promise<unknown> => {
  const { rows } = JSON.parse(storage.getItem(`app-kept ${file}`) ?? "") as {
    rows: { kind: string; id: string; row: object | null }[];
  };
  return {
    seasons: await camp.seasons(),
    weeks: await camp.weeks(),
    rows: rows
      .filter(({ row }) => row !== null)
      .sort((a, b) => (`${a.kind} ${a.id}` < `${b.kind} ${b.id}` ? -1 : 1))
  };
};

for (const key of ["small", "medium"]) {
  describe(`a copy of a season, undone, in the ${key} camp`, () => {
    const file = fileOf(campWithTimes(key));
    beforeEach(() => {
      storage = tab();
      camp = campInThisTab(file, storage);
      answerWith(doorOver(camp));
    });

    it("takes the whole copy away and leaves the camp as it was", async () => {
      await addPlace(FIRST, "Brand New");
      const before = await everything(file);
      const id = await copy();
      const { lastImport } = await review(id);
      assert.equal(
        lastImport?.["Files__c"],
        `the copy of "${(await camp.setup(FIRST)).season.name}"`
      );
      const undone = await undoLastIn(id);
      undid(undone, { removed: undone.removed });
      assert.ok(undone.removed > 20, String(undone.removed));
      assert.equal(undone.seasonRemoved, true);
      assert.deepEqual(await everything(file), before);
      await assert.rejects(undo(String(lastImport["Id"])), says(ALREADY));
    });
  });
}

describe("a copy of a season that was worked in since", () => {
  let id: string;
  beforeEach(async () => {
    storage = tab();
    camp = campInThisTab(fileOf(campWithTimes("medium")), storage);
    answerWith(doorOver(camp));
    id = await copy();
  });

  it("keeps an activity changed since, what it needs, and the season", async () => {
    const swim = named((await camp.setup(id)).activities, "Swim");
    await byHand("Activity", swim.id, { Length__c: 1 }, { Length__c: 2 });
    const undone = await undoLastIn(id);
    assert.equal(undone.seasonRemoved, false);
    assert.deepEqual(undone.keptEdited, ["Swim"]);
    assert.ok(undone.keptInUse.includes("Next summer"));
    const left = await camp.setup(id);
    assert.deepEqual(
      left.activities.map(({ name }) => name).sort(),
      ["Dance", "Swim"],
      "its rain plan stays with it"
    );
    assert.deepEqual(left.groups, []);
    assert.equal((await review(id)).lastImport, null);
  });

  it("keeps the season for one thing added by hand", async () => {
    await ask("SetupTablesController.saveRow", {
      record: { sobjectType: "StaffMember__c", Season__c: id, Name: "Dana" }
    });
    const undone = await undoLastIn(id);
    assert.equal(undone.seasonRemoved, false);
    assert.deepEqual(undone.keptInUse, ["Next summer"]);
    const left = await camp.setup(id);
    assert.deepEqual(
      left.staffMembers.map(({ name }) => name),
      ["Dana"]
    );
    assert.deepEqual([left.weeks, left.programs, left.locations], [[], [], []]);
  });

  it("keeps a season renamed since, and names it as changed", async () => {
    await byHand("Season", id, { Name: "Next summer" }, { Name: "Later" });
    const undone = await undoLastIn(id);
    assert.deepEqual(undone.keptEdited, ["Later"]);
    assert.equal(undone.seasonRemoved, false);
  });

  it("keeps a season that was copied again, and the later copy is undone on its own", async () => {
    const again = await copy(id, "The summer after");
    const undone = await undoLastIn(id);
    assert.equal(undone.seasonRemoved, false);
    assert.deepEqual(undone.keptInUse, ["Next summer"]);
    assert.equal((await undoLastIn(again)).seasonRemoved, true);
  });

  it("keeps a week built in it, with all that week names", async () => {
    const { programs, weeks } = await camp.setup(id);
    const [program, week] = [programs[0]?.id ?? "", weeks[0]?.id ?? ""];
    const open = await hereIn(camp).opened(program, week);
    const draft = `generated-${program}-${week}`;
    assert.ok(
      "answer" in
        (await camp.records.save({ ...generated(open, 1), season: id }, [
          await startedFrom(camp, draft, week)
        ]))
    );
    const undone = await undoLastIn(id);
    assert.equal(undone.seasonRemoved, false);
    assert.ok(undone.keptInUse.includes(weeks[0]?.name ?? ""));
    assert.equal((await camp.weeks()).length, 1);
    assert.ok((await camp.setup(id)).groups.length > 0);
  });
});

describe("each season's imports", () => {
  beforeEach(() => {
    storage = tab();
    camp = campInThisTab(fileOf(campWithTimes("medium")), storage);
    answerWith(doorOver(camp));
  });

  it("go into the season they are sent for, and each has a last import of its own", async () => {
    const id = await copy();
    const { importId } = await addPlace(FIRST, "Only Here");
    const next = await addPlace(id, "Only There");
    const placesIn = async (season: string): Promise<string[]> =>
      (await camp.setup(season)).locations.map(({ name }) => name);
    assert.ok((await placesIn(FIRST)).includes("Only Here"));
    assert.ok(!(await placesIn(FIRST)).includes("Only There"));
    assert.ok((await placesIn(id)).includes("Only There"));
    assert.deepEqual(
      [await lastIn(FIRST), await lastIn(id)],
      [importId, next.importId]
    );
    undid(await undo(importId), { removed: 1 });
    assert.equal((await review(FIRST)).lastImport, null);
    assert.ok((await placesIn(id)).includes("Only There"));
  });

  it("don't make another season's review out of date", async () => {
    const id = await copy();
    const { seen } = await review(FIRST);
    await addPlace(id, "Only There");
    assert.equal((await review(FIRST)).seen, seen);
  });

  it("offer a copy's items to be updated, and not the first season's", async () => {
    const id = await copy();
    const imported = async (seasonId: string): Promise<readonly string[]> =>
      (
        (await ask("ImportController.getImported", { seasonId })) as {
          untouched: readonly string[];
        }
      ).untouched;
    const { activities, fixedActivities, recurringActivities } =
      await camp.setup(id);
    assert.deepEqual(
      [...(await imported(id))].sort(),
      [...activities, ...fixedActivities, ...recurringActivities]
        .map((one) => one.id)
        .sort()
    );
    assert.deepEqual(await imported(FIRST), []);
  });

  it("are refused in an archived season, and so is their Undo", async () => {
    const { importId } = await addPlace(FIRST, "Brand New");
    const { name } = (await camp.setup(FIRST)).season;
    await ask("SeasonArchive.archive", { seasonId: FIRST });
    const archived = `"${name}" is archived, so it can't be changed. Bring it back first.`;
    await assert.rejects(addPlace(FIRST, "Another"), says(archived));
    await assert.rejects(undo(importId), says(new RegExp(archived)));
    await ask("SeasonArchive.bringBack", { seasonId: FIRST });
    undid(await undo(importId), { removed: 1 });
  });

  it("are gone with a season that is deleted", async () => {
    const id = await copy();
    const importId = await lastIn(id);
    await ask("SeasonSetupController.deleteRecord", { recordId: id });
    assert.deepEqual(camp.kept("imports"), []);
    await assert.rejects(undo(importId), says(ALREADY));
  });
});
