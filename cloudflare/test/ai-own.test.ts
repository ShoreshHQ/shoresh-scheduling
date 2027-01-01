/**
 * An AI on a camp of its own, over the real Worker and the camp's own object (door/web-shelf.ts): what it
 * changes is there for the next page, each request starts from the camp as it is there by then, someone else's
 * save is never laid over, and a camp that can't be read is never worked on as an empty one.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { asFile, campWithTimes } from "../app/camps.ts";
import type { FromServer } from "../app/door/shared/errors.ts";
import type { Shelf } from "../app/door/shared/shelf.ts";
import { OWNER, SCHEDULER } from "../local/server.ts";
import { onTheList } from "../local/tables.ts";
import { theyBuild, theyPut } from "./ai-camps.ts";
import { aiOnOwn } from "./ai-door.ts";
import { different, heldIn } from "./ai-kept.ts";
import { ask, ownCampOver } from "./app-doors.ts";
import type { Send } from "../../screens/records/web.ts";
import { ABOUT_THE_PERSON } from "../../screens/week/failures.ts";
import { startPlace, type Place } from "./place.ts";

const { UNREAD } = await import("../app/door/shared/kept.ts");
const { NEWER, openWebShelf, UNREACHED } =
  await import("../app/door/web-shelf.ts");

let place: Place;
before(async () => {
  place = await startPlace(undefined, { GO_BACK: "on" });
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

const { week, schedule } = PUT_ARCHERY;
const OUR_CELL = "Badgers · Day 1 · Period 1";
/** What to do on a page is left out. */
const [SIGN_IN = "?"] = (ABOUT_THE_PERSON["signInNeeded"] ?? "?").split(" If ");
const THEIR_CELL = ["Badgers", "Day 2", "Period 3"] as const;
const DRAFT = { week, schedule };

const WEEK_ON = { programId: "p2", weekId: "w2" };

