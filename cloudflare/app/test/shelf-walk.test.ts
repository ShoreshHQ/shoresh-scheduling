/**
 * Where a camp is kept (door/shelf.ts), in a real Chrome's own IndexedDB: written whole or not at all,
 * read by nobody but its tab, damage noticed, folded when long, and gone a day after its tab.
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
  save: (words: readonly [id: string, name: string | null][]) => Promise<void>;
  raw: () => Promise<IDBDatabase>;
}

/** The tab opens its shelf, as the app does; answers what was there. */
async function open(page: Page): Promise<{
  names: Record<string, string>;
  isLost: boolean;
  isForgetful: boolean;
}> {
  await withShelves(page);
  return page.evaluate(async (where) => {
    const here = globalThis as unknown as Here;
    here.shelf = await here.shelves.openShelf(where);
    const { had, isLost, isForgetful } = here.shelf;
    const rows = (had?.rows ?? []) as KeptRow[];
    here.all = new Map(rows.map((one) => [one.id, one]));
    here.save = (words) => {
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
        camp: null,
        isCampNew: false,
        file: null,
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
      isLost,
      isForgetful
    };
  }, WHERE);
}
const save = (
  page: Page,
  ...words: [id: string, name: string | null][]
): Promise<void> =>
  page.evaluate((all) => (globalThis as unknown as Here).save(all), words);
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
const heads = (page: Page): Promise<number> =>
  page.evaluate(async () => {
    const db = await (globalThis as unknown as Here).raw();
    const count = await new Promise<number>((resolve) => {
      const asked = db.transaction("heads").objectStore("heads").count();
      asked.onsuccess = () => {
        resolve(asked.result);
      };
    });
    db.close();
    return count;
  });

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
      const [copy] = await Promise.all([
        page.context().waitForEvent("page"),
        page.evaluate(() => {
          window.open(location.href, "_blank", "opener");
        })
      ]);
      await copy.waitForLoadState();
      assert.equal(
        await copy.evaluate((where) => sessionStorage.getItem(where), WHERE),
        keys[0],
        "the browser copied the tab's own store"
      );
      const copied = await open(copy);
      assert.deepEqual(copied.names, { a: "Mine" });
      assert.equal(copied.isLost, false);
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

  it("folds a long log into one record while nobody saves, and loses nothing", () =>
    alone(async (page) => {
      await open(page);
      await page.evaluate(async () => {
        for (let n = 0; n < 205; n++) {
          await (globalThis as unknown as Here).save([
            [`r${String(n % 7)}`, `Name ${String(n)}`]
          ]);
        }
      });
      assert.ok((await places(page)).length > 200, "never while saving");
      for (let n = 0; (await places(page)).length > 1; n++) {
        assert.ok(n < 60, "it was never folded");
        await page.waitForTimeout(100);
      }
      const names = Object.fromEntries(
        [203, 204, 198, 199, 200, 201, 202].map((n) => [
          `r${String(n % 7)}`,
          `Name ${String(n)}`
        ])
      );
      await save(page, ["more", "After"]);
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
      for (let n = 0; (await places(page)).length > 1; n++) {
        assert.ok(n < 60, "it was never folded");
        await page.waitForTimeout(100);
      }
      await page.reload();
      assert.deepEqual((await open(page)).names, {
        a: "4".repeat(1_000_000),
        b: "Meanwhile"
      });
    }));

  it("deletes what a closed tab left once a day has gone by, and never what an open one has", () =>
    alone(async (page) => {
      await open(page);
      const [left, still] = [
        await page.context().newPage(),
        await page.context().newPage()
      ];
      for (const one of [left, still]) {
        await one.goto(page.url());
        await open(one);
        await save(one, ["a", "Campers"]);
      }
      await left.close();
      /** As if all were last used this long ago. */
      const age = (hours: number): Promise<void> =>
        page.evaluate(async (ms) => {
          const db = await (globalThis as unknown as Here).raw();
          const one = db.transaction("heads", "readwrite");
          const each = one.objectStore("heads").openCursor();
          each.onsuccess = () => {
            const at = each.result;
            if (at !== null) {
              at.update({ ...(at.value as object), used: Date.now() - ms });
              at.continue();
            }
          };
          await new Promise((resolve) => {
            one.oncomplete = resolve;
          });
          db.close();
        }, hours * 3_600_000);
      await age(23);
      await page.reload();
      await open(page);
      assert.equal(await heads(page), 3);
      // Looking says this tab still uses its own, though it saved nothing.
      const { id } = JSON.parse(
        await page.evaluate(
          (where) => sessionStorage.getItem(where) ?? "",
          WHERE
        )
      ) as { id: string };
      const used = await page.evaluate(async (mine) => {
        const db = await (globalThis as unknown as Here).raw();
        const asked = db.transaction("heads").objectStore("heads").get(mine);
        const head = await new Promise<{ used: number }>((resolve) => {
          asked.onsuccess = () => {
            resolve(asked.result as { used: number });
          };
        });
        db.close();
        return Date.now() - head.used;
      }, id);
      assert.ok(used < 60_000, String(used));
      await age(25);
      await page.reload();
      await open(page);
      assert.equal(await heads(page), 2);
      assert.equal((await places(page)).length, 3);
      await still.reload();
      assert.deepEqual((await open(still)).names, { a: "Campers" });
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
