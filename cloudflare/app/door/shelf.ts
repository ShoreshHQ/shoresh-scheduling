/**
 * Where one camp in one tab is kept: this browser's IndexedDB, which has room for any summer.
 *
 * IndexedDB outlives the tab, so all that is written there is sealed with a key only the tab's
 * sessionStorage has: once the tab is gone, nobody can read it. What is left is deleted when the app
 * is next open, a day after it was last used (`tidy`).
 *
 * It is a log. A save adds one record of the rows it changed, writes the camp over the one before if
 * that changed, and says so in the head, in one step. Every record is sealed to its place, and the
 * head says which there are, so one missing, repeated or moved can't be read as if it were whole.
 * A long log is folded into one record while nobody is saving.
 */
import type { KeptCamp } from "../../../screens/records/setup-in-memory.ts";
import type { KeptRow } from "./kept.ts";

/** What one save changes. */
export interface Save {
  readonly camp: KeptCamp | null;
  readonly isCampNew: boolean;
  /** The rows it added, changed or deleted. */
  readonly rows: readonly KeptRow[];
  /** The print of the camp's file the rows go over; null while it isn't known. */
  readonly file: string | null;
  /** Every row kept here by then, to write whole. */
  readonly all: () => readonly KeptRow[];
}

export interface Shelf {
  /** What this tab kept here before, not checked yet; a later row of an id is instead of an earlier. */
  readonly had: {
    readonly file: unknown;
    readonly camp: unknown;
    readonly rows: readonly unknown[];
  } | null;
  /** It kept something here before, and that can't be read. */
  readonly isLost: boolean;
  /** This browser keeps nothing, so a reload starts again. */
  readonly isForgetful: boolean;
  /** Answers once it is written, all of it; else throws, and nothing of it is. One at a time. */
  readonly keep: (save: Save) => Promise<void>;
  /** Takes away all that was kept here. */
  readonly clear: () => Promise<void>;
}

const LONGEST_OPENING = 5_000;
const LONGEST_WRITE = 15_000;
/** A reload may come just before the page it replaces lets go. */
const LONGEST_HANDOVER = 1_000;
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** Folded once it is this long, counted in records or in letters beyond what a fold would leave. */
const LONG = { records: 200, letters: 4_000_000 };
/** Folded only when nothing was saved for this long. */
const QUIET = 1_000;

const [HEADS, RECORDS] = ["heads", "records"];
const LOCK = "app-kept ";

interface Sealed {
  readonly nonce: Uint8Array<ArrayBuffer>;
  readonly data: ArrayBuffer;
}
interface Head extends Sealed {
  /** When it was last used: all that anyone without the key can read. */
  readonly used: number;
}
/** Which records there are: `first` up to `next`, and the save the camp was last written at. */
interface Which {
  readonly first: number;
  readonly next: number;
  readonly camp: number;
  readonly file: string | null;
}
interface Mine {
  readonly id: string;
  readonly key: CryptoKey;
}

const done = <T>(asked: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    asked.onsuccess = () => {
      resolve(asked.result);
    };
    asked.onerror = () => {
      reject(asked.error ?? new Error("not answered"));
    };
  });

function inTime<T>(work: Promise<T>, most: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const late = setTimeout(() => {
      reject(new Error("too long"));
    }, most);
    work.then(resolve, reject).finally(() => {
      clearTimeout(late);
    });
  });
}

export function opened(): Promise<IDBDatabase> {
  const asked = indexedDB.open("app-kept", 1);
  asked.onupgradeneeded = () => {
    asked.result.createObjectStore(HEADS);
    asked.result.createObjectStore(RECORDS);
  };
  return inTime(done(asked), LONGEST_OPENING);
}

