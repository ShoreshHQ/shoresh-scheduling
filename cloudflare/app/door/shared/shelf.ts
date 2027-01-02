/**
 * Where one camp in one tab is kept: this browser's IndexedDB, which has room for any summer.
 *
 * IndexedDB outlives the tab, so all that is written there is sealed with a key only the tab's
 * sessionStorage has: a new tab, or another visitor, can't read it. The browser gives a closed tab it opens
 * again its key back, and may leave the key in its own files for a while, so how long a camp may still be
 * read is door/shared/tab.ts's. Any page of the app deletes what is older (`tidy`).
 *
 * It is a log. A save adds one record of the rows it changed, writes the camp over the one before if
 * that changed, and says so in the head, in one step. Every record is sealed to its place, and the
 * head says which there are, so one missing, repeated or moved can't be read as if it were whole.
 * A long log is folded into one record while nobody is saving.
 */
import type { KeptCamp } from "../../../../screens/records/setup-in-memory.ts";
import type { KeptRow } from "./kept.ts";
import { held, isOver } from "./tab.ts";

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
    /** The runs whose seats and choices it keeps but left out of `rows`: `bring` gives them. */
    readonly apart?: readonly string[];
  } | null;
  /** All the seats and choices of these runs, of the camp as this page has it; throws when it can't. */
  readonly bring?: (runs: readonly string[]) => Promise<readonly unknown[]>;
  /**
   * It kept something here before, and that can't be read. A camp of its own then opens nothing
   * (kept.ts, `Keeping`), so its shelf leaves what it couldn't read where it is.
   */
  readonly isLost: boolean;
  /** This browser keeps nothing, so a reload starts again. */
  readonly isForgetful: boolean;
  /** When the camp was chosen. */
  readonly started: number;
  /**
   * Only where the camp is kept elsewhere: the mark of its last put-back to an earlier time, or null. What
   * was seen of the camp under another mark may count the same and be another camp's.
   */
  readonly putBack?: string | null;
  /** Only where the camp is kept elsewhere: the revision it was opened at. */
  readonly revision?: number;
  /** Answers once it is written, all of it; else throws, and nothing of it is. One at a time. */
  readonly keep: (save: Save) => Promise<void>;
  /**
   * Only where the camp is kept elsewhere. Null unless a save went unanswered, or someone else's save is
   * known of, and the camp hasn't been read since; then the camp as it is there now, which is taken
   * before anything else is done with it. Rejects, in words a screen shows, while it can't be read.
   */
  readonly readAgain?: () => Promise<Pick<Shelf, "had" | "isLost">> | null;
  /**
   * Finds out whether someone else saved the camp: true when `readAgain` now has theirs to give without
   * asking anything. Never rejects.
   */
  readonly look?: () => Promise<boolean>;
  /** Takes away all that was kept here. */
  readonly clear: () => Promise<void>;
}

const LONGEST_OPENING = 5_000;
const LONGEST_WRITE = 15_000;
/** Folded once it is this long, counted in records or in bytes beyond what a fold would leave. */
const LONG = { records: 200, bytes: 4_000_000 };
/** Folded only when nothing was saved for this long. */
const QUIET = 1_000;

/**
 * The way a camp is kept, said in its head. Raised when a page made before couldn't read what is kept: that
 * page then says so and leaves it (`NewerCamp`), where it would take it for damage and start again.
 */
const FORMAT = 1;

const [HEADS, RECORDS] = ["heads", "records"];

