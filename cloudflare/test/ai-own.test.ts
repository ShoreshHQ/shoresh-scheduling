/**
 * An AI on a camp of its own, over the real Worker and the camp's own object (door/web-shelf.ts): what it
 * changes is there for the next page, someone else's save is never laid over, and a camp that can't be read
 * is never worked on as an empty one.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { asFile, campWithTimes } from "../app/camps.ts";
import type { FromServer } from "../app/door/shared/errors.ts";
import type { Shelf } from "../app/door/shared/shelf.ts";
import { aiOn } from "./ai-door.ts";
import { different, heldIn } from "./ai-kept.ts";
import { ask, ownCampOver } from "./app-doors.ts";
import { startPlace, type Place } from "./place.ts";

const { UNREAD } = await import("../app/door/shared/kept.ts");
const { openWebShelf } = await import("../app/door/web-shelf.ts");

let place: Place;
before(async () => {
  place = await startPlace();
});
after(() => place.stop());

const ABOUT = { week: "Week 1", program: "Day Camp", screen: "Manual Build" };
const PUT_ARCHERY = {
  week: "Week 1",
  schedule: "Manual Build",
  group: "Badgers",
  day: "Day 1",
  time: "Period 1",
  was: "Open",
  activity: "Archery"
};

/** A camp on the Worker with its week begun blank on Manual Build; each `open` is another page's shelf. */
async function begun(name: string) {
  const { send } = place.campNamed(name);
  const open = (): Promise<Shelf> => openWebShelf(place.server().url, send);
  const { camp, rows } = asFile(campWithTimes("medium"));
  await (
    await open()
  ).keep({ camp, isCampNew: true, rows, file: null, all: () => rows });
  const ai = aiOn(null, await open());
  await ask("ManualBuildController.startBlankWeek", {
    programId: "p2",
    weekId: "w2"
  });
  const heldThere = async () => heldIn(ownCampOver(await open()), ABOUT);
  return { ai, open, heldThere };
}

describe("an AI on a camp of its own", () => {
  it("changes a cell, and the next page to open the camp finds it", async () => {
    const { ai, heldThere } = await begun("ai-own");
    const was = await heldThere();
    const { said, isRefused } = await ai.does(
      "change_schedule_cell",
      PUT_ARCHERY
    );
    assert.equal(isRefused, false, said);
    const { group, day, time, was: had, activity } = PUT_ARCHERY;
    assert.deepEqual(different(was, await heldThere()), [
      `${group} · ${day} · ${time}: ${had} → ${activity}`
    ]);
  });

  it("keeps nothing over what someone else saved first, and says so", async () => {
    const { ai, open, heldThere } = await begun("ai-second");
    await (
      await open()
    ).keep({
      camp: null,
      isCampNew: false,
      rows: [
        { kind: "campNamed", id: "camp", row: { id: "camp", name: "Theirs" } }
      ],
      file: null,
      all: () => []
    });
    const theirs = await heldThere();
    const { said } = await ai.does("change_schedule_cell", PUT_ARCHERY);
    assert.equal(ai.answers.at(-1)?.status, 409, said);
    assert.deepEqual(different(theirs, await heldThere()), []);
  });

  it("is refused a camp whose records can't be read, and keeps nothing", async (t) => {
    t.mock.method(console, "error", () => undefined);
    let kept = 0;
    const ai = aiOn(null, {
      had: null,
      isLost: true,
      isForgetful: false,
      started: 0,
      keep: () => {
        kept += 1;
        return Promise.resolve();
      },
      clear: () => Promise.reject(new Error("never cleared"))
    });
    for (const [name, input] of [
      ["list_seasons", {}],
      ["change_schedule_cell", PUT_ARCHERY]
    ] as const) {
      const { said, isRefused } = await ai.does(name, input);
      assert.equal(isRefused, true);
      assert.ok(said.startsWith(UNREAD), said);
    }
    assert.throws(
      () => ai.camps.camp.copied(),
      (error: FromServer) => error.body.message === UNREAD
    );
    assert.equal(kept, 0);
  });
});