/** A camp on the Worker; `begin` starts its week blank on Manual Build, and each `open` is another page's shelf. */
async function campOn(name: string) {
  const local = place.campNamed(name);
  /** `isCut`: each save gets there and its answer doesn't come back. `isDown`: nothing gets there. `isSignedOut`: the sign-in ended. */
  const line = { isCut: false, isDown: false, isSignedOut: false };
  const send: Send = async (address, init) => {
    if (line.isDown) {
      throw new TypeError("Failed to fetch");
    }
    const reply = await local.send(address, {
      ...init,
      headers: {
        ...(init.headers as Record<string, string>),
        "cf-access-jwt-assertion": line.isSignedOut
          ? ""
          : place.server().access.signIn(SCHEDULER)
      }
    });
    if (line.isCut && address.endsWith("/camp/save")) {
      throw new TypeError("Failed to fetch");
    }
    return reply;
  };
  const open = (): Promise<Shelf> => openWebShelf(place.server().url, send);
  await local.run(onTheList(SCHEDULER, "scheduler"));
  const { camp, rows } = asFile(campWithTimes("medium"));
  await (
    await open()
  ).keep({ camp, isCampNew: true, rows, file: null, all: () => rows });
  const ai = await aiOnOwn(open);
  const begin = () => ask("ManualBuildController.startBlankWeek", WEEK_ON);
  const heldThere = async () => heldIn(ownCampOver(await open()), ABOUT);
  /** Another page opens the camp and saves. */
  const theirSave = async (name: string): Promise<void> =>
    (await open()).keep({
      camp: null,
      isCampNew: false,
      rows: [{ kind: "campNamed", id: "camp", row: { id: "camp", name } }],
      file: null,
      all: () => []
    });
  return { ai, begin, heldThere, line, local, theirSave };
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

  it("reads what someone else saved since its last request, and its next change is kept with theirs", async () => {
    const { ai, begin, heldThere } = await campOn("ai-after-them");
    await begin();
    const was = await heldThere();
    const first = await ai.does("read_week_draft", DRAFT);
    await theyPut(ai, "Manual Build", THEIR_CELL, "Music");
    const second = await ai.does("read_week_draft", DRAFT);
    assert.equal(second.isRefused, false, second.said);
    assert.notEqual(second.said, first.said);
    const { said, isRefused } = await ai.does(
      "change_schedule_cell",
      PUT_ARCHERY
    );
    assert.equal(isRefused, false, said);
    assert.deepEqual(different(was, await heldThere()).sort(), [
      `${OUR_CELL}: Open → Archery`,
      `${THEIR_CELL.join(" · ")}: Open → Music`
    ]);
  });

  it("starts again when someone saves while it works, and keeps both", async () => {
    const { ai, begin, heldThere, theirSave } = await campOn("ai-meanwhile");
    await begin();
    let times = 0;
    ai.fetching = async () => {
      times += 1;
      if (times === 1) {
        await theirSave("Theirs");
      }
    };
    const { said, isRefused } = await ai.does(
      "change_schedule_cell",
      PUT_ARCHERY
    );
    assert.equal(isRefused, false, said);
    assert.equal(times, 2);
    const held = await heldThere();
    assert.match(held.get("campNamed camp") ?? "", /Theirs/);
    assert.equal(held.get(OUR_CELL), "Archery");
  });

  it("keeps nothing when someone saves each time it tries, and says so", async () => {
    const { ai, begin, heldThere, theirSave } = await campOn("ai-second");
    await begin();
    let times = 0;
    ai.fetching = async () => {
      times += 1;
      await theirSave(`Theirs ${String(times)}`);
    };
    const { said } = await ai.does("change_schedule_cell", PUT_ARCHERY);
    assert.equal(ai.answers.at(-1)?.status, 409, said);
    const held = await heldThere();
    assert.match(held.get("campNamed camp") ?? "", /Theirs 2/);
    assert.equal(held.get(OUR_CELL), "Open");
  });

  it("tries a change whose save got no answer only once, as it may have been done", async () => {
    const { ai, begin, heldThere, line } = await campOn("ai-no-answer-once");
    await begin();
    let times = 0;
    ai.fetching = () => {
      times += 1;
      return Promise.resolve();
    };
    line.isCut = true;
    const { said } = await ai.does("change_schedule_cell", PUT_ARCHERY);
    line.isCut = false;
    assert.equal(ai.answers.at(-1), null, said);
    assert.equal(times, 1);
    assert.equal((await heldThere()).get(OUR_CELL), "Archery");
  });

  it("is refused at its next read once its person is taken off the camp's list", async () => {
    const { ai, begin, local } = await campOn("ai-taken-off");
    await begin();
    const before = await ai.does("read_week_draft", DRAFT);
    assert.equal(before.isRefused, false, before.said);
    await local.run({ query: `DELETE FROM "person"`, values: [] });
    for (const [name, input] of [
      ["read_week_draft", DRAFT],
      ["list_seasons", {}],
      ["change_schedule_cell", PUT_ARCHERY]
    ] as const) {
      const { said, isRefused } = await ai.does(name, input);
      assert.equal(isRefused, true);
      assert.ok(said.includes(ABOUT_THE_PERSON["notOnTheList"] ?? "?"), said);
    }
  });

  it("is refused a change, a lock and an Undo from before the camp was put back, though the week counts the same", async () => {
    const { ai, local } = await campOn("ai-put-back");
    await theyBuild();
    const built = { week, schedule: "Generated Schedule" };
    const seenNow = async (): Promise<string> => {
      const { said } = await ai.does("read_week_draft", built);
      return /"seen":\s*"([^"]+)"/.exec(said)?.[1] ?? "";
    };
    const put = { ...PUT_ARCHERY, ...built };
    const first = await ai.does("change_schedule_cell", {
      ...put,
      seen: await seenNow()
    });
    assert.equal(first.isRefused, false, first.said);
    const seen = await seenNow();
    const { url, access } = place.server();
    await local.send(`${url}/local/keep-now`, { method: "POST" });
    await wait(5);
    const to = new Date().toISOString();
    await wait(5);
    const goBack = async (): Promise<void> => {
      const back = await local.send(`${url}/camp/go-back`, {
        method: "POST",
        headers: { "cf-access-jwt-assertion": access.signIn(OWNER) },
        body: JSON.stringify({ to })
      });
      assert.equal(back.status, 200, await back.text());
    };
    await goBack();
    const countIn = (one: string): string | undefined => one.split(".").at(-1);
    const fresh = await seenNow();
    assert.equal(countIn(fresh), countIn(seen));
    const lock = {
      ...built,
      group: "Badgers",
      day: "Day 1",
      time: "Period 1"
    };
    const refusedAsChanged = async (name: string, input: object) => {
      const { said } = await ai.does(name, input, () => "yes");
      assert.equal(ai.answers.at(-1)?.status, 409, `${name}: ${said}`);
    };
    await refusedAsChanged("lock_cells", { ...lock, seen });
    await refusedAsChanged("change_schedule_cell", {
      ...put,
      was: "Archery",
      activity: "Music",
      seen
    });
    await refusedAsChanged("undo_last_change", built);
    // One from between two put-backs is no better.
    await goBack();
    await refusedAsChanged("lock_cells", { ...lock, seen: fresh });
    const again = await ai.does("lock_cells", {
      ...lock,
      seen: await seenNow()
    });
    assert.equal(again.isRefused, false, again.said);
  });

  it("is told why when the camp can't be opened, with no page to reload", async () => {
    const { ai, line, local } = await campOn("ai-not-opened");
    line.isDown = true;
    const unreached = await ai.does("list_seasons");
    assert.ok(unreached.said.includes(UNREACHED), unreached.said);
    line.isDown = false;
    line.isSignedOut = true;
    const signedOut = await ai.does("list_seasons");
    assert.ok(signedOut.said.includes(SIGN_IN), signedOut.said);
    assert.doesNotMatch(signedOut.said, /reload|just did/i);
    line.isSignedOut = false;
    await local.run({
      query: `UPDATE "keptCamp" SET "format" = 2`,
      values: []
    });
    const newer = await ai.does("list_seasons");
    assert.ok(newer.isRefused);
    assert.ok(newer.said.includes(NEWER.replace(" Reload the page.", "")));
    assert.doesNotMatch(newer.said, /reload/i);
  });

  it("reads the camp again first, after a save on the same page got no answer", async () => {
    const { ai, begin, line } = await campOn("ai-unsure");
    line.isCut = true;
    await assert.rejects(
      begin(),
      (error: FromServer) => error.kind === "noAnswer"
    );
    line.isCut = false;
    // It was done, so the week is there to read.
    const heard = await ai.does("read_week_draft", DRAFT);
    assert.equal(heard.isRefused, false, heard.said);
  });

  it("is refused a camp whose records can't be read, and keeps nothing", async (t) => {
    t.mock.method(console, "error", () => undefined);
    let kept = 0;
    const ai = await aiOnOwn(() =>
      Promise.resolve({
        had: null,
        isLost: true,
        isForgetful: false,
        started: 0,
        keep: () => {
          kept += 1;
          return Promise.resolve();
        },
        clear: () => Promise.reject(new Error("never cleared"))
      })
    );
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
