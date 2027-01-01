/**
 * A stand-in for Cloudflare's history of a camp's records, which this computer doesn't keep ("The
 * PITR API is not supported in local development"). A test says when to keep a copy of every table;
 * a restore asked for puts that copy back at the camp's next start, as Cloudflare does. Its own
 * tables, named `standIn…`, stay as they are through a restore. It proves what Shoresh asks for and
 * what it does after; that Cloudflare does its part is for the rehearsal.
 */

import type { History } from "../src/storage/go-back.ts";

/** An object's storage with what the stand-in needs of it beyond its tables. */
type Records = DurableObjectStorage & {
  readonly kv: {
    list(): Iterable<[string, unknown]>;
    put(key: string, value: unknown): void;
    delete(key: string): boolean;
  };
  sync(): Promise<void>;
};

interface Kept {
  readonly name: string;
  readonly made: string;
  readonly rows: Record<string, SqlStorageValue>[];
}

/** An object's whole records: its tables, and what it keeps by key. */
interface Copy {
  readonly tables: Kept[];
  readonly keyed: [string, unknown][];
}

function prepared(sql: SqlStorage): void {
  sql.exec(
    `CREATE TABLE IF NOT EXISTS "standInCopy" ("bookmark" TEXT, "at" INTEGER, "tables" TEXT);
     CREATE TABLE IF NOT EXISTS "standInNext" ("bookmark" TEXT);
     CREATE TABLE IF NOT EXISTS "standInAsked" ("asked" TEXT)`
  );
}

/**
 * Ways an object can be made to fail: after its restore; at keeping a way back, at listing them, or at
 * letting go of its claim; by being slow to answer once asked for a restore, or once it kept a way back;
 * at bringing its tables up to date, the first two tries after each start; or the free account's rows for
 * the day being used up: written, at a save or a change to the list of people, or read, at that list,
 * or as the camp looks at its tables, which it does as it starts.
 */
export type Failing =
  | "after-restore"
  | "keeping"
  | "listing"
  | "releasing"
  | "slow"
  | "slow-keeping"
  | "updating-twice"
  | "rows-written"
  | "rows-read"
  | "starting";

/** Every table of the camp's, with how it was made. */
function tablesOf(sql: SqlStorage): { name: string; made: string }[] {
  return sql
    .exec<{ name: string; made: string }>(
      `SELECT "name", "sql" AS "made" FROM sqlite_schema WHERE "type" = 'table'
       AND "name" NOT GLOB 'standIn*' AND "name" NOT GLOB '_cf*' ORDER BY rowid`
    )
    .toArray();
}

/** Keeps every record as it is now, and names that moment. */
export function keepCopy(storage: Records, at: number): string {
  const { sql } = storage;
  prepared(sql);
  const copy: Copy = {
    tables: tablesOf(sql).map(({ name, made }) => ({
      name,
      made,
      rows: sql.exec(`SELECT * FROM "${name}"`).toArray()
    })),
    keyed: [...storage.kv.list()]
  };
  const bookmark = crypto.randomUUID();
  sql.exec(
    `INSERT INTO "standInCopy" VALUES (?, ?, ?)`,
    bookmark,
    at,
    JSON.stringify(copy)
  );
  return bookmark;
}

/** What Shoresh asked the history for, in order. */
export function askedOfHistory(storage: DurableObjectStorage): string[] {
  prepared(storage.sql);
  return storage.sql
    .exec<{ asked: string }>(
      `SELECT "asked" FROM "standInAsked" ORDER BY rowid`
    )
    .toArray()
    .map(({ asked }) => asked);
}

