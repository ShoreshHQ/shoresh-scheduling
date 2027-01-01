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
import type { Send } from "../../screens/records/web.ts";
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

const WEEK_ON = { programId: "p2", weekId: "w2" };

/** A camp on the Worker; `begin` starts its week blank on Manual Build, and each `open` is another page's shelf. */
async function campOn(name: string) {
  const local = place.campNamed(name);
  /** While it is, each save gets there and its answer doesn't come back. */
  const line = { isCut: false };
  const send: Send = async (address, init) => {
    const reply = await local.send(address, init);
    if (line.isCut && address.endsWith("/camp/save")) {
      throw new TypeError("Failed to fetch");
    }
    return reply;
  };
  const open = (): Promise<Shelf> => openWebShelf(place.server().url, send);
  const { camp, rows } = asFile(campWithTimes("medium"));
  await (
    await open()
  ).keep({ camp, isCampNew: true, rows, file: null, all: () => rows });
  const ai = aiOn(null, await open());
  const begin = () => ask("ManualBuildController.startBlankWeek", WEEK_ON);
  const heldThere = async () => heldIn(ownCampOver(await open()), ABOUT);
  return { ai, begin, heldThere, line, open };
}

describe("an AI on a camp of its own", () => {
  it("changes a cell, and the next page to open the camp finds it", async () => {
    const { ai, begin, heldThere } = await campOn("ai-own");
    await begin();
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

  it("takes in what someone else saved first, and makes the change beside theirs", async () => {
    const { ai, begin, open, heldThere } = await campOn("ai-second");
    await begin();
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
    const { said, isRefused } = await ai.does(
      "change_schedule_cell",
      PUT_ARCHERY
    );
    assert.equal(isRefused, false, said);
    const { group, day, time, was: had, activity } = PUT_ARCHERY;
    assert.deepEqual(different(theirs, await heldThere()), [
      `${group} · ${day} · ${time}: ${had} → ${activity}`
    ]);
  });

  it("reads the camp again first, after a save on the same page got no answer", async () => {
    const { ai, begin, line } = await campOn("ai-unsure");
    line.isCut = true;
    await assert.rejects(
      begin(),
      (error: FromServer) => error.kind === "noAnswer"
    );
    line.isCut = false;
    const { week, schedule } = PUT_ARCHERY;
    // It was done, so the week is there to read.
    const heard = await ai.does("read_week_draft", { week, schedule });
    assert.equal(heard.isRefused, false, heard.said);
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
