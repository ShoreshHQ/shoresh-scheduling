/**
 * Where a camp is kept (door/shelf.ts), in a real Chrome's own IndexedDB: written whole or not at all,
 * read by nobody but its tab, damage noticed, folded when long, and deleted once no tab may
 * read it. How long a tab may is walked in tab-walk.test.ts.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Page } from "playwright-core";
import type { KeptRow } from "../door/kept.ts";
import type { Shelf } from "../door/shelf.ts";
import { startChrome, type Chrome } from "./chrome.ts";
import {
  EMPTY_PAGE,
  keptIn,
  room,
  withShelves,
  type WithShelves
} from "./kept-in-tab.ts";

const DESK = { width: 1200, height: 800 };
const WHERE = "app-kept medium";

/** What a page of these tests has of its own: this tab's shelf, and short ways to use it. */
interface Here extends WithShelves {
  shelf: Shelf;
  /** Every row there is, as the last save left it. */
  all: Map<string, KeptRow>;
  /** The camp itself and its file's print, which each save gives as they are now. */
  camp: { readonly name: string } | null;
  file: string | null;
  save: (
    words: readonly [id: string, name: string | null][],
    camp?: string
  ) => Promise<void>;
  raw: () => Promise<IDBDatabase>;
}

/** The tab opens its shelf, as the app does; answers what was there. */
async function open(
  page: Page,
  isStaying = true
): Promise<{
  names: Record<string, string>;
  /** The camp's name, and its file's print. */
  camp: string | null;
  file: string | null;
  isLost: boolean;
  isForgetful: boolean;
}> {
  await withShelves(page);
  return page.evaluate(
    async ([where, stays]) => {
      const here = globalThis as unknown as Here;
      // As the app's own page does (page/start.ts): so the next one is known for the same tab.
      if (stays) {
        here.shelves.comesBack();
        here.shelves.staysHere();
      }
      here.shelf = await here.shelves.openShelf(where);
      const { had, isLost, isForgetful } = here.shelf;
      const rows = (had?.rows ?? []) as KeptRow[];
      here.all = new Map(rows.map((one) => [one.id, one]));
      here.camp = (had?.camp ?? null) as Here["camp"];
      here.file = (had?.file ?? null) as string | null;
      here.save = (words, camp) => {
        if (camp !== undefined) {
          here.camp = { name: camp };
          here.file = `print of ${camp}`;
        }
        const changed = words.map(([id, name]) => ({
          kind: "locationTypes" as const,
          id,
          row: name === null ? null : { id, name }
        }));
        for (const one of changed) {
          here.all.set(one.id, one);
        }
        const now = [...here.all.values()];
        return here.shelf.keep({
          camp: here.camp as never,
          isCampNew: camp !== undefined,
          file: here.file,
          rows: changed,
          all: () => now
        });
      };
      here.raw = () => here.shelves.opened();
      return {
        names: Object.fromEntries(
          [...here.all.values()].flatMap(({ id, row }) =>
            row === null ? [] : [[id, (row as { name: string }).name]]
          )
        ),
        camp: here.camp?.name ?? null,
        file: here.file,
        isLost,
        isForgetful
      };
    },
    [WHERE, isStaying] as const
  );
}
const save = (
  page: Page,
  ...words: [id: string, name: string | null][]
): Promise<void> =>
  page.evaluate((all) => (globalThis as unknown as Here).save(all), words);
/** Saves the camp itself too, as this one. */
const saveCamp = (
  page: Page,
  camp: string,
  ...words: [id: string, name: string | null][]
): Promise<void> =>
  page.evaluate(
    ([all, name]) => (globalThis as unknown as Here).save(all, name),
    [words, camp] as const
  );
/** The places in the log there are records at, whosever they are. */
const places = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const db = await (globalThis as unknown as Here).raw();
    const keys = await new Promise<IDBValidKey[]>((resolve) => {
      const asked = db
        .transaction("records")
        .objectStore("records")
        .getAllKeys();
      asked.onsuccess = () => {
        resolve(asked.result);
      };
    });
    db.close();
    return keys.map((key) => String((key as unknown[])[1]));
  });

