/**
 * A camp at the top of Shoresh's size (bench/big-camp.ts): it is saved and opened, what its elective
 * actions cost in rows written, what is too big to keep, and what is said when a day's limit is reached.
 * Times and memory are `npm run camp:measure`'s.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { KeptCampRow } from "../../screens/records/kept-camp.ts";
import type { KeptCamp } from "../../screens/records/setup-in-memory.ts";
import type { Send } from "../../screens/records/web.ts";
import type { FromServer } from "../app/door/shared/errors.ts";
import type { Shelf } from "../app/door/shared/shelf.ts";
import { summer, wholeRows, wholeSave } from "../bench/big-camp.ts";
import type { LocalCamp } from "../local/camp.ts";
// First of the app's: it says where the app's `c/` names are.
import "./app-doors.ts";
import { SCHEDULER } from "../local/server.ts";
import { startPlace, type Place } from "./place.ts";

const web = await import("../app/door/web-shelf.ts");

let place: Place;
before(async () => {
  place = await startPlace();
});
after(() => place.stop());

const one = summer(1, true);

interface Saved {
  readonly answer?: { readonly revision: number };
  readonly failure?: { readonly problem?: { readonly says: string } };
}

async function save(local: LocalCamp, body: object): Promise<Saved> {
  const response = await local.send(`${place.server().url}/camp/save`, {
    method: "POST",
    body: JSON.stringify(body)
  });
  return (await response.json()) as Saved;
}

async function saved(local: LocalCamp, body: object): Promise<number> {
  const reply = await save(local, body);
  assert.ok(reply.answer, JSON.stringify(reply));
  return reply.answer.revision;
}

const open = (send: Send): Promise<Shelf> =>
  web.openWebShelf(place.server().url, send);

/** What the page opened holds of each row. */
const rowsOf = (shelf: Shelf): unknown[] =>
  ((shelf.had?.rows ?? []) as KeptCampRow[]).map(({ kind, id, row }) => ({
    kind,
    id,
    row
  }));
const asHeld = (rows: readonly KeptCampRow[]): unknown[] =>
  rows.map(({ kind, id, row }) => ({ kind, id, row }));

const byKey = (rows: unknown[]): string[] =>
  rows.map((row) => JSON.stringify(row)).sort();