/** One step: all that `doing` asks for, or none of it. */
function step(
  db: IDBDatabase,
  doing: (heads: IDBObjectStore, records: IDBObjectStore) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const one = db.transaction([HEADS, RECORDS], "readwrite");
    const late = setTimeout(() => {
      try {
        one.abort();
      } catch {
        // It is being written after all: it says so itself.
      }
    }, LONGEST_WRITE);
    one.oncomplete = () => {
      clearTimeout(late);
      resolve();
    };
    one.onabort = () => {
      clearTimeout(late);
      reject(one.error ?? new Error("not written"));
    };
    try {
      doing(one.objectStore(HEADS), one.objectStore(RECORDS));
    } catch (error) {
      // What it asked for before this would be written alone.
      one.abort();
      throw error;
    }
  });
}

const allOf = (id: string): IDBKeyRange => IDBKeyRange.bound([id], [id, []]);

const placed = (id: string, place: string): Uint8Array<ArrayBuffer> =>
  new TextEncoder().encode(`${id} ${place}`);

async function sealed(
  { id, key }: Mine,
  place: string,
  text: string
): Promise<Sealed> {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, additionalData: placed(id, place) },
    key,
    new TextEncoder().encode(text)
  );
  return { nonce, data };
}

async function unsealed(
  { id, key }: Mine,
  place: string,
  { nonce, data }: Sealed
): Promise<unknown> {
  const text = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: nonce, additionalData: placed(id, place) },
    key,
    data
  );
  return JSON.parse(new TextDecoder().decode(text));
}

/** Holds this id for as long as the page is there; false when another page has it. */
function held(id: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    navigator.locks
      .request(
        LOCK + id,
        { signal: AbortSignal.timeout(LONGEST_HANDOVER) },
        () => {
          resolve(true);
          return new Promise(() => undefined);
        }
      )
      .catch((error: unknown) => {
        const isHeld =
          error instanceof DOMException && error.name === "TimeoutError";
        if (isHeld) {
          resolve(false);
        } else {
          reject(new Error("no locks here", { cause: error }));
        }
      });
  });
}

/** Deletes what no open tab holds and none used for a day, and says these are still used. */
async function tidy(db: IDBDatabase, mine: string): Promise<void> {
  const { held: locks = [] } = await navigator.locks.query();
  const open = new Set(locks.map(({ name }) => name));
  const now = Date.now();
  await step(db, (heads, records) => {
    const each = heads.openCursor();
    each.onsuccess = () => {
      const at = each.result;
      if (at === null) {
        return;
      }
      const id = at.key as string;
      const head = at.value as Head;
      if (id === mine) {
        at.update({ ...head, used: now });
      } else if (!open.has(LOCK + id) && Math.abs(now - head.used) >= DAY) {
        at.delete();
        records.delete(allOf(id));
      }
      at.continue();
    };
  });
}

/** What the tab says of this camp: whose it is, and the key. */
export async function fromTab(
  tab: Storage,
  where: string
): Promise<Mine | null> {
  const said = tab.getItem(where);
  if (said === null) {
    return null;
  }
  const { id, key } = JSON.parse(said) as { id: string; key: JsonWebKey };
  return {
    id,
    key: await crypto.subtle.importKey("jwk", key, "AES-GCM", false, [
      "encrypt",
      "decrypt"
    ])
  };
}

const newOne = async (): Promise<Mine> => ({
  id: crypto.randomUUID(),
  key: await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
    "decrypt"
  ])
});

interface Read {
  readonly which: Which;
  readonly camp: unknown;
  readonly rows: readonly unknown[];
}