interface Sealed {
  readonly nonce: Uint8Array<ArrayBuffer>;
  readonly data: ArrayBuffer;
}
interface Head extends Sealed {
  /** When the camp was chosen: all that anyone without the key can read, and sealed to it. */
  readonly started: number;
}
/** Which records there are: `first` up to `next`, and the save the camp was last written at. */
interface Which {
  readonly first: number;
  readonly next: number;
  readonly camp: number;
  readonly file: string | null;
  /** How it is kept (FORMAT); a camp kept before there was a number has none, and is of the first. */
  readonly format?: number;
}
interface Mine {
  readonly id: string;
  readonly key: CryptoKey;
  /** When the camp was chosen, in the tab this one was copied from too. */
  readonly started: number;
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

/** The browser took too long: what is there may be whole. */
export class TooSlow extends Error {}
/** A newer Shoresh kept it, in a way this page can't read: whole, so it is left as it is. */
export class NewerCamp extends Error {}
/** Whether it may all be there, so that nothing is written over it. */
const mayBeWhole = (error: unknown): boolean =>
  error instanceof TooSlow || error instanceof NewerCamp;

function inTime<T>(work: Promise<T>, most: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const late = setTimeout(() => {
      reject(new TooSlow("too long"));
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

/** One step: all that `doing` asks for, or none of it. It may wait only for what it asked here. */
function step<T>(
  db: IDBDatabase,
  doing: (heads: IDBObjectStore, records: IDBObjectStore) => Promise<T>
): Promise<T> {
  return new Promise((resolve, reject) => {
    const one = db.transaction([HEADS, RECORDS], "readwrite");
    let why: unknown;
    const stop = (error: unknown): void => {
      why ??= error;
      try {
        one.abort();
      } catch {
        // It is over already, and has said how it went.
      }
    };
    const late = setTimeout(() => {
      stop(new TooSlow("too long"));
    }, LONGEST_WRITE);
    one.onabort = () => {
      clearTimeout(late);
      // Its own error first: `why` may only be that what it asked for was stopped.
      const error: unknown = one.error ?? why;
      reject(error instanceof Error ? error : new Error("not written"));
    };
    const answer = doing(one.objectStore(HEADS), one.objectStore(RECORDS));
    answer.catch(stop);
    one.oncomplete = () => {
      clearTimeout(late);
      resolve(answer);
    };
  });
}

const allOf = (id: string): IDBKeyRange => IDBKeyRange.bound([id], [id, []]);

const placed = (id: string, place: string): Uint8Array<ArrayBuffer> =>
  new TextEncoder().encode(`${id} ${place}`);

const headOf = ({ started }: Mine): string => `head ${String(started)}`;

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

/** Deletes every camp whose day is up, whoever has it open: that page saves nothing more (`forItsDay`). */
export async function tidy(): Promise<void> {
  const db = await opened();
  try {
    await step(db, async (heads, records) => {
      const [ids, all] = await Promise.all([
        done(heads.getAllKeys()),
        done(heads.getAll() as IDBRequest<Head[]>)
      ]);
      all.forEach(({ started }, at) => {
        if (isOver(started)) {
          const id = ids[at] as string;
          heads.delete(id);
          records.delete(allOf(id));
        }
      });
    });
  } finally {
    db.close();
  }
}
/** Now, and every minute this page is open: one that fails is only tried again. */
export function tidiesUp(): void {
  const tidies = (): void => {
    tidy().catch(() => undefined);
  };
  tidies();
  setInterval(tidies, 60_000);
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
  const { id, key, started } = JSON.parse(said) as {
    id: string;
    key: JsonWebKey;
    started: number;
  };
  return {
    id,
    started,
    key: await crypto.subtle.importKey("jwk", key, "AES-GCM", false, [
      "encrypt",
      "decrypt"
    ])
  };
}

const newOne = async (started: number): Promise<Mine> => ({
  started,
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
  /** The head's own nonce, which no other head has; null when nothing is written yet. */
  readonly head: Uint8Array | null;
  /** Bytes in the last whole record of rows, and in those after it. */
  readonly whole: number;
  readonly since: number;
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
  const which = (await unsealed(mine, headOf(mine), head)) as Which;
  if ((which.format ?? FORMAT) > FORMAT) {
    throw new NewerCamp("kept by a newer version");
  }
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
  const bytes = (place: number): number =>
    there.get(String(place))?.data.byteLength ?? 0;
  let since = 0;
  for (let place = which.first + 1; place < which.next; place += 1) {
    since += bytes(place);
  }
  return {
    which,
    camp,
    rows: (rows as unknown[][]).flat(),
    head: head.nonce,
    whole: bytes(which.first),
    since
  };
}

/** Once more before it counts as damage: a browser may fail to read what is whole. Not when it is slow. */
async function readTwice(db: IDBDatabase, mine: Mine): Promise<Read> {
  try {
    return await readAll(db, mine);
  } catch (error) {
    if (mayBeWhole(error)) {
      throw error;
    }
    return await readAll(db, mine);
  }
}

/** Keeps it in memory only: for a browser that keeps nothing. */
const EMPTY: Read = {
  which: { first: 0, next: 0, camp: -1, file: null },
  camp: null,
  rows: [],
  head: null,
  whole: 0,
  since: 0
};

const hadIn = ({ which, camp, rows }: Read): Shelf["had"] =>
  camp === null && rows.length === 0 ? null : { file: which.file, camp, rows };

export const forgetful = (
  isLost: boolean,
  read = EMPTY,
  started = Date.now()
): Shelf => ({
  had: hadIn(read),
  isLost,
  isForgetful: true,
  started,
  keep: () => Promise.resolve(),
  clear: () => Promise.resolve()
});

class InDatabase implements Shelf {
  readonly had: Shelf["had"];
  readonly isLost: boolean;
  readonly isForgetful = false;
  readonly started: number;
  readonly #mine: Mine;
  #db: IDBDatabase | null = null;
  #which: Which;
  /** The nonce of the head it wrote or read last: another there is another page's. */
  #head: Uint8Array | null;
  /** Whether what is written is all there is: not after a write that failed, till one is whole. */
  #isSure = true;
  /** Bytes written since the last whole one, and in it. */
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
    this.started = mine.started;
    this.#head = read.head;
    this.#whole = read.whole;
    this.#since = read.since;
    this.had = hadIn(read);
  }

  readonly keep = (save: Save): Promise<void> => {
    clearTimeout(this.#fold);
    return this.#inTurn(async () => {
      // Again: a save asked for before this one, and written since, may have set it. It would fold without this one.
      clearTimeout(this.#fold);
      if (!this.#isSure || !(await this.#add(save))) {
        await this.#writeWhole(save);
      }
      if (
        this.#which.next - this.#which.first > LONG.records ||
        this.#since > Math.max(LONG.bytes, this.#whole)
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
    // Another page wants the store gone, and waits for this one: the next save opens it again.
    db.onversionchange = () => {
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

  /** False when what is there isn't what this wrote last, so nothing may go onto it. */
  async #add({ camp, isCampNew, rows, file }: Save): Promise<boolean> {
    const { first, next } = this.#which;
    const campText = isCampNew && camp !== null ? JSON.stringify(camp) : null;
    const bytes = await this.#write(
      {
        first,
        next: next + 1,
        camp: campText === null ? this.#which.camp : next,
        file
      },
      JSON.stringify(rows),
      campText
    );
    this.#since += bytes ?? 0;
    return bytes !== null;
  }

  /** All there is, in place of all that was. */
  async #writeWhole(
    { camp, all, file }: Save,
    isStill = () => true
  ): Promise<void> {
    const { next } = this.#which;
    const bytes = await this.#write(
      {
        first: next,
        next: next + 1,
        camp: camp === null ? -1 : next,
        file
      },
      JSON.stringify(all()),
      camp === null ? null : JSON.stringify(camp),
      isStill
    );
    if (bytes === null) {
      return;
    }
    this.#isSure = true;
    this.#since = 0;
    this.#whole = bytes;
  }

  /** The bytes its rows took; null when it was not to be written after all. */
  async #write(
    which: Which,
    rows: string,
    camp: string | null,
    isStill = () => true
  ): Promise<number | null> {
    const mine = this.#mine;
    const place = which.next - 1;
    const [head, record, campRecord] = await Promise.all([
      sealed(mine, headOf(mine), JSON.stringify({ ...which, format: FORMAT })),
      sealed(mine, String(place), rows),
      camp === null ? null : sealed(mine, `camp ${String(place)}`, camp)
    ]);
    if (!isStill()) {
      return null;
    }
    const isAdded = which.first < place;
    try {
      const db = await this.#open();
      if (isAdded && !this.#isSure) {
        throw new Error("closed, so what it adds to may be gone");
      }
      const isWritten = await step(db, async (heads, records) => {
        if (isAdded) {
          const now = await done(
            heads.get(mine.id) as IDBRequest<Head | undefined>
          );
          if (now?.nonce.join() !== this.#head?.join()) {
            return false;
          }
        } else {
          records.delete(allOf(mine.id));
        }
        records.put(record, [mine.id, place]);
        if (campRecord !== null) {
          records.put(campRecord, [mine.id, "camp"]);
        }
        heads.put({ ...head, started: mine.started }, mine.id);
        return true;
      });
      if (!isWritten) {
        return null;
      }
    } catch (error) {
      this.#lose();
      throw error;
    }
    this.#which = which;
    this.#head = head.nonce;
    return record.data.byteLength;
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

/**
 * `where`: the camp's own name in this tab (tab.ts, `nameOf`), once `endDay` left it there. Throws `TooSlow`
 * when the browser took too long to read it, and `NewerCamp` when a newer Shoresh kept it: it stays there, to be
 * asked for again.
 */
export async function openShelf(where: string): Promise<Shelf> {
  let read = EMPTY;
  let isLost = false;
  let started = Date.now();
  try {
    const tab = sessionStorage;
    const isThere = tab.getItem(where) !== null;
    let db: IDBDatabase;
    try {
      db = await opened();
    } catch (error) {
      if (isThere && error instanceof TooSlow) {
        throw error;
      }
      return forgetful(isThere);
    }
    if (isThere) {
      try {
        const before = await fromTab(tab, where);
        if (before === null) {
          throw new Error("no key");
        }
        // Before it is read: the page that had it may still be writing.
        const isMine = await held(before.id);
        read = await readTwice(db, before);
        if (isMine) {
          return new InDatabase(db, before, read, false);
        }
        ({ started } = before);
      } catch (error) {
        if (mayBeWhole(error)) {
          throw error;
        }
        read = EMPTY;
        isLost = true;
        console.error("What this tab kept can't be read, so it isn't used.");
      }
    }
    // New here; or open in another tab, one of the two a copy: it keeps its own from now on, with the same day.
    const mine = await newOne(started);
    await held(mine.id);
    const { file } = read.which;
    const shelf = new InDatabase(
      db,
      mine,
      { ...read, head: null, which: { ...EMPTY.which, file } },
      isLost
    );
    await shelf.keep({
      camp: read.camp as KeptCamp | null,
      isCampNew: true,
      rows: read.rows as KeptRow[],
      file,
      all: () => read.rows as KeptRow[]
    });
    const key = await crypto.subtle.exportKey("jwk", mine.key);
    tab.setItem(where, JSON.stringify({ id: mine.id, key, started }));
    return shelf;
  } catch (error) {
    if (mayBeWhole(error)) {
      throw error;
    }
    return forgetful(isLost, read, started);
  }
}
