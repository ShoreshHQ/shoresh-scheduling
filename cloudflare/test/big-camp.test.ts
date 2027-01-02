/**
 * A camp at the top of Shoresh's size (bench/big-camp.ts): it is saved and opened, what its elective
 * actions cost in rows written, what is too big to keep, and what is said when a day's limit is reached.
 * Times and memory are `npm run camp:measure`'s.
 */
import assert from "node:assert/strict";
import { after, before, describe, it, type TestContext } from "node:test";
import type { KeptCampRow } from "../../screens/records/kept-camp.ts";
import type { KeptCamp } from "../../screens/records/setup-in-memory.ts";
import { dayLimitSays } from "../../screens/records/not-sent.ts";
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
const { NO_REPLY } = await import("../app/door/shared/errors.ts");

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
/** Opened, and every run's seats and choices looked at: the rows as they are then. */
async function wholeOf(shelf: Shelf): Promise<unknown[]> {
  const came = await shelf.bring?.(shelf.had?.apart ?? []);
  return [...rowsOf(shelf), ...(came ?? [])];
}
const isInRun = ({ kind }: { readonly kind: string }): boolean =>
  kind === "seats" || kind === "camperChoices";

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

/** A camp's weeks, campers and versions fill a reply only after six summers: these files do sooner. */
const files = (n: number): KeptCampRow[] =>
  ["a", "b"].map((half) => {
    const id = `file-${String(n)}-${half}`;
    const row = { id, text: "x".repeat(1_300_000) };
    return { format: 1, kind: "importFiles", id, bundle: null, row };
  });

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
    assert.deepEqual(
      byKey(await wholeOf(shelf)),
      byKey(asHeld(wholeRows(one)))
    );
    assert.deepEqual((shelf.had?.camp as KeptCamp).schedules, one.weeks);
  });

  it("several summers are opened in pieces, in the order first kept, and from the start again when saved meanwhile", async () => {
    const local = place.camp();
    const summers = [one, summer(2), summer(3, true)].map((each, n) => ({
      ...each,
      finalized: [...each.finalized, ...files(n)]
    }));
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
    assert.ok(replies.length > 1, String(replies.length));
    const every = summers.flatMap((each) => asHeld(wholeRows(each)));
    const all = (every as KeptCampRow[]).filter((row) => !isInRun(row));
    assert.deepEqual(byKey(rowsOf(shelf)), byKey(all));
    assert.deepEqual(byKey(await wholeOf(shelf)), byKey(every));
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
    // So is every row, whichever piece it came in.
    const inOrder = (rows: unknown[]): string =>
      (rows as { kind: string; id: string }[])
        .map(({ kind, id }) => `${kind} ${id}`)
        .join("\n");
    assert.ok(inOrder(rowsOf(shelf)) === inOrder(all), "out of order");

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
    // The page still open takes it in whole too, when the person comes back to it.
    assert.equal(await shelf.look?.(), true);
    const theirs = await shelf.readAgain?.();
    assert.equal(theirs?.had?.rows.length, all.length + 1);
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

  it("a large save that got no answer is sent again with as long to get there", async (t) => {
    const local = place.camp();
    const waits: number[] = [];
    const shelf = await open((address, init) => {
      if (!address.endsWith("/camp/save")) {
        return local.send(address, init);
      }
      // The first is lost on the way.
      return waits.length === 1
        ? Promise.reject(new TypeError("the connection was lost"))
        : local.send(address, init);
    });
    const real = AbortSignal.timeout.bind(AbortSignal);
    t.mock.method(AbortSignal, "timeout", (ms: number) => {
      waits.push(ms);
      return real(ms);
    });
    const text = "x".repeat(1_300_000);
    await shelf.keep({
      camp: null,
      isCampNew: false,
      rows: [
        { kind: "importFiles", id: "import-1", row: { id: "import-1", text } }
      ],
      file: null,
      all: () => []
    });
    const [first = 0, second] = waits;
    assert.equal(waits.length, 2);
    assert.ok(first > 30_000, String(first));
    assert.equal(second, first);
  });

  it("a save the server could not take is refused before it is sent", async () => {
    const local = place.camp();
    let sent = 0;
    const shelf = await open((address, init) => {
      sent += address.endsWith("/camp/save") ? 1 : 0;
      return local.send(address, init);
    });
    const files = (count: number, letters: number) => ({
      camp: null,
      isCampNew: false,
      rows: Array.from({ length: count }, (_, n) => {
        const id = `import-${String(n)}`;
        return {
          kind: "importFiles" as const,
          id,
          row: { id, text: "x".repeat(letters) }
        };
      }),
      file: null,
      all: () => []
    });
    const saying = (words: string) => (error: unknown) => {
      assert.equal((error as FromServer).body.message, words);
      return true;
    };
    // One file far past the whole of a save: still said of the file.
    await assert.rejects(
      shelf.keep(files(1, 17_000_000)),
      saying(web.FILE_TOO_BIG)
    );
    // Each one fits; together they don't.
    await assert.rejects(
      shelf.keep(files(12, 1_400_000)),
      saying(web.TOO_MUCH_AT_ONCE)
    );
    assert.equal(sent, 0);
  });
});

