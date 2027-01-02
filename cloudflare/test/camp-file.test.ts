/**
 * Save Camp File: one file of all a camp keeps, read from the camp's object (the real Worker), never
 * from a page. The camp saved is the kept sample of the form written now, which holds every kind of row
 * (safe-updates.test.ts sees to that), saved as a page saves.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { KEPT_FORMAT } from "../../screens/records/kept-camp.ts";
import type { Send } from "../../screens/records/web.ts";
import type { KeptCamp } from "../../screens/records/setup-in-memory.ts";
import type { KeptRow } from "../app/door/shared/kept.ts";
import type { LocalCamp } from "../local/camp.ts";
// First of the app's: it says where the app's `c/` names are.
import "./app-doors.ts";
import { startPlace, type Place } from "./place.ts";

const { campFile } = await import("../app/door/camp-file.ts");
const { NEWER, openWebShelf, UNREACHED } =
  await import("../app/door/web-shelf.ts");
const { KeptInTab, UNREAD } = await import("../app/door/shared/kept.ts");
const { KINDS } = await import("../app/door/shared/kept-kinds.ts");

let place: Place;
before(async () => {
  place = await startPlace();
});
after(() => place.stop());

type Fields = Record<string, unknown>;
const without = (kept: Fields): Fields =>
  Object.fromEntries(
    Object.entries(kept).filter(([name]) => name !== "format")
  );

const sample = JSON.parse(
  readFileSync(
    new URL(`./kept-samples/form-${String(KEPT_FORMAT)}.json`, import.meta.url),
    "utf8"
  )
) as {
  camp: { words: Fields };
  seasons: { kept: Fields }[];
  weeks: { kept: Fields }[];
  rows: { kind: string; entries: { id: string; row: object }[] }[];
};
const CAMP = {
  format: 1,
  ...without(sample.camp.words),
  seasons: sample.seasons.map(({ kept }) => without(kept)),
  schedules: sample.weeks.map(({ kept }) => without(kept))
} as unknown as KeptCamp;
const ROWS = sample.rows.flatMap(({ kind, entries }) =>
  entries.map(({ id, row }) => ({ kind, id, row }) as KeptRow)
);

const inOrder = <T extends { kind: string; id: string }>(rows: T[]): T[] =>
  rows.toSorted((a, b) =>
    `${a.kind} ${a.id}`.localeCompare(`${b.kind} ${b.id}`)
  );

/** A page of this camp, which has read all of it. */
async function page(local: LocalCamp) {
  const shelf = await openWebShelf(place.server().url, local.send);
  const kept = new KeptInTab(
    "own",
    shelf,
    () => [],
    () => undefined
  );
  await kept.bring(shelf.had?.apart ?? []);
  return {
    keep: (camp: KeptCamp | null, rows: readonly KeptRow[]) =>
      kept.whole(() => {
        kept.keep(camp, rows);
        return Promise.resolve();
      })
  };
}

async function campHolding(name: string) {
  const local = place.campNamed(name);
  const its = await page(local);
  await its.keep(CAMP, ROWS);
  return { local, ...its };
}

const save = (send: Send) => campFile(place.server().url, send);
interface Saved {
  format: string;
  form: number;
  camp: unknown;
  rows: { kind: string; id: string; row: object }[];
}
const savedFrom = async (send: Send): Promise<Saved> =>
  JSON.parse((await save(send)).text) as Saved;

const renamed = (name: string): KeptRow => {
  const named = ROWS.find(({ kind }) => kind === "campNamed");
  assert.ok(named);
  return { ...named, row: { ...named.row, name } };
};

/** Does `first` before each request for one run's seats, which come after the camp itself. */
const beforeSeats =
  (send: Send, first: () => Promise<void>): Send =>
  async (address, init) => {
    if (typeof init.body === "string" && init.body.includes('"run":{')) {
      await first();
    }
    return send(address, init);
  };

