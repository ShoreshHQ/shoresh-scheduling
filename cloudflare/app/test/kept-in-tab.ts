/** What a page's tab keeps (door/shared/shelf.ts), for the walks: read, put there first, or given no room. */
import path from "node:path";
import { build } from "esbuild";
import type { Page } from "playwright-core";
import type * as Shelves from "../door/shared/shelf.ts";
import type * as Tab from "../door/shared/tab.ts";

/** What the page of a walk has once `withShelves` is done. */
export interface WithShelves {
  readonly shelves: typeof Shelves & typeof Tab;
}

const DOOR = path.resolve(import.meta.dirname, "../door/shared");
let code: Promise<string> | undefined;
const bundled = (): Promise<string> =>
  (code ??= build({
    stdin: {
      contents: `import * as shelves from "./shelf.ts"; import * as tab from "./tab.ts"; globalThis.shelves = { ...shelves, ...tab };`,
      resolveDir: DOOR
    },
    bundle: true,
    format: "iife",
    write: false
  }).then(({ outputFiles }) => outputFiles[0]?.text ?? ""));

/** Gives the page the shelf's own code, beside the app's. */
export async function withShelves(page: Page): Promise<void> {
  const isThere = await page.evaluate(() => "shelves" in globalThis);
  if (!isThere) {
    await page.evaluate(await bundled());
  }
}

export interface InTab {
  readonly camp: {
    readonly schedules: readonly object[];
    readonly seasons: readonly object[];
  } | null;
  readonly rows: readonly {
    readonly kind: string;
    readonly id: string;
    readonly row: object | null;
  }[];
}
const NOTHING: InTab = { camp: null, rows: [] };

/** All this tab keeps of a camp, by its key, or of the only one it has open: a later row of an id is instead of an earlier. */
export async function keptIn(page: Page, camp?: string): Promise<InTab> {
  await withShelves(page);
  const kept = await page.evaluate(async (named) => {
    const all = Object.keys(sessionStorage).filter((one) =>
      one.startsWith("app-kept ")
    );
    if (named === null && all.length > 1) {
      throw new Error(`which camp: ${all.join()}?`);
    }
    const where = named === null ? all[0] : `app-kept ${named}`;
    if (where === undefined) {
      return null;
    }
    const { opened, fromTab, readAll } = (globalThis as unknown as WithShelves)
      .shelves;
    const db = await opened();
    const mine = await fromTab(sessionStorage, where);
    const read = mine === null ? null : await readAll(db, mine);
    db.close();
    return read;
  }, camp ?? null);
  if (kept === null) {
    return NOTHING;
  }
  const rows = kept.rows as InTab["rows"];
  return {
    camp: kept.camp as InTab["camp"],
    rows: [
      ...new Map(rows.map((one) => [`${one.kind} ${one.id}`, one])).values()
    ]
  };
}

/** Changes what the only camp in this tab keeps, and opens the page again on it. */
export async function changeKept(
  page: Page,
  change: (kept: InTab) => InTab
): Promise<void> {
  const now = change(await keptIn(page));
  await page.evaluate(async (kept) => {
    const where = Object.keys(sessionStorage).find((one) =>
      one.startsWith("app-kept ")
    );
    const { openShelf } = (globalThis as unknown as WithShelves).shelves;
    const shelf = await openShelf(where ?? "");
    await shelf.keep({
      camp: kept.camp as never,
      isCampNew: true,
      file: shelf.had?.file as string | null,
      rows: kept.rows as never,
      all: () => kept.rows as never
    });
  }, now);
  await page.reload();
}