/** All that is kept under this id, as it was at one moment; throws when any of it isn't as it was written. */
export async function readAll(db: IDBDatabase, mine: Mine): Promise<Read> {
  const { id } = mine;
  const one = db.transaction([HEADS, RECORDS]);
  const [head, keys, records] = await inTime(
    Promise.all([
      done(one.objectStore(HEADS).get(id) as IDBRequest<Head | undefined>),
      done(one.objectStore(RECORDS).getAllKeys(allOf(id))),
      done(one.objectStore(RECORDS).getAll(allOf(id)) as IDBRequest<Sealed[]>)
    ]),
    LONGEST_WRITE
  );
  if (head === undefined) {
    throw new Error("nothing is there");
  }
  const which = (await unsealed(mine, "head", head)) as Which;
  const there = new Map(
    keys.map((key, at) => [String((key as unknown[])[1]), records[at]])
  );
  const read = (at: string, place: string): Promise<unknown> => {
    const record = there.get(at);
    if (record === undefined) {
      throw new Error("a record is missing");
    }
    return unsealed(mine, place, record);
  };
  const camp =
    which.camp < 0 ? null : await read("camp", `camp ${String(which.camp)}`);
  const rows = await Promise.all(
    Array.from({ length: which.next - which.first }, (_, at) => {
      const place = String(which.first + at);
      return read(place, place);
    })
  );
  return { which, camp, rows: (rows as unknown[][]).flat() };
}

/** Keeps it in memory only: for a browser that keeps nothing. */
export const forgetful = (isLost: boolean): Shelf => ({
  had: null,
  isLost,
  isForgetful: true,
  keep: () => Promise.resolve(),
  clear: () => Promise.resolve()
});

class InDatabase implements Shelf {
  readonly had: Shelf["had"];
  readonly isLost: boolean;
  readonly isForgetful = false;
  readonly #mine: Mine;
  #db: IDBDatabase | null = null;
  #which: Which;
  /** Whether what is written is all there is: not after a write that failed, till one is whole. */
  #isSure = true;
  /** Letters written since the last whole one, and in it. */
  #since = 0;
  #whole = 0;
  #last: Promise<unknown> = Promise.resolve();
  #waiting = 0;
  #fold: ReturnType<typeof setTimeout> | undefined;

  constructor(db: IDBDatabase, mine: Mine, read: Read, isLost: boolean) {
    this.#use(db);
    this.#mine = mine;
    this.#which = read.which;
    this.isLost = isLost;
    const { camp, rows } = read;
    this.had =
      camp === null && rows.length === 0
        ? null
        : { file: read.which.file, camp, rows };
  }

  readonly keep = (save: Save): Promise<void> => {
    clearTimeout(this.#fold);
    return this.#inTurn(async () => {
      await (this.#isSure ? this.#add(save) : this.#writeWhole(save));
      if (
        this.#which.next - this.#which.first > LONG.records ||
        this.#since > Math.max(LONG.letters, this.#whole)
      ) {
        this.#foldLater(save);
      }
    });
  };