describe("a day's limit on the free account", () => {
  /** Refused with the time it works again, whatever that is said in. */
  const saying =
    (isOnlyRead: boolean) =>
    (error: unknown): boolean => {
      assert.equal(
        (error as FromServer).body.message,
        dayLimitSays(Date.now(), isOnlyRead)
      );
      return true;
    };
  /** Of a save, and of the camp only being opened. */
  const saysWhen = saying(false);
  const saysWhenOpening = saying(true);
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
    for (const isOnlyRead of [false, true]) {
      const says = dayLimitSays(at, isOnlyRead);
      assert.ok(says.includes(midnight), says);
    }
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
    await assert.rejects(open(spent({})), saysWhenOpening);
    // Anyone but the owner is looked up in the camp's own list first.
    const { access } = place.server();
    await assert.rejects(
      open(spent({ "cf-access-jwt-assertion": access.signIn(SCHEDULER, 60) })),
      saysWhenOpening
    );
  });

  it("the camp's list of people says so too, read or changed", async () => {
    const local = place.camp();
    const { url } = place.server();
    /** What the owner is answered: the status, and which no. */
    const ask = async (address: string, body?: object): Promise<unknown> => {
      const response = await local.send(`${url}/${address}`, {
        headers: { "content-type": "application/json", origin: url },
        ...(body && { method: "POST", body: JSON.stringify(body) })
      });
      const { failure } = (await response.json()) as Saved;
      return [response.status, failure?.problem?.says];
    };
    await local.fail("rows-read");
    assert.deepEqual(await ask("people"), [429, "dayLimit"]);
    await local.fail(null);
    await local.fail("rows-written");
    assert.deepEqual(
      await ask("people/add", { email: SCHEDULER, role: "scheduler" }),
      [429, "dayLimit"]
    );
  });

  it("so does a camp asleep when the day ran out, which can't look at its tables, and it works once the day is over", async () => {
    const local = place.camp();
    const shelf = await open(local.send);
    await shelf.keep(aRow);
    await local.fail("starting");
    await local.restart();
    await assert.rejects(open(local.send), saysWhenOpening);
    await assert.rejects(
      shelf.keep({
        ...aRow,
        rows: [
          { kind: "campNamed", id: "camp", row: { id: "camp", name: "B" } }
        ]
      }),
      saysWhen
    );
    const { url } = place.server();
    const asked: [string, object?][] = [
      ["people"],
      ["people/add", { email: SCHEDULER, role: "scheduler" }]
    ];
    for (const [address, body] of asked) {
      const response = await local.send(`${url}/${address}`, {
        headers: { "content-type": "application/json", origin: url },
        ...(body && { method: "POST", body: JSON.stringify(body) })
      });
      const { failure } = (await response.json()) as Saved;
      assert.deepEqual(
        [address, response.status, failure?.problem?.says],
        [address, 429, "dayLimit"]
      );
    }
    // The same start goes on: nothing but the day being over was needed.
    await local.fail(null);
    assert.deepEqual(rowsOf(await open(local.send)), aRow.rows);
  });

  it("so does Cloudflare's own page once the day's requests are used up", async () => {
    await assert.rejects(
      open(() =>
        Promise.resolve(new Response("error code: 1027", { status: 429 }))
      ),
      saysWhenOpening
    );
  });

  it("a camp saved between its pieces every time it is opened asks for a reload", async () => {
    const local = place.camp();
    const large = { ...one, finalized: [...files(1), ...files(2)] };
    let from = await saved(local, wholeSave(0, large));
    let saves = 0;
    await assert.rejects(
      open(async (address, init) => {
        const response = await local.send(address, init);
        const { next } = JSON.parse(init.body as string) as { next?: object };
        // After the first piece of each try.
        if (next === undefined) {
          from = await saved(local, {
            from,
            saveId: `meanwhile-${String(++saves)}`,
            camp: null,
            rows: []
          });
        }
        return response;
      }),
      (error) => {
        assert.equal((error as FromServer).body.message, web.CHANGING_NOW);
        return true;
      }
    );
    assert.equal(saves, 3);
  });
});