/** Says in the head of what this tab keeps that it is kept this way: null, with no number at all, as before there was one. */
export async function keptAsFormat(
  page: Page,
  format: number | null,
  camp = "medium"
): Promise<void> {
  await withShelves(page);
  await page.evaluate(
    async ([where, as]) => {
      const { opened, fromTab } = (globalThis as unknown as WithShelves)
        .shelves;
      const mine = await fromTab(sessionStorage, where);
      if (mine === null) {
        throw new Error("nothing is kept");
      }
      const db = await opened();
      const heads = (): IDBObjectStore =>
        db.transaction("heads", "readwrite").objectStore("heads");
      const done = <T>(asked: IDBRequest<T>): Promise<T> =>
        new Promise((resolve, reject) => {
          asked.onsuccess = () => {
            resolve(asked.result);
          };
          asked.onerror = () => {
            reject(new Error("not answered"));
          };
        });
      const head = (await done(heads().get(mine.id))) as {
        started: number;
        nonce: Uint8Array<ArrayBuffer>;
        data: ArrayBuffer;
      };
      const how = (iv: Uint8Array<ArrayBuffer>): AesGcmParams => ({
        name: "AES-GCM",
        iv,
        additionalData: new TextEncoder().encode(
          `${mine.id} head ${String(mine.started)}`
        )
      });
      const which = JSON.parse(
        new TextDecoder().decode(
          await crypto.subtle.decrypt(how(head.nonce), mine.key, head.data)
        )
      ) as Record<string, unknown>;
      const nonce = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt(
        how(nonce),
        mine.key,
        new TextEncoder().encode(
          // Undefined is left out.
          JSON.stringify({ ...which, format: as ?? undefined })
        )
      );
      await done(heads().put({ ...head, nonce, data }, mine.id));
      db.close();
    },
    [`app-kept ${camp}`, format] as const
  );
}

/** A page of the app's own address with nothing on it: what a tab does there, the app finds after. */
export const EMPTY_PAGE = "try/empty.txt";

/** Puts these rows in the tab before the app opens. */
export async function keepFirst(
  page: Page,
  url: string,
  rows: InTab["rows"],
  camp = "medium"
): Promise<void> {
  await page.goto(url);
  await withShelves(page);
  await page.evaluate(
    async ([where, all]) => {
      const { openShelf } = (globalThis as unknown as WithShelves).shelves;
      const shelf = await openShelf(where);
      await shelf.keep({
        camp: null,
        isCampNew: false,
        file: null,
        rows: all as never,
        all: () => all as never
      });
    },
    [`app-kept ${camp}`, rows] as const
  );
}

/**
 * Gives this page room for nothing more, or all it had. Chrome takes seconds to act on a smaller quota
 * it is told of, so its store is made to refuse as a full one does: at once, or once `after` more records are put in it.
 */
export const room = (page: Page, isThere: boolean, after = 0): Promise<void> =>
  page.evaluate(
    ([isRoom, more]) => {
      const store: { put: unknown; really?: unknown } =
        IDBObjectStore.prototype;
      store.really ??= store.put;
      const really = store.really as IDBObjectStore["put"];
      let left = more;
      store.put = isRoom
        ? really
        : function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
            left -= 1;
            if (left < 0) {
              throw new DOMException("Full", "QuotaExceededError");
            }
            return really.call(this, value, key);
          };
    },
    [isThere, after] as const
  );

/** All the app has on this computer, wherever a page may keep something. */
export async function everythingOnDisk(page: Page): Promise<{
  databases: string[];
  camps: number;
  records: number;
  bytes: number;
  caches: number;
  inTab: string[];
}> {
  await withShelves(page);
  return page.evaluate(async () => {
    const { opened } = (globalThis as unknown as WithShelves).shelves;
    const db = await opened();
    const all = (store: string): Promise<{ data: ArrayBuffer }[]> =>
      new Promise((resolve) => {
        const asked = db.transaction(store).objectStore(store).getAll();
        asked.onsuccess = () => {
          resolve(asked.result as { data: ArrayBuffer }[]);
        };
      });
    const [heads, records] = [await all("heads"), await all("records")];
    db.close();
    return {
      databases: (await indexedDB.databases()).map(({ name }) => name ?? ""),
      camps: heads.length,
      records: records.length,
      bytes: records.reduce((sum, { data }) => sum + data.byteLength, 0),
      caches: (await caches.keys()).length,
      inTab: Object.keys(sessionStorage).sort()
    };
  });
}