/** Once the log is one record. */
async function folded(page: Page): Promise<void> {
  const rows = async (): Promise<number> =>
    (await places(page)).filter((at) => at !== "camp").length;
  for (let n = 0; (await rows()) > 1; n++) {
    assert.ok(n < 60, "it was never folded");
    await page.waitForTimeout(100);
  }
}
/** Longer than a fold waits for. */
const FOLDS = 2_000;

/** The browser's own copy of this tab, with all its sessionStorage has. */
async function copied(page: Page): Promise<Page> {
  const [copy] = await Promise.all([
    page.context().waitForEvent("page"),
    page.evaluate(() => {
      window.open(location.href, "_blank", "opener");
    })
  ]);
  await copy.waitForLoadState();
  return copy;
}

/** Does this to what the tab keeps, behind its back. Sent to the page as its words. */
async function harm(
  where: string,
  doing: (records: IDBObjectStore, id: string, heads: IDBObjectStore) => void
): Promise<void> {
  const { id } = JSON.parse(sessionStorage.getItem(where) ?? "") as {
    id: string;
  };
  const db = await (globalThis as unknown as Here).raw();
  const one = db.transaction(["records", "heads"], "readwrite");
  doing(one.objectStore("records"), id, one.objectStore("heads"));
  await new Promise((resolve) => {
    one.oncomplete = resolve;
  });
  db.close();
}