describe("what the page is told while a camp in pieces opens", () => {
  it("how much of it has come, never going back and ending whole, and its name from the first piece", async () => {
    const local = place.camp();
    const camp = { id: "camp", name: "Maple Grove" };
    await saved(
      local,
      wholeSave(0, {
        ...one,
        finalized: [
          ...one.finalized,
          { format: 1, kind: "campNamed", id: "camp", bundle: null, row: camp },
          ...files(0),
          ...files(1)
        ]
      })
    );
    const told: (number | string)[] = [];
    let came = 0;
    await web.openWebShelf(place.server().url, local.send, undefined, {
      arrived: () => {
        came += 1;
      },
      part: (share) => {
        told.push(share);
      },
      named: (name) => {
        told.push(name);
      },
      saving: () => assert.fail("nothing is saved by opening")
    });
    assert.equal(told[0], "Maple Grove");
    const shares = told.filter((one) => typeof one === "number");
    assert.ok(shares.length > 1, String(shares));
    assert.ok((shares[0] ?? 1) < 1, String(shares));
    assert.deepEqual(
      shares,
      [...shares].sort((a, b) => a - b)
    );
    assert.equal(shares.at(-1), 1);
    assert.ok(came >= shares.length, String(came));
  });
});

/**
 * A browser's sending of a large save: it arrives, its answer is lost, and the sign-in has ended by
 * then, so that everything after is sent on to it.
 */
function losesThenSignedOut(t: TestContext, local: LocalCamp) {
  const browser = { isOut: false, sends: 0, arrivedAs: "" };
  class Loses extends EventTarget {
    readonly upload = new EventTarget();
    responseURL = "";
    responseText = "";
    status = 0;
    #to = "";
    open(_method: string, to: string): void {
      this.#to = to;
    }
    setRequestHeader = (): undefined => undefined;
    abort = (): undefined => undefined;
    /** The first answer is lost; signed in again, what is sent is answered. */
    send(body: Uint8Array<ArrayBuffer>): void {
      browser.sends += 1;
      const isLost = browser.sends === 1;
      browser.isOut ||= isLost;
      void local
        .send(this.#to, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body
        })
        .then(async (response) => {
          const text = await response.text();
          browser.arrivedAs ||= text;
          Object.assign(this, {
            responseURL: this.#to,
            responseText: text,
            status: response.status
          });
          this.dispatchEvent(new Event(isLost ? "error" : "load"));
        });
    }
  }
  Object.assign(globalThis, {
    XMLHttpRequest: Loses,
    location: new URL(place.server().url)
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "XMLHttpRequest");
    Reflect.deleteProperty(globalThis, "location");
  });
  const real = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (url: string, init?: RequestInit) => {
    // What `local.send` asks of the server itself.
    if (new Headers(init?.headers).has("x-local-camp")) {
      return real(url, init);
    }
    return browser.isOut
      ? Promise.resolve({ type: "opaqueredirect", status: 0 })
      : local.send(url, init ?? {});
  });
  return browser;
}

describe("a large save whose answer was lost as the sign-in ended", () => {
  const text = (): string =>
    Array.from({ length: 5000 }, () => crypto.randomUUID()).join("");
  const opened = async (
    t: TestContext,
    signsIn: boolean
  ): Promise<{
    shelf: Shelf;
    local: LocalCamp;
    asked: string[];
    browser: { readonly arrivedAs: string };
    save: () => Promise<void>;
  }> => {
    const local = place.camp();
    const browser = losesThenSignedOut(t, local);
    const asked: string[] = [];
    const shelf = await web.openWebShelf(
      place.server().url,
      undefined,
      (_isStillOut, of) => {
        asked.push(of);
        browser.isOut = !signsIn;
        return Promise.resolve(signsIn);
      },
      {
        arrived: () => undefined,
        part: () => undefined,
        named: () => undefined,
        saving: () => ({ sent: () => undefined, done: () => undefined })
      }
    );
    const row = { id: "import-1", text: text() };
    return {
      shelf,
      local,
      asked,
      browser,
      save: () =>
        shelf.keep({
          camp: null,
          isCampNew: false,
          rows: [{ kind: "importFiles", id: row.id, row }],
          file: null,
          all: () => []
        })
    };
  };
  /** The camp is as that first sending left it: arrived, and done once. */
  const isThereOnce = async (
    local: LocalCamp,
    arrivedAs: string
  ): Promise<void> => {
    const reply = await local.send(`${place.server().url}/camp/read`, {
      method: "POST",
      body: JSON.stringify({ what: "camp" })
    });
    const { answer } = (await reply.json()) as {
      answer: { revision: number; rows: { id: string }[] };
    };
    const first = JSON.parse(arrivedAs) as { answer: { revision: number } };
    assert.equal(answer.revision, first.answer.revision);
    assert.equal(answer.rows.filter(({ id }) => id === "import-1").length, 1);
  };

  it("is never said not to be saved, and once signed in is there once", async (t) => {
    const { local, asked, browser, save: keep } = await opened(t, true);
    await keep();
    assert.deepEqual(asked, ["unsure"]);
    await isThereOnce(local, browser.arrivedAs);
  });

  it("is said not to be known when they won't sign in, and is there", async (t) => {
    const { local, asked, browser, save: keep } = await opened(t, false);
    await assert.rejects(keep(), (error) => {
      // The shape every screen words as "can't tell whether it was saved".
      assert.equal((error as FromServer).body.message, NO_REPLY.body.message);
      return true;
    });
    assert.deepEqual(asked, ["unsure"]);
    t.mock.restoreAll();
    await isThereOnce(local, browser.arrivedAs);
  });
});