  readonly clear = (): Promise<void> =>
    this.#inTurn(() =>
      this.#writeWhole({
        camp: null,
        isCampNew: true,
        rows: [],
        file: null,
        all: () => []
      })
    );

  readonly tidy = (): Promise<void> =>
    this.#inTurn(async () => {
      await tidy(await this.#open(), this.#mine.id);
    });

  /** No two at once, whoever asks. */
  #inTurn(work: () => Promise<void>): Promise<void> {
    this.#waiting += 1;
    const mine = this.#last.then(work).finally(() => {
      this.#waiting -= 1;
    });
    this.#last = mine.catch(() => undefined);
    return mine;
  }

  /** Again after the browser closed it. */
  async #open(): Promise<IDBDatabase> {
    if (this.#db === null) {
      return this.#use(await opened());
    }
    return this.#db;
  }
  #use(db: IDBDatabase): IDBDatabase {
    db.onclose = () => {
      this.#lose();
    };
    this.#db = db;
    return db;
  }
  #lose(): void {
    this.#isSure = false;
    this.#db?.close();
    this.#db = null;
  }

  async #add({ camp, isCampNew, rows, file }: Save): Promise<void> {
    const { first, next } = this.#which;
    const text = JSON.stringify(rows);
    const campText = isCampNew && camp !== null ? JSON.stringify(camp) : null;
    await this.#write(
      {
        first,
        next: next + 1,
        camp: campText === null ? this.#which.camp : next,
        file
      },
      text,
      campText
    );
    this.#since += text.length;
  }

  /** All there is, in place of all that was. */
  async #writeWhole(
    { camp, all, file }: Save,
    isStill = () => true
  ): Promise<void> {
    const { next } = this.#which;
    const text = JSON.stringify(all());
    const isWritten = await this.#write(
      { first: next, next: next + 1, camp: camp === null ? -1 : next, file },
      text,
      camp === null ? null : JSON.stringify(camp),
      isStill
    );
    if (!isWritten) {
      return;
    }
    this.#isSure = true;
    this.#since = 0;
    this.#whole = text.length;
  }

  async #write(
    which: Which,
    rows: string,
    camp: string | null,
    isStill = () => true
  ): Promise<boolean> {
    const mine = this.#mine;
    const place = which.next - 1;
    const [head, record, campRecord] = await Promise.all([
      sealed(mine, "head", JSON.stringify(which)),
      sealed(mine, String(place), rows),
      camp === null ? null : sealed(mine, `camp ${String(place)}`, camp)
    ]);
    if (!isStill()) {
      return false;
    }
    try {
      const db = await this.#open();
      if (which.first < place && !this.#isSure) {
        throw new Error("closed, so what it adds to may be gone");
      }
      await step(db, (heads, records) => {
        if (which.first === place) {
          records.delete(allOf(mine.id));
        }
        records.put(record, [mine.id, place]);
        if (campRecord !== null) {
          records.put(campRecord, [mine.id, "camp"]);
        }
        heads.put({ ...head, used: Date.now() }, mine.id);
      });
    } catch (error) {
      this.#lose();
      throw error;
    }
    this.#which = which;
    return true;
  }

  /** One whole record in place of the log, once nobody has saved for a while; a save goes first. */
  #foldLater(save: Save): void {
    this.#fold = setTimeout(() => {
      if (this.#waiting > 0) {
        return;
      }
      this.#inTurn(() =>
        this.#writeWhole(save, () => this.#waiting === 1)
      ).catch(() => undefined);
    }, QUIET);
  }
}

const EMPTY: Read = {
  which: { first: 0, next: 0, camp: -1, file: null },
  camp: null,
  rows: []
};

/** `where`: the camp's own name in this tab. */
export async function openShelf(where: string): Promise<Shelf> {
  let isLost = false;
  try {
    const tab = sessionStorage;
    isLost = tab.getItem(where) !== null;
    const db = await opened();
    let before: Mine | null = null;
    let read: Read = EMPTY;
    if (isLost) {
      try {
        before = await fromTab(tab, where);
        if (before !== null) {
          read = await readAll(db, before);
        }
        isLost = false;
      } catch {
        before = null;
        console.error("What this tab kept can't be read, so it isn't used.");
      }
    }
    if (before !== null && (await held(before.id))) {
      return await ready(new InDatabase(db, before, read, false));
    }
    // New here; or a copy of a tab that is still open, which keeps its own from now on.
    const mine = await newOne();
    await held(mine.id);
    const shelf = new InDatabase(
      db,
      mine,
      { ...read, which: { ...EMPTY.which, file: read.which.file } },
      isLost
    );
    await shelf.keep({
      camp: read.camp as KeptCamp | null,
      isCampNew: true,
      rows: read.rows as KeptRow[],
      file: read.which.file,
      all: () => read.rows as KeptRow[]
    });
    const key = await crypto.subtle.exportKey("jwk", mine.key);
    tab.setItem(where, JSON.stringify({ id: mine.id, key }));
    return await ready(shelf);
  } catch {
    return forgetful(isLost);
  }
}

async function ready(shelf: InDatabase): Promise<Shelf> {
  await shelf.tidy();
  setInterval(() => {
    shelf.tidy().catch(() => undefined);
  }, HOUR);
  return shelf;
}