describe("a large camp", () => {
  it("one save that carries a whole 600-camper camp, 8 weeks of choices included, is kept and read back", async () => {
    const local = place.camp();
    assert.ok(
      one.imported.filter(({ kind }) => kind === "campers").length >= 600
    );
    const body = wholeSave(0, one);
    assert.ok(Buffer.byteLength(JSON.stringify(body)) > 8 * 1024 * 1024);
    await saved(local, body);
    const shelf = await open(local.send);
    assert.deepEqual(byKey(rowsOf(shelf)), byKey(asHeld(wholeRows(one))));
    assert.deepEqual((shelf.had?.camp as KeptCamp).schedules, one.weeks);
  });

  it("several summers are opened in pieces, in the order first kept, and from the start again when saved meanwhile", async () => {
    const local = place.camp();
    const summers = [one, summer(2), summer(3, true)];
    let from = 0;
    for (const each of summers) {
      from = await saved(local, wholeSave(from, each));
    }
    const replies: number[] = [];
    let meanwhile: (() => Promise<unknown>) | null = null;
    const send: Send = async (address, init) => {
      const response = await local.send(address, init);
      replies.push((await response.clone().arrayBuffer()).byteLength);
      const then = meanwhile;
      if (then !== null) {
        meanwhile = null;
        await then();
      }
      return response;
    };
    const shelf = await open(send);
    const all = summers.flatMap((each) => asHeld(wholeRows(each)));
    assert.deepEqual(byKey(rowsOf(shelf)), byKey(all));
    assert.equal((shelf.had?.camp as KeptCamp).schedules.length, 24);
    assert.ok(replies.length > 4, String(replies.length));
    // No reply holds the camp whole.
    assert.ok(Math.max(...replies) < 8 * 1024 * 1024, String(replies));
    // Campers were saved summer after summer, and are read in that order.
    const campers = (rows: unknown[]): string[] =>
      (rows as { kind: string; id: string }[])
        .filter(({ kind }) => kind === "campers")
        .map(({ id }) => id);
    assert.deepEqual(campers(rowsOf(shelf)), campers(all));

    const added: KeptCampRow = {
      format: 1,
      kind: "campNamed",
      id: "camp",
      bundle: null,
      row: { id: "camp", name: "Saved meanwhile" }
    };
    meanwhile = () =>
      saved(local, { from, saveId: "meanwhile", camp: null, rows: [added] });
    const again = await open(send);
    assert.deepEqual(byKey(rowsOf(again)), byKey([...all, ...asHeld([added])]));
  });

  it("Import, Assign, Finalize and Clear each write few rows of the day's 100,000", async () => {
    const local = place.camp();
    let from = 0;
    let saves = 0;
    const cost = async (
      rows: readonly KeptCampRow[],
      camp: object | null = null
    ): Promise<number> => {
      const done = await local.count("keep", {
        from,
        saveId: `action-${String(++saves)}`,
        camp,
        rows
      });
      assert.ok(done.reply.answer, JSON.stringify(done.reply));
      from = (done.reply.answer as { revision: number }).revision;
      return done.rowsWritten;
    };
    const imported = await cost(one.imported);
    const week = (rows: readonly KeptCampRow[]): KeptCampRow[] =>
      rows.filter(({ bundle, id }) =>
        `${bundle ?? ""} ${id}`.includes("week-1-s1")
      );
    const assigned = await cost(week(one.assigned));
    const finalized = await cost(week(one.finalized));
    const cleared = await cost(week(one.cleared));
    // A camper is a row each, so the first Import of a summer is the dear one.
    assert.ok(imported <= 700, `Import wrote ${String(imported)}`);
    assert.ok(assigned <= 10, `Assign wrote ${String(assigned)}`);
    assert.ok(finalized <= 15, `Finalize wrote ${String(finalized)}`);
    assert.ok(cleared <= 15, `Clear wrote ${String(cleared)}`);
  });

  it("a kept import file too big to store is refused in its own words, and nothing is changed", async () => {
    const local = place.camp();
    const shelf = await open(local.send);
    const file = { id: "import-1", text: "x".repeat(2_000_000) };
    await assert.rejects(
      shelf.keep({
        camp: null,
        isCampNew: false,
        rows: [{ kind: "importFiles", id: file.id, row: file }],
        file: null,
        all: () => []
      }),
      (error) => {
        assert.equal((error as FromServer).body.message, web.FILE_TOO_BIG);
        return true;
      }
    );
    assert.equal((await open(local.send)).had, null);
  });
});

describe("a day's limit on the free account", () => {
  /** Refused with the time it works again, whatever that is said in. */
  const saysWhen = (error: unknown): boolean => {
    assert.equal(
      (error as FromServer).body.message,
      web.dayLimitSays(Date.now())
    );
    return true;
  };
  const aRow = {
    camp: null,
    isCampNew: false,
    rows: [
      { kind: "campNamed" as const, id: "camp", row: { id: "camp", name: "A" } }
    ],
    file: null,
    all: () => []
  };

  it("says the next midnight UTC in the person's own time", () => {
    const at = Date.parse("2026-07-06T15:30:00Z");
    const midnight = new Date("2026-07-07T00:00:00Z").toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit"
    });
    assert.ok(web.dayLimitSays(at).includes(midnight), web.dayLimitSays(at));
  });

  it("a save past the rows written a day says when it works again, and nothing is changed", async () => {
    const local = place.camp();
    const shelf = await open(local.send);
    await local.fail("rows-written");
    await assert.rejects(shelf.keep(aRow), saysWhen);
    await local.fail(null);
    assert.equal((await open(local.send)).had, null);
  });

  it("a camp that can't be started for the day says so too, to its owner and to anyone else", async () => {
    const local = place.camp();
    const spent =
      (more: Record<string, string>): Send =>
      (address, init) =>
        local.send(address, {
          ...init,
          headers: {
            ...Object.fromEntries(new Headers(init.headers)),
            ...more,
            "x-local-cut": "day-limit"
          }
        });
    await assert.rejects(open(spent({})), saysWhen);
    // Anyone but the owner is looked up in the camp's own list first.
    const { access } = place.server();
    await assert.rejects(
      open(spent({ "cf-access-jwt-assertion": access.signIn(SCHEDULER, 60) })),
      saysWhen
    );
  });

  it("so does Cloudflare's own page once the day's requests are used up", async () => {
    await assert.rejects(
      open(() =>
        Promise.resolve(new Response("error code: 1027", { status: 429 }))
      ),
      saysWhen
    );
  });
});