describe("a page that asks for a camp in pieces", () => {
  it("is told how much each holds only when it asks: a page already open would refuse it", async () => {
    const local = place.camp();
    await saved(
      local,
      wholeSave(0, {
        ...one,
        finalized: [...one.finalized, ...files(0), ...files(1)]
      })
    );
    const keys = async (asks: object): Promise<string[]> => {
      const reply = await local.send(`${place.server().url}/camp/read`, {
        method: "POST",
        body: JSON.stringify({ what: "camp", apart: true, ...asks })
      });
      const { answer } = (await reply.json()) as { answer: object };
      assert.ok("next" in answer, "in pieces");
      return Object.keys(answer).filter((key) => key === "has" || key === "of");
    };
    assert.deepEqual(await keys({}), []);
    assert.deepEqual(await keys({ counted: true }), ["has", "of"]);
  });

  it("says a camp's name from one that comes in one piece", async () => {
    const local = place.camp();
    const camp = { id: "camp", name: "Maple Grove" };
    await saved(local, {
      from: 0,
      saveId: "named-one-piece",
      camp: null,
      rows: [
        { format: 1, kind: "campNamed", id: "camp", bundle: null, row: camp }
      ]
    });
    const told: string[] = [];
    await web.openWebShelf(place.server().url, local.send, undefined, {
      arrived: () => undefined,
      part: () => undefined,
      named: (name) => {
        told.push(name);
      },
      saving: () => assert.fail("nothing is saved by opening")
    });
    assert.deepEqual(told, ["Maple Grove"]);
  });
});

describe("a camp that comes in pieces", () => {
  const choices = (id: string, letters: number): KeptCampRow => ({
    format: 1,
    kind: "camperChoices",
    id,
    bundle: "run-1",
    row: { id, run: "run-1", note: "a".repeat(letters) }
  });

  it("is whole when a piece ends inside one run's choices", async () => {
    const local = place.camp();
    const rows = [1, 2, 3, 4, 5].map((n) =>
      choices(`choices-${String(n)}`, 1_400_000)
    );
    await saved(local, { ...wholeSave(0, one), rows });
    assert.deepEqual(await wholeOf(await open(local.send)), asHeld(rows));
  });

  /** A camp of two pieces, its second answered by `second`; `asked` gets each request. */
  const inTwo =
    (second: () => Response, asked: unknown[] = []): Send =>
    (_address, init) => {
      const sent = JSON.parse(init.body as string) as { next?: object };
      asked.push(sent);
      const first = {
        revision: 5,
        putBack: "mark-1",
        camp: {
          format: 1,
          campWords: [],
          saves: [],
          seasons: [],
          schedules: []
        },
        rows: [choices("b", 1)],
        places: [2],
        next: {
          revision: 5,
          after: { kind: "camperChoices", name: "run-1", part: 0 }
        }
      };
      return Promise.resolve(
        sent.next === undefined ? Response.json({ answer: first }) : second()
      );
    };

  it("is never opened in part, when a later piece doesn't come", async () => {
    for (const status of [502, 302]) {
      await assert.rejects(open(inTwo(() => new Response(null, { status }))));
    }
  });

  it("keeps its put-back mark, which later looks are held to", async () => {
    const asked: { held?: { putBack: string | null } }[] = [];
    const last = {
      revision: 5,
      putBack: "mark-1",
      camp: null,
      rows: [choices("a", 1)],
      places: [1]
    };
    const shelf = await open(
      inTwo(() => Response.json({ answer: last }), asked)
    );
    assert.equal(shelf.putBack, "mark-1");
    await shelf.look?.();
    assert.ok(asked.some(({ held }) => held?.putBack === "mark-1"));
  });
});