export function standInHistory(storage: Records): History {
  const { sql } = storage;
  prepared(sql);
  const note = (asked: string): void => {
    sql.exec(`INSERT INTO "standInAsked" VALUES (?)`, asked);
  };
  return {
    getCurrentBookmark: () => Promise.resolve(keepCopy(storage, Date.now())),
    getBookmarkForTime: (time) => {
      const at = time;
      note(`time ${new Date(at).toISOString()}`);
      const [copy] = sql
        .exec<{ bookmark: string }>(
          `SELECT "bookmark" FROM "standInCopy" WHERE "at" <= ? ORDER BY "at" DESC LIMIT 1`,
          at
        )
        .toArray();
      return copy === undefined
        ? Promise.reject(new Error("nothing was kept by then"))
        : Promise.resolve(copy.bookmark);
    },
    onNextSessionRestoreBookmark: (bookmark) => {
      note(`restore ${bookmark}`);
      const known = sql
        .exec(`SELECT 1 FROM "standInCopy" WHERE "bookmark" = ?`, bookmark)
        .toArray();
      if (known.length === 0) {
        return Promise.reject(new Error("no such bookmark"));
      }
      const before = keepCopy(storage, Date.now());
      sql.exec(`INSERT INTO "standInNext" VALUES (?)`, bookmark);
      // Written before the answer, so a stop right after can't lose what was asked.
      return storage.sync().then(async () => {
        if (fails(storage, "slow")) {
          await new Promise((done) => setTimeout(done, 1500));
        }
        return before;
      });
    }
  };
}

/** Does a restore that was asked for. Called as the camp starts, before anything reads it. */
export function restoreWaiting(storage: Records): boolean {
  const { sql } = storage;
  // No tables of its own in a camp nobody asked it about: a test counts the camp's tables.
  const asked = sql
    .exec(`SELECT 1 FROM sqlite_schema WHERE "name" = 'standInNext'`)
    .toArray();
  if (asked.length === 0) {
    return false;
  }
  const [next] = sql
    .exec<{ bookmark: string }>(`SELECT "bookmark" FROM "standInNext"`)
    .toArray();
  if (next === undefined) {
    return false;
  }
  storage.transactionSync(() => {
    const [found] = sql
      .exec<{ tables: string }>(
        `SELECT "tables" FROM "standInCopy" WHERE "bookmark" = ?`,
        next.bookmark
      )
      .toArray();
    if (found === undefined) {
      throw new Error("the copy to restore has gone");
    }
    const { tables: kept, keyed } = JSON.parse(found.tables) as Copy;
    for (const [key] of [...storage.kv.list()]) {
      storage.kv.delete(key);
    }
    for (const [key, value] of keyed) {
      storage.kv.put(key, value);
    }
    sql.exec("PRAGMA defer_foreign_keys = ON");
    const now = tablesOf(sql);
    // Emptied before any is dropped, so nothing is left pointing at a row that has gone.
    for (const { name } of now) {
      sql.exec(`DELETE FROM "${name}"`);
    }
    for (const { name } of now.toReversed()) {
      sql.exec(`DROP TABLE "${name}"`);
    }
    for (const { made } of kept) {
      sql.exec(made);
    }
    for (const { name, rows } of kept) {
      for (const row of rows) {
        const columns = Object.keys(row);
        sql.exec(
          `INSERT INTO "${name}" (${columns.map((column) => `"${column}"`).join(", ")})
           VALUES (${columns.map(() => "?").join(", ")})`,
          ...Object.values(row)
        );
      }
    }
    sql.exec(`DELETE FROM "standInNext"`);
  });
  return true;
}

/** Makes this object fail in one way from now on, through any restore. */
export function fail(storage: DurableObjectStorage, how: Failing): void {
  const { sql } = storage;
  sql.exec(`CREATE TABLE IF NOT EXISTS "standInFails" ("how" TEXT)`);
  sql.exec(`INSERT INTO "standInFails" VALUES (?)`, how);
}

/** No longer fails in any way. */
export function mend(storage: DurableObjectStorage): void {
  storage.sql.exec(`DROP TABLE IF EXISTS "standInFails"`);
}

/** As Cloudflare says a day's limit of the free account is passed. */
export const PAST_THE_DAY =
  "Exceeded allowed rows written in Durable Objects free tier.";

export function fails(storage: DurableObjectStorage, how: Failing): boolean {
  const { sql } = storage;
  const made = sql
    .exec(`SELECT 1 FROM sqlite_schema WHERE "name" = 'standInFails'`)
    .toArray();
  return (
    made.length > 0 &&
    sql.exec(`SELECT 1 FROM "standInFails" WHERE "how" = ?`, how).toArray()
      .length > 0
  );
}