describe("where a camp is kept", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  /** On a page with nothing of the app's on it. */
  const alone = (
    walk: (page: Page) => Promise<void>,
    allowed: readonly string[] = []
  ): Promise<void> => chrome.walked(DESK, walk, { at: EMPTY_PAGE, allowed });
  const LOST = "What this tab kept can't be read, so it isn't used.";

  it("brings back every save after a reload, the later of each, and what was deleted as deleted", () =>
    alone(async (page) => {
      assert.deepEqual(await open(page), {
        names: {},
        camp: null,
        file: null,
        isLost: false,
        isForgetful: false
      });
      await save(page, ["a", "Pool"], ["b", "Field"]);
      await save(page, ["a", "Lake"], ["c", "Barn"]);
      await save(page, ["b", null]);
      for (let n = 0; n < 2; n++) {
        await page.reload();
        assert.deepEqual((await open(page)).names, { a: "Lake", c: "Barn" });
      }
      await save(page, ["d", "Gym"]);
      await page.reload();
      assert.deepEqual((await open(page)).names, {
        a: "Lake",
        c: "Barn",
        d: "Gym"
      });
    }));

  it("brings back the camp as last saved, and its file's print, after every way it is written", () =>
    alone(async (page) => {
      await open(page);
      await saveCamp(page, "One", ["a", "Pool"]);
      await saveCamp(page, "Two");
      await save(page, ["b", "Field"]);
      const isThere = async (
        camp: string,
        on = page
      ): Promise<Record<string, string>> => {
        await on.reload();
        const found = await open(on);
        assert.deepEqual(
          [found.camp, found.file, found.isLost],
          [camp, `print of ${camp}`, false]
        );
        return found.names;
      };
      assert.deepEqual(await isThere("Two"), { a: "Pool", b: "Field" });
      // Whole, after one there was no room for.
      await room(page, false);
      await assert.rejects(save(page, ["c", "Gym"]), /Full/);
      await room(page, true);
      await save(page, ["c", "Barn"]);
      assert.equal(
        (await places(page)).filter((at) => at !== "camp").length,
        1
      );
      assert.equal((await isThere("Two"))["c"], "Barn");
      // Folded.
      await page.evaluate(async () => {
        // All asked at once, the last one is still what is folded.
        await Promise.all(
          Array.from({ length: 205 }, (_, n) =>
            (globalThis as unknown as Here).save([["a", String(n)]])
          )
        );
      });
      await folded(page);
      assert.equal((await isThere("Two"))["a"], "204");
      // In a tab copied from this one.
      const copy = await copied(page);
      assert.equal((await open(copy)).camp, "Two");
      assert.equal((await isThere("Two", copy))["a"], "204");
      await copy.close();
    }));

  it("holds a whole summer, eight times what the tab's own store has room for, through a reload", () =>
    alone(async (page) => {
      await open(page);
      const letters = await page.evaluate(async () => {
        const words = Array.from(
          { length: 40_000 },
          (_, n): [string, string] => [`r${String(n)}`, "n".repeat(1000)]
        );
        await (globalThis as unknown as Here).save(words);
        return JSON.stringify(words).length;
      });
      assert.ok(letters > 8 * 5_000_000);
      await save(page, ["one", "More"]);
      await page.reload();
      const { names } = await open(page);
      assert.equal(Object.keys(names).length, 40_001);
      assert.equal(names["r39999"]?.length, 1000);
    }));

  it("is read by nobody without the tab's own key, and names nothing of the camp", () =>
    alone(async (page) => {
      await open(page);
      await save(page, ["a", "Secret Lake"]);
      await save(page, ["a", "Secret Lake"]);
      const { text, nonces } = await page.evaluate(async () => {
        const db = await (globalThis as unknown as Here).raw();
        const all = await new Promise<
          { nonce: Uint8Array; data: ArrayBuffer }[]
        >((resolve) => {
          const asked = db
            .transaction("records")
            .objectStore("records")
            .getAll();
          asked.onsuccess = () => {
            resolve(asked.result as never);
          };
        });
        db.close();
        return {
          text: all
            .map(({ data }) => new TextDecoder("latin1").decode(data))
            .join(),
          nonces: all.map(({ nonce }) => nonce.join())
        };
      });
      assert.doesNotMatch(text, /Secret|Lake|locationTypes/);
      assert.equal(nonces.length, 3);
      assert.equal(new Set(nonces).size, 3, "a nonce was used twice");
      // Another tab, opened fresh, has none of it.
      const other = await page.context().newPage();
      await other.goto(page.url());
      assert.deepEqual((await open(other)).names, {});
      await other.close();
    }));

  it("keeps each camp of a tab, and each tab, apart, each with a key of its own", () =>
    alone(async (page) => {
      await open(page);
      await save(page, ["a", "Mine"]);
      const keys = await page.evaluate(async () => {
        await (globalThis as unknown as Here).shelves.openShelf(
          "app-kept small"
        );
        return ["app-kept medium", "app-kept small"].map((where) =>
          sessionStorage.getItem(where)
        );
      });
      const [one, other] = keys.map(
        (text) =>
          JSON.parse(text ?? "null") as { id: string; key: { k: string } }
      );
      assert.ok(one && other);
      assert.notEqual(one.id, other.id);
      assert.notEqual(one.key.k, other.key.k);
      // A tab copied from this one starts with what this one has, then goes its own way.
      const copy = await copied(page);
      assert.equal(
        await copy.evaluate((where) => sessionStorage.getItem(where), WHERE),
        keys[0],
        "the browser copied the tab's own store"
      );
      const found = await open(copy);
      assert.deepEqual(found.names, { a: "Mine" });
      assert.equal(found.isLost, false);
      await save(copy, ["a", "The copy's"]);
      await save(page, ["b", "Mine too"]);
      await Promise.all([page.reload(), copy.reload()]);
      assert.deepEqual((await open(copy)).names, { a: "The copy's" });
      assert.deepEqual((await open(page)).names, { a: "Mine", b: "Mine too" });
      await copy.close();
    }));

  for (const [what, damage] of Object.entries({
    "a record is gone": (records: IDBObjectStore, id: string) => {
      records.delete([id, 1]);
    },
    "the last record is gone": (records: IDBObjectStore, id: string) => {
      records.delete([id, 3]);
    },
    "two records changed places": (records: IDBObjectStore, id: string) => {
      const [one, two] = [records.get([id, 1]), records.get([id, 2])];
      two.onsuccess = () => {
        records.put(one.result, [id, 2]);
        records.put(two.result, [id, 1]);
      };
    },
    "a record is there twice": (records: IDBObjectStore, id: string) => {
      const one = records.get([id, 1]);
      one.onsuccess = () => {
        records.put(one.result, [id, 2]);
      };
    },
    "a record's letters changed": (records: IDBObjectStore, id: string) => {
      const one = records.get([id, 2]);
      one.onsuccess = () => {
        const { nonce, data } = one.result as {
          nonce: Uint8Array;
          data: ArrayBuffer;
        };
        new Uint8Array(data).set([1, 2, 3]);
        records.put({ nonce, data }, [id, 2]);
      };
    },
    "the head is gone": (
      _: IDBObjectStore,
      id: string,
      heads: IDBObjectStore
    ) => {
      heads.delete(id);
    }
  })) {
    it(`uses none of it when ${what}, and says so once`, () =>
      alone(
        async (page) => {
          await open(page);
          for (const name of ["One", "Two", "Three"]) {
            await save(page, [name, name]);
          }
          await page.evaluate(
            `(${String(harm)})(${JSON.stringify(WHERE)}, ${String(damage)})`
          );
          await page.reload();
          const found = await open(page);
          assert.deepEqual([found.names, found.isLost], [{}, true]);
          await save(page, ["a", "After"]);
          await page.reload();
          const next = await open(page);
          assert.deepEqual([next.names, next.isLost], [{ a: "After" }, false]);
        },
        [LOST]
      ));
  }

  it("writes a save whole or not at all when there is no room, and all of it once there is", () =>
    alone(async (page) => {
      await open(page);
      await save(page, ["a", "Kept"]);
      await room(page, false);
      const why = await page.evaluate(() =>
        (globalThis as unknown as Here)
          .save([["b", "x".repeat(3_000_000)]])
          .then(
            () => "kept",
            (error: unknown) => (error as Error).name
          )
      );
      assert.equal(why, "QuotaExceededError");
      assert.deepEqual(await places(page), ["0", "1"]);
      await room(page, true);
      // The next one is written with all there is, not onto what may not be there.
      await save(page, ["c", "Next"]);
      assert.deepEqual(await places(page), ["2"]);
      await page.reload();
      assert.deepEqual(Object.keys((await open(page)).names), ["a", "b", "c"]);
    }));

  it("writes all there is when the browser took its store away between two saves", () =>
    alone(async (page) => {
      await open(page);
      await save(page, ["a", "Before"]);
      // As the person clearing the site's data does, with the tab open.
      const browser = await page.context().newCDPSession(page);
      await browser.send("Storage.clearDataForOrigin", {
        origin: new URL(page.url()).origin,
        storageTypes: "indexeddb"
      });
      await page.waitForTimeout(500);
      await save(page, ["b", "After"]);
      await page.reload();
      assert.deepEqual((await open(page)).names, { a: "Before", b: "After" });
    }));

  it("refuses a save the browser takes its store away from midway, and writes all with the next", () =>
    alone(async (page) => {
      await open(page);
      await save(page, ["a", "Before"]);
      await page.evaluate(() => {
        const seal = crypto.subtle.encrypt.bind(crypto.subtle);
        crypto.subtle.encrypt = async (...asked) => {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          return seal(...asked);
        };
      });
      const refused = assert.rejects(save(page, ["b", "Midway"]), /closed/);
      const browser = await page.context().newCDPSession(page);
      await browser.send("Storage.clearDataForOrigin", {
        origin: new URL(page.url()).origin,
        storageTypes: "indexeddb"
      });
      await refused;
      await save(page, ["c", "After"]);
      await page.reload();
      assert.deepEqual((await open(page)).names, {
        a: "Before",
        b: "Midway",
        c: "After"
      });
    }));

  it("writes nothing of a save there is room for only the start of", () =>
    alone(async (page) => {
      await open(page);
      await save(page, ["a", "Kept"]);
      const before = await places(page);
      await room(page, false, 1);
      await assert.rejects(save(page, ["b", "Half"]), /Full/);
      assert.deepEqual(await places(page), before);
      await page.reload();
      assert.deepEqual((await open(page)).names, { a: "Kept" });
    }));

  it("says the browser's own refusal is for want of room, keeps what it had, and goes on after", () =>
    alone(async (page) => {
      await open(page);
      await save(page, ["a", "Kept"]);
      const browser = await page.context().newCDPSession(page);
      const origin = new URL(page.url()).origin;
      // As on a phone with little left.
      await browser.send("Storage.overrideQuotaForOrigin", {
        origin,
        quotaSize: 4_000_000
      });
      // Chrome takes some seconds to go by it.
      const why = await page.evaluate(async () => {
        for (let n = 0; n < 60; n += 1) {
          try {
            await (globalThis as unknown as Here).save([
              ["big", String(n % 10).repeat(6_000_000)]
            ]);
          } catch (error) {
            return error instanceof DOMException ? error.name : String(error);
          }
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
        return "never refused";
      });
      assert.equal(why, "QuotaExceededError");
      await browser.send("Storage.overrideQuotaForOrigin", { origin });
      await page.evaluate(async () => {
        const { all, save: again } = globalThis as unknown as Here;
        all.delete("big");
        for (let n = 0; ; n += 1) {
          try {
            await again([["b", "After"]]);
            return;
          } catch (error) {
            if (n === 60) {
              throw error;
            }
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
        }
      });
      await page.reload();
      assert.deepEqual((await open(page)).names, { a: "Kept", b: "After" });
    }));

  it("opens with the work when there is no room left, not even to say it is used", () =>
    alone(async (page) => {
      await open(page);
      await saveCamp(page, "Mine", ["a", "Kept"]);
      await page.reload();
      await room(page, false);
      const found = await open(page);
      assert.deepEqual(
        [found.names, found.camp, found.isLost, found.isForgetful],
        [{ a: "Kept" }, "Mine", false, false]
      );
      // Nor does tidying, which has no room either, take any of it.
      await page.evaluate(() => (globalThis as unknown as Here).shelves.tidy());
      await room(page, true);
      await save(page, ["b", "After"]);
      await page.reload();
      assert.deepEqual((await open(page)).names, { a: "Kept", b: "After" });
    }));

  it("shows a copied tab what it copied when there is no room for it, and says it keeps nothing", () =>
    alone(async (page) => {
      await open(page);
      await saveCamp(page, "Mine", ["a", "Kept"]);
      const copy = await copied(page);
      await withShelves(copy);
      await room(copy, false);
      const found = await open(copy);
      assert.deepEqual(
        [found.names, found.camp, found.isLost, found.isForgetful],
        [{ a: "Kept" }, "Mine", false, true]
      );
      await copy.close();
      await save(page, ["b", "After"]);
      await page.reload();
      assert.deepEqual((await open(page)).names, { a: "Kept", b: "After" });
    }));

  it("leaves no key in the tab for a camp that couldn't be written", () =>
    alone(async (page) => {
      await withShelves(page);
      await room(page, false);
      assert.equal((await open(page)).isForgetful, true);
      assert.equal(
        await page.evaluate((where) => sessionStorage.getItem(where), WHERE),
        null
      );
      await page.reload();
      const next = await open(page);
      assert.deepEqual([next.isLost, next.isForgetful], [false, false]);
    }));

  it("writes all there is when what is there isn't what it wrote last", () =>
    alone(async (page) => {
      await open(page);
      await saveCamp(page, "Mine", ["a", "Before"]);
      const { id } = await page.evaluate(
        (where) =>
          JSON.parse(sessionStorage.getItem(where) ?? "") as { id: string },
        WHERE
      );
      // Taken away while this page still thinks it is there, as another page's tidying might.
      await page.evaluate(async (mine) => {
        const db = await (globalThis as unknown as Here).raw();
        const one = db.transaction(["heads", "records"], "readwrite");
        one.objectStore("heads").delete(mine);
        one.objectStore("records").clear();
        await new Promise((resolve) => {
          one.oncomplete = resolve;
        });
        db.close();
      }, id);
      await save(page, ["b", "After"]);
      await page.reload();
      const found = await open(page);
      assert.deepEqual(
        [found.names, found.camp, found.isLost],
        [{ a: "Before", b: "After" }, "Mine", false]
      );
    }));

  it("reads once more before it calls it damage", () =>
    alone(async (page) => {
      await open(page);
      await save(page, ["a", "Kept"]);
      await page.reload();
      await withShelves(page);
      await page.evaluate(() => {
        const really = crypto.subtle.decrypt.bind(crypto.subtle);
        let isFirst = true;
        crypto.subtle.decrypt = (...asked) => {
          if (isFirst) {
            isFirst = false;
            return Promise.reject(new DOMException("once", "OperationError"));
          }
          return really(...asked);
        };
      });
      const found = await open(page);
      assert.deepEqual([found.names, found.isLost], [{ a: "Kept" }, false]);
    }));

  it("refuses a save, or an opening, the browser never answers, and has it all once it does", () =>
    alone(async (page) => {
      await open(page);
      await save(page, ["a", "Kept"]);
      const other = await page.context().newPage();
      await other.goto(page.url());
      await open(other);
      /** Keeps every other page out of the store until it is let go. */
      const holds = (): Promise<void> =>
        other.evaluate(async () => {
          const here = globalThis as unknown as Here & { isHeld: boolean };
          const db = await here.raw();
          here.isHeld = true;
          const heads = db
            .transaction(["heads", "records"], "readwrite")
            .objectStore("heads");
          const again = (): void => {
            if (here.isHeld) {
              heads.count().onsuccess = again;
            } else {
              db.close();
            }
          };
          again();
        });
      const letsGo = (): Promise<void> =>
        other.evaluate(() => {
          (globalThis as unknown as { isHeld: boolean }).isHeld = false;
        });
      await holds();
      const from = Date.now();
      await assert.rejects(save(page, ["b", "Slow"]), /too long/);
      assert.ok(Date.now() - from > 14_000);
      await letsGo();
      await save(page, ["c", "After"]);
      const all = { a: "Kept", b: "Slow", c: "After" };
      await page.reload();
      await holds();
      // Slow isn't damage: nothing is given up, and the tab still has its key.
      await assert.rejects(open(page), /too long/);
      await letsGo();
      await page.reload();
      const found = await open(page);
      assert.deepEqual([found.names, found.isLost], [all, false]);
      await other.close();
    }));

  it("lets another page delete the store at once, and writes all with the next save", () =>
    alone(async (page) => {
      await open(page);
      await save(page, ["a", "Before"]);
      const other = await page.context().newPage();
      await other.goto(page.url());
      const took = await other.evaluate(async () => {
        const from = performance.now();
        await new Promise((resolve, reject) => {
          const asked = indexedDB.deleteDatabase("app-kept");
          asked.onsuccess = resolve;
          asked.onerror = reject;
        });
        return performance.now() - from;
      });
      assert.ok(took < 1000, String(took));
      await other.close();
      await save(page, ["b", "After"]);
      await page.reload();
      assert.deepEqual((await open(page)).names, { a: "Before", b: "After" });
    }));

  it("folds a long log into one record while nobody saves, and loses nothing", () =>
    alone(async (page) => {
      await open(page);
      await page.evaluate(async () => {
        await Promise.all(
          Array.from({ length: 205 }, (_, n) =>
            (globalThis as unknown as Here).save([
              [`r${String(n % 7)}`, `Name ${String(n)}`]
            ])
          )
        );
      });
      assert.ok((await places(page)).length > 200, "never while saving");
      await folded(page);
      const names = Object.fromEntries(
        [203, 204, 198, 199, 200, 201, 202].map((n) => [
          `r${String(n % 7)}`,
          `Name ${String(n)}`
        ])
      );
      await save(page, ["more", "After"]);
      // The count starts again with each fold.
      await page.waitForTimeout(FOLDS);
      assert.equal((await places(page)).length, 2);
      await page.reload();
      assert.deepEqual((await open(page)).names, { ...names, more: "After" });
    }));

  it("lets a save go before a fold already begun, and folds after it", () =>
    alone(async (page) => {
      await open(page);
      const { longest, before } = await page.evaluate(async () => {
        const here = globalThis as unknown as Here;
        // The fold's own words take this long to seal; a save that comes meanwhile finds it begun.
        const seal = crypto.subtle.encrypt.bind(crypto.subtle);
        let begun: () => void = () => undefined;
        const folding = new Promise<void>((resolve) => {
          begun = resolve;
        });
        let isLong = false;
        crypto.subtle.encrypt = async (...asked) => {
          if (isLong) {
            isLong = false;
            begun();
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
          return seal(...asked);
        };
        // Long by its letters, not by how many.
        for (let n = 0; n < 5; n++) {
          await here.save([["a", String(n).repeat(1_000_000)]]);
        }
        isLong = true;
        await folding;
        const at = performance.now();
        await here.save([["b", "Meanwhile"]]);
        return { longest: performance.now() - at, before: here.all.size };
      });
      assert.equal(before, 2);
      assert.ok(longest < 1000, `the save took ${String(longest)}`);
      // The fold gave way: the log is all still there, with the save on it.
      assert.ok((await places(page)).length > 5);
      await folded(page);
      await page.reload();
      assert.deepEqual((await open(page)).names, {
        a: "4".repeat(1_000_000),
        b: "Meanwhile"
      });
    }));

  it("folds with the last of two saves asked for together", () =>
    alone(async (page) => {
      await open(page);
      await page.evaluate(async () => {
        const { save } = globalThis as unknown as Here;
        for (let n = 0; n < 6; n++) {
          await save([[`r${String(n)}`, String(n).repeat(1_000_000)]]);
        }
        await Promise.all([save([["a", "First"]]), save([["b", "Last"]])]);
      });
      await folded(page);
      // Were there a fold for each, the second would find the first at work, and leave it at that.
      await page.waitForTimeout(FOLDS);
      await page.reload();
      const { names } = await open(page);
      assert.deepEqual([names["a"], names["b"]], ["First", "Last"]);
    }));

  it("counts how long the log is on through a reload, and from nothing after a fold", () =>
    alone(async (page) => {
      const big = (n: number): Promise<void> =>
        page.evaluate(
          (at) =>
            (globalThis as unknown as Here).save([
              ["a", String(at).repeat(1_000_000)]
            ]),
          n
        );
      await open(page);
      for (const n of [1, 2, 3]) {
        await big(n);
      }
      await page.reload();
      await open(page);
      await big(4);
      await big(5);
      await folded(page);
      await save(page, ["b", "After"]);
      await page.waitForTimeout(FOLDS);
      assert.equal((await places(page)).length, 2);
      await page.reload();
      const { names } = await open(page);
      assert.deepEqual([names["a"]?.[0], names["b"]], ["5", "After"]);
    }));

  it("deletes what no page holds once it was signed for, or a day after it was last written, and nothing else", () =>
    alone(async (page) => {
      const ids: string[] = [];
      const others: Page[] = [];
      for (const [hours, signedAgo] of [
        [1, null],
        [25, null],
        [1, 1],
        [1, -1]
      ] as const) {
        // One closed, and one open, of each.
        for (const isOpen of [false, true]) {
          const one = await page.context().newPage();
          await one.goto(page.url());
          // It signs for nothing as it goes: this says when each was left.
          await open(one, false);
          await save(one, ["a", "Campers"]);
          ids.push(
            await one.evaluate(
              async ([where, h, ago]) => {
                const { id } = JSON.parse(
                  sessionStorage.getItem(where) ?? ""
                ) as { id: string };
                const db = await (globalThis as unknown as Here).raw();
                const heads = db
                  .transaction("heads", "readwrite")
                  .objectStore("heads");
                const head = heads.get(id);
                await new Promise((resolve) => {
                  head.onsuccess = () => {
                    heads.put(
                      {
                        ...(head.result as object),
                        used: Date.now() - h * 3_600_000
                      },
                      id
                    ).onsuccess = resolve;
                  };
                });
                db.close();
                if (ago !== null) {
                  localStorage.setItem(
                    `app-left ${id}`,
                    String(Date.now() - ago * 60_000)
                  );
                }
                return id;
              },
              [WHERE, hours, signedAgo] as const
            )
          );
          if (isOpen) {
            others.push(one);
          } else {
            await one.close();
          }
        }
      }
      await withShelves(page);
      const [left, signed, records] = await page.evaluate(async () => {
        const { opened, signs, tidy } = (globalThis as unknown as Here).shelves;
        await tidy();
        await tidy();
        const db = await opened();
        const keysOf = (store: string): Promise<IDBValidKey[]> =>
          new Promise((resolve) => {
            const asked = db.transaction(store).objectStore(store).getAllKeys();
            asked.onsuccess = () => {
              resolve(asked.result);
            };
          });
        const heads = (await keysOf("heads")) as string[];
        const whose = (await keysOf("records")).map(
          (key) => (key as string[])[0] ?? ""
        );
        db.close();
        return [heads, [...signs().keys()], [...new Set(whose)]] as const;
      });
      // The closed ones a day old, and signed for a minute ago, are gone.
      assert.deepEqual(
        ids.map((id) => left.includes(id)),
        [true, true, false, true, false, true, true, true]
      );
      assert.deepEqual(
        [...records].sort(),
        [...left].sort(),
        "and all of each"
      );
      assert.ok(!signed.includes(ids[4] ?? ""), "its sign goes too");
      assert.ok(signed.includes(ids[6] ?? ""));
      for (const one of others) {
        await one.reload();
        assert.deepEqual((await open(one, false)).names, { a: "Campers" });
        await one.close();
      }
    }));
});

describe("the app, where its browser keeps nothing", () => {
  let chrome: Chrome;
  before(async () => {
    chrome = await startChrome();
  });
  after(() => chrome.stop());

  for (const [what, without] of Object.entries({
    "has no IndexedDB": () => {
      Object.defineProperty(globalThis, "indexedDB", { value: undefined });
    },
    "refuses to open it": () => {
      IDBFactory.prototype.open = () => {
        throw new DOMException("no", "SecurityError");
      };
    },
    "never opens it": () => {
      IDBFactory.prototype.open = () => new EventTarget() as IDBOpenDBRequest;
    },
    "makes no key": () => {
      Object.defineProperty(crypto.subtle, "generateKey", {
        value: () => Promise.reject(new DOMException("no", "NotSupportedError"))
      });
    },
    "refuses the tab's own store": () => {
      Object.defineProperty(globalThis, "sessionStorage", {
        get() {
          throw new DOMException("no", "SecurityError");
        }
      });
    }
  })) {
    it(`opens, works, and says once that a reload loses it, when it ${what}`, () =>
      chrome.walked(
        DESK,
        async (page) => {
          await page.locator('c-roots [data-card="weeks"]').waitFor();
          const news = page.getByRole("alert").filter({
            hasText: "This browser won't keep your changes after a reload."
          });
          await news.waitFor();
          assert.equal(await news.count(), 1);
          await page.locator('c-menu [data-screen="groups"]').click();
          const field = page
            .locator('[data-screen="groups"] lightning-input input')
            .first();
          await field.fill("Acorn Owls");
          await field.press("Enter");
          await page
            .locator('[data-id="saved"]:visible', { hasText: "Saved" })
            .first()
            .waitFor();
          assert.equal(await field.inputValue(), "Acorn Owls");
        },
        { start: (page) => page.addInitScript(without) }
      ));
  }

  it("keeps a rename through a reload where it can, and says nothing of it", () =>
    chrome.walked(DESK, async (page) => {
      await page.locator('c-roots [data-card="weeks"]').waitFor();
      assert.equal(await page.getByRole("alert").count(), 0);
      await page.locator('c-menu [data-screen="groups"]').click();
      const field = page
        .locator('[data-screen="groups"] lightning-input input')
        .first();
      await field.fill("Acorn Owls");
      await field.press("Enter");
      await page
        .locator('[data-id="saved"]:visible', { hasText: "Saved" })
        .first()
        .waitFor();
      // Shown as saved, so it is written.
      assert.match(
        JSON.stringify((await keptIn(page)).camp?.seasons),
        /Acorn Owls/
      );
      await page.reload();
      await field.waitFor();
      assert.equal(await field.inputValue(), "Acorn Owls");
    }));
});
