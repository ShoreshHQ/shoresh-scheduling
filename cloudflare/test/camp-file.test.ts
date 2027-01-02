/**
 * Open Camp File puts it back, and refuses one that is damaged or newer.
 * Save Camp File: one file of all a camp keeps, read from the camp's object (the real Worker), never
 * from a page. The camp saved is the kept sample of the form written now, which holds every kind of row
 * (safe-updates.test.ts sees to that), saved as a page saves.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import {
  KEPT_FORMAT,
  type KeptCampRow
} from "../../screens/records/kept-camp.ts";
import { dayLimitSays } from "../../screens/records/not-sent.ts";
import type { Send } from "../../screens/records/web.ts";
import type { KeptCamp } from "../../screens/records/setup-in-memory.ts";
import type { Step } from "../app/door/kept-steps.ts";
import type { KeptRow } from "../app/door/shared/kept.ts";
import { summer, wholeSave } from "../bench/big-camp.ts";
import type { LocalCamp } from "../local/camp.ts";
// First of the app's: it says where the app's `c/` names are.
import "./app-doors.ts";
import { startPlace, type Place } from "./place.ts";

const {
  campFile,
  DAMAGED_FILE,
  holds,
  NEWER_FILE,
  NOT_CAMP_FILE,
  openCampFile,
  readCampFile,
  UNSURE
} = await import("../app/door/camp-file.ts");
const { CHANGED_MEANWHILE, NEWER, openWebShelf, PUT_BACK, UNREACHED } =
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

/** The file as Shoresh would have written it with these contents. */
const printed = (file: Saved): string =>
  JSON.stringify({
    ...file,
    print: createHash("sha256")
      .update(JSON.stringify([file.form, file.camp, file.rows]))
      .digest("hex")
  });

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

  // An update stops until this reader takes the file (skills/install-cloudflare/deploy-camp.sh).
  it("is a file the install skill takes, and counts as Shoresh does", async () => {
    const { local } = await campHolding("for the skill");
    const { text, camp, rows } = await save(local.send);
    const folder = mkdtempSync(path.join(tmpdir(), "camp-file-"));
    try {
      const now = new Date();
      const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
        .map((part) => String(part).padStart(2, "0"))
        .join("-");
      const file = path.join(folder, `Camp ${day}.camp`);
      writeFileSync(file, text);
      // Not a literal, so the script stays out of the types of Node's tests.
      const script = new URL(
        "../../skills/install-cloudflare/camp-file.mjs",
        import.meta.url
      ).href;
      const { lookAt } = (await import(script)) as {
        lookAt: (file: string) => {
          print: string;
          when: string;
          holds: string;
        };
      };
      const read = lookAt(file);
      assert.equal(read.print, (JSON.parse(text) as { print: string }).print);
      assert.equal(read.when, "today");
      const its = holds(camp, rows);
      assert.deepEqual(read.holds.match(/\d+/g)?.map(Number), [
        its.seasons.length,
        its.weeks,
        its.campers
      ]);
      assert.ok(its.campers > 0 && its.weeks > 0);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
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
      "print",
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

const open = async (
  local: LocalCamp,
  text: string,
  send: Send = local.send
): Promise<void> => {
  const { revision } = await save(local.send);
  const file = await readCampFile(text);
  await openCampFile(place.server().url, file, revision, send);
};

/** All the camp's tables but who saved what when, which an open makes its own. */
const tables = (local: LocalCamp) =>
  local.run(
    ...["keptCamp", "keptSeason", "keptWeek", "keptRow"].map((table) => ({
      query: `SELECT * FROM "${table}" ORDER BY 1, 2, 3`,
      values: []
    }))
  );

const NO_SEASONS: KeptCamp = { ...CAMP, seasons: [], schedules: [] };
const gone = (rows: readonly KeptRow[]): KeptRow[] =>
  rows.map((one) => ({ ...one, row: null }));

/** A camp whose season and most of its rows were deleted, and the file saved before. */
async function lost(name: string) {
  const its = await campHolding(name);
  const before = await save(its.local.send);
  await its.keep(
    NO_SEASONS,
    gone(ROWS.filter(({ kind }) => kind !== "campNamed"))
  );
  return { ...its, before };
}

describe("Open Camp File", () => {
  it("puts back a deleted season: every read is as it was", async () => {
    const { local, before } = await lost("deleted");
    await open(local, before.text);
    const after = await save(local.send);
    assert.deepEqual(after.camp, before.camp);
    // Each kind in the order the screens show it.
    assert.deepEqual(after.rows, before.rows);
    assert.equal(after.text, before.text);
    assert.ok(after.revision > before.revision);
    // A page opened now reads it, and may save.
    const now = await page(local);
    await now.keep(CAMP, [renamed("After")]);
  });

  it("takes away what the camp has and the file doesn't", async () => {
    const { local, keep } = await campHolding("more");
    const { text } = await save(local.send);
    const added = ROWS.find(({ kind }) => kind === "locationTypes");
    assert.ok(added);
    const id = "only-since";
    await keep(CAMP, [{ ...added, id, row: { ...added.row, id } }]);
    await open(local, text);
    assert.ok(!(await save(local.send)).rows.some((one) => one.id === id));
  });

  it("takes away a season and its weeks the file doesn't have", async () => {
    const { local, before } = await lost("fewer");
    const fewer = await save(local.send);
    await open(local, before.text);
    await open(local, fewer.text);
    assert.equal((await save(local.send)).text, fewer.text);
  });

  it("lets no page opened before save over it", async () => {
    const { local, before } = await lost("open-page");
    const stale = await page(local);
    await open(local, before.text);
    const opened = await tables(local);
    await assert.rejects(
      stale.keep(CAMP, [renamed("From Before")]),
      says(CHANGED_MEANWHILE)
    );
    await assert.rejects(
      stale.keep(CAMP, [renamed("From Before")]),
      says(PUT_BACK)
    );
    assert.deepEqual(await tables(local), opened);
  });

  it("is refused, all of it, when someone saved since the camp was looked at", async () => {
    const { local, keep, before } = await lost("since");
    const { revision } = await save(local.send);
    await keep(NO_SEASONS, [renamed("Saved Since")]);
    const now = await tables(local);
    await assert.rejects(
      openCampFile(
        place.server().url,
        await readCampFile(before.text),
        revision,
        local.send
      ),
      { kind: "changedSince" }
    );
    assert.deepEqual(await tables(local), now);
  });

  it("is done once when its reply is lost", async () => {
    const { local, before } = await lost("no-reply");
    let isLost = false;
    await open(local, before.text, async (address, init) => {
      const response = await local.send(address, init);
      if (address.endsWith("camp/open") && !isLost) {
        isLost = true;
        throw new TypeError("the line dropped");
      }
      return response;
    });
    assert.ok(isLost);
    assert.equal((await save(local.send)).text, before.text);
  });

  it("says it can't tell when the last part never gets an answer", async () => {
    const { local, before } = await lost("never");
    await assert.rejects(
      open(local, before.text, async (address, init) => {
        const response = await local.send(address, init);
        if (address.endsWith("camp/open")) {
          throw new TypeError("the line dropped");
        }
        return response;
      }),
      says(UNSURE)
    );
    // It was opened all the same, which the page can't know.
    assert.equal((await save(local.send)).text, before.text);
  });

  it("goes on once they sign in again", async () => {
    const { local, before } = await lost("signed-out");
    const { revision } = await save(local.send);
    let isOut = true;
    await openCampFile(
      place.server().url,
      await readCampFile(before.text),
      revision,
      (address, init) =>
        isOut
          ? Promise.resolve({ type: "opaqueredirect", status: 0 } as Response)
          : local.send(address, init),
      (isStillOut, of) => {
        assert.deepEqual([isStillOut, of], [false, "unsaved"]);
        isOut = false;
        return Promise.resolve(true);
      }
    );
    assert.equal((await save(local.send)).text, before.text);
  });

  it("refuses a file that is cut off, changed, newer or something else", async () => {
    const { text } = await save((await campHolding("refused")).local.send);
    const file = JSON.parse(text) as Saved;
    const wrong: [string, string][] = [
      [text.slice(0, -10), DAMAGED_FILE],
      [text.replace("Bunks", "Cabins"), DAMAGED_FILE],
      [JSON.stringify({ ...file, rows: file.rows.slice(1) }), DAMAGED_FILE],
      [JSON.stringify({ ...file, camp: null }), DAMAGED_FILE],
      [JSON.stringify({ ...file, form: KEPT_FORMAT + 1 }), NEWER_FILE],
      [JSON.stringify({ ...file, format: "other" }), NOT_CAMP_FILE],
      ["name,group\nA,B\n", DAMAGED_FILE],
      ["[1,2]", NOT_CAMP_FILE],
      ["null", NOT_CAMP_FILE]
    ];
    for (const [one, words] of wrong) {
      await assert.rejects(readCampFile(one), says(words), one.slice(0, 80));
    }
  });

  it("refuses a file whose print is right and whose contents can't be kept", async () => {
    const { text } = await save((await campHolding("unreadable")).local.send);
    const file = JSON.parse(text) as Saved;
    const [first] = file.rows;
    assert.ok(first);
    for (const rows of [
      [...file.rows, first],
      [{ ...first, row: { ...first.row, odd: 1 } }, ...file.rows.slice(1)],
      [{ ...first, kind: "nothing" }, ...file.rows.slice(1)]
    ]) {
      await assert.rejects(
        readCampFile(printed({ ...file, rows })),
        says(DAMAGED_FILE)
      );
    }
  });

  it("brings a file of an older form up before it is opened", async () => {
    const { text } = await save((await campHolding("older")).local.send);
    const named: Step = {
      rows: { campNamed: (was) => ({ ...was, name: "Brought Up" }) }
    };
    const { rows } = await readCampFile(text, [named]);
    assert.equal(
      (rows.find(({ kind }) => kind === "campNamed")?.row as { name: string })
        .name,
      "Brought Up"
    );
  });

  it("brings no part of a file up from an earlier form than it says", async () => {
    const { text } = await save((await campHolding("form-2")).local.send);
    const file = JSON.parse(text) as Saved;
    const again = (was: object) => ({ ...was, again: 1 });
    const first: Step = {
      season: again,
      week: again,
      words: again,
      rows: { campNamed: again }
    };
    // Each of them is brought up from form 1, here to what can't be kept.
    await assert.rejects(readCampFile(text, [first]), says(DAMAGED_FILE));
    const opened = await readCampFile(printed({ ...file, form: 2 }), [first]);
    assert.deepEqual(opened, { camp: file.camp, rows: file.rows });
  });

  it("names what is in a camp", async () => {
    const { campName, camp, rows } = await save(
      (await campHolding("holds")).local.send
    );
    const its = holds(camp, rows);
    assert.equal(its.campName, campName);
    assert.deepEqual(
      its.seasons,
      CAMP.seasons.map(({ setup }) => setup.season.name)
    );
    assert.equal(its.weeks, CAMP.schedules.length);
    assert.equal(
      its.campers,
      ROWS.filter(({ kind }) => kind === "campers").length
    );
  });

  it("writes nothing when any of it can't be written", async () => {
    const { local } = await lost("half");
    const { revision } = await save(local.send);
    const now = await tables(local);
    const [season] = CAMP.seasons;
    const body = {
      part: 0,
      of: 1,
      save: {
        from: revision,
        saveId: "half",
        camp: {
          format: KEPT_FORMAT,
          campWords: [],
          saves: [],
          // Twice, which is found only after the camp's rows are taken away.
          seasons: [season, season],
          schedules: [],
          goneSeasons: [],
          goneSchedules: []
        },
        rows: []
      }
    };
    const reply = await local.send(`${place.server().url}/camp/open`, {
      method: "POST",
      body: JSON.stringify(body)
    });
    assert.match(await reply.text(), /"sentTwice"/);
    assert.deepEqual(await tables(local), now);
    // A last part whose first never came.
    const orphan = await local.send(`${place.server().url}/camp/open`, {
      method: "POST",
      body: JSON.stringify({ ...body, part: 1, of: 2 })
    });
    assert.equal(orphan.status, 409, await orphan.text());
    assert.deepEqual(await tables(local), now);
    // The first and the last of three, and never the one between.
    const statuses: number[] = [];
    for (const part of [0, 2]) {
      const reply = await local.send(`${place.server().url}/camp/open`, {
        method: "POST",
        body: JSON.stringify({
          part,
          of: 3,
          save: {
            ...body.save,
            camp: { ...body.save.camp, seasons: [] }
          }
        })
      });
      await reply.text();
      statuses.push(reply.status);
    }
    assert.deepEqual(statuses, [200, 409]);
    assert.deepEqual(await tables(local), now);
    // The one between, sent again because its reply was lost: it waits already.
    const again: number[] = [];
    for (const part of [0, 1, 1]) {
      const reply = await local.send(`${place.server().url}/camp/open`, {
        method: "POST",
        body: JSON.stringify({
          part,
          of: 3,
          save: {
            ...body.save,
            saveId: "again",
            camp: { ...body.save.camp, seasons: [] }
          }
        })
      });
      await reply.text();
      again.push(reply.status);
    }
    assert.deepEqual(again, [200, 200, 200]);
    assert.deepEqual(await tables(local), now);
  });

  it("drops the parts of an open left halfway at the next save", async () => {
    const { local, keep } = await campHolding("halfway");
    const part = async (n: number, from: number) => {
      const reply = await local.send(`${place.server().url}/camp/open`, {
        method: "POST",
        body: JSON.stringify({
          part: n,
          of: 2,
          save: {
            from,
            saveId: "halfway",
            camp: {
              format: KEPT_FORMAT,
              campWords: [],
              saves: [],
              seasons: [],
              schedules: [],
              goneSeasons: [],
              goneSchedules: []
            },
            rows: []
          }
        })
      });
      await reply.text();
      return reply.status;
    };
    assert.equal(await part(0, (await save(local.send)).revision), 200);
    await keep(CAMP, [renamed("Saved Since")]);
    // Its last part, as if from the camp as it is now: the first is no longer there to go with it.
    assert.equal(await part(1, (await save(local.send)).revision), 409);
    assert.equal((await save(local.send)).campName, "Saved Since");
  });

  it("writes nothing when the day's limit stops it part way", async () => {
    const { local, before } = await lost("day");
    const now = await tables(local);
    await local.fail("rows-written");
    await assert.rejects(
      open(local, before.text),
      says(dayLimitSays(Date.now()))
    );
    await local.fail(null);
    assert.deepEqual(await tables(local), now);
  });

  it("fills a part up to 4 MiB and no further", async () => {
    const camp = { ...NO_SEASONS, campWords: [], saves: [] };
    const sent = (long: number): KeptRow =>
      ({ kind: "campers", id: "c", row: { x: "a".repeat(long) } }) as never;
    const size = (value: unknown): number =>
      new TextEncoder().encode(JSON.stringify(value)).length;
    const words = size({
      format: KEPT_FORMAT,
      campWords: [],
      saves: [],
      goneSeasons: [],
      goneSchedules: []
    });
    // A row as it is sent, with nothing in it: `bundle` is its own, which a camper has none of.
    const empty = size({
      format: KEPT_FORMAT,
      kind: "campers",
      id: "c",
      bundle: null,
      row: { x: "" }
    });
    const parts = async (long: number): Promise<number> => {
      let count = 0;
      await openCampFile(
        place.server().url,
        { camp, rows: [sent(long)] },
        0,
        () => {
          count += 1;
          return Promise.resolve(new Response('{"answer":{}}'));
        }
      );
      return count;
    };
    const most = 4 * 1024 * 1024 - words - empty;
    assert.equal(await parts(most), 1);
    assert.equal(await parts(most + 1), 2);
  });

  it("round trips the 600-camper camp, two summers of it, in more than one part", async () => {
    const local = place.campNamed("big");
    let from = 0;
    for (const n of [1, 2]) {
      const response = await local.send(`${place.server().url}/camp/save`, {
        method: "POST",
        body: JSON.stringify(wholeSave(from, summer(n, true)))
      });
      const reply = (await response.json()) as {
        answer?: { revision: number };
      };
      assert.ok(reply.answer, JSON.stringify(reply));
      from = reply.answer.revision;
    }
    const before = await save(local.send);
    assert.ok(holds(before.camp, before.rows).campers >= 1200);
    assert.ok(Buffer.byteLength(before.text) > 16 * 1024 * 1024);
    const rows = before.rows as unknown as KeptCampRow[];
    await (
      await page(local)
    ).keep(
      before.camp,
      rows
        .filter(({ kind }) => kind === "campers")
        .map(({ kind, id }) => ({ kind, id, row: null }))
    );
    // Never answered at all: nothing of the camp was changed, and it says so.
    await assert.rejects(
      open(local, before.text, (address, init) =>
        address.endsWith("camp/open")
          ? Promise.reject(new TypeError("offline"))
          : local.send(address, init)
      ),
      says(UNREACHED)
    );
    let sent = 0;
    await open(local, before.text, async (address, init) => {
      const response = await local.send(address, init);
      // A part that isn't the first or the last, kept and its reply lost: sent again, and gone on from.
      if (address.endsWith("camp/open") && ++sent === 2) {
        throw new TypeError("the line dropped");
      }
      return response;
    });
    assert.ok(sent > 3, String(sent));
    assert.equal((await save(local.send)).text, before.text);
  });
});