/** The refusal is this one of the app's own, which a screen shows. */
const says =
  (words: string) =>
  (refusal: { body: { message: string } }): boolean =>
    refusal.body.message === words;

describe("Save Camp File", () => {
  it("holds the whole camp and every kind of row, with the form's number", async () => {
    const { local } = await campHolding("whole");
    const file = await savedFrom(local.send);
    assert.equal(file.format, "camp-file");
    assert.equal(file.form, KEPT_FORMAT);
    assert.deepEqual(file.camp, CAMP);
    assert.deepEqual(inOrder(file.rows), inOrder([...ROWS] as Saved["rows"]));
    // Each kind in the order it was first kept, which the screens show.
    for (const kind of Object.keys(KINDS)) {
      const ids = (rows: readonly { kind: string; id: string }[]): string[] =>
        rows.filter((one) => one.kind === kind).map(({ id }) => id);
      assert.deepEqual(ids(file.rows), ids(ROWS), kind);
    }
    assert.deepEqual(
      [...new Set(file.rows.map(({ kind }) => kind))].toSorted(),
      Object.keys(KINDS).toSorted()
    );
  });

  it("is named by the camp's name", async () => {
    const { local, keep } = await campHolding("named");
    await keep(CAMP, [renamed("Maple Grove")]);
    assert.equal((await save(local.send)).campName, "Maple Grove");
  });

  it("leaves out the list of people", async () => {
    const { local } = await campHolding("people");
    const added = await local.send(`${place.server().url}/people/add`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "listed@camp.example", role: "admin" })
    });
    assert.equal(added.status, 200, await added.text());
    const { text } = await save(local.send);
    assert.ok(!text.includes("listed@camp.example"));
    assert.deepEqual(Object.keys(JSON.parse(text) as Saved).toSorted(), [
      "camp",
      "form",
      "format",
      "rows"
    ]);
  });

  it("is what the camp keeps now, whatever an open page still shows", async () => {
    const { local } = await campHolding("another");
    const other = await page(local);
    await other.keep(CAMP, [renamed("Saved Since")]);
    assert.equal((await save(local.send)).campName, "Saved Since");
  });

  it("is read again when someone saves while it is being read", async () => {
    const { local } = await campHolding("meanwhile");
    const other = await page(local);
    let isSaved = false;
    const send = beforeSeats(local.send, async () => {
      if (!isSaved) {
        isSaved = true;
        await other.keep(CAMP, [renamed("Meanwhile")]);
      }
    });
    const { campName, text } = await save(send);
    assert.ok(isSaved);
    assert.equal(campName, "Meanwhile");
    assert.equal((JSON.parse(text) as Saved).rows.length, ROWS.length);
  });

  it("is refused, not saved in part, while the camp won't stand still", async () => {
    const { local } = await campHolding("restless");
    const other = await page(local);
    let saves = 0;
    const send = beforeSeats(local.send, () =>
      other.keep(CAMP, [renamed(`Again ${String(++saves)}`)])
    );
    await assert.rejects(save(send), { kind: "changedSince" });
    assert.ok(saves > 1);
  });

  it("is refused when the camp's records can't be read", async () => {
    const { local } = await campHolding("damaged");
    await local.run({
      query: `UPDATE "keptRow" SET "entries" = replace("entries", '"row":{', '"row":{"odd":1,')
              WHERE "kind" = 'campers'`,
      values: []
    });
    await assert.rejects(save(local.send), says(UNREAD));
  });

  it("is refused when a newer Shoresh saved the camp", async () => {
    const { local } = await campHolding("newer");
    await local.run({
      query: `UPDATE "keptRow" SET "entries" = replace("entries", '"format":${String(KEPT_FORMAT)}', '"format":99')
              WHERE "kind" = 'campers'`,
      values: []
    });
    await assert.rejects(save(local.send), says(NEWER));
  });

  it("says the camp can't be reached when nothing comes back", async () => {
    await assert.rejects(
      save(() => Promise.reject(new TypeError("offline"))),
      says(UNREACHED)
    );
  });
});
