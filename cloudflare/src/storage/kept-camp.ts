/**
 * A whole camp as its object keeps it (screens/records/kept-camp.ts, docs/adr/0036): one row for the
 * camp's words and recent saves, one for each season's setup and each week, and the families' rows.
 *
 * A stored row of `keptRow` holds a list of the families' rows: one for most kinds, and a whole bundle's
 * for seats and choices, split into parts so none grows too big to store. So a large camp's Assign writes
 * a few rows, not thousands. Each thing keeps the place it first had while it is kept, which is the order
 * it is read in; one deleted and saved again is read last.
 *
 * A camp of several summers is more than the object's memory holds at once, so a read gives it in pieces,
 * each from one query and all at one revision: a save in between, and the page starts again. Only the
 * families' rows are in pieces: every season and week comes whole with the first (docs/adr/0036).
 */
import {
  changedSince,
  refused,
  type Answer,
  type Failure
} from "../../../screens/records/failure.ts";
import {
  BUNDLED_KINDS,
  bytesIn,
  KEPT_FORMAT,
  KEPT_KINDS,
  MOST_STORED,
  type CampOpen,
  type CampSave,
  type CampToRead,
  type KeptCampRow,
  type NextPiece,
  type WholeCamp
} from "../../../screens/records/kept-camp.ts";
import type { Person } from "../access/people.ts";
import { lastPutBack, markReplaced } from "./go-back.ts";

/** The most a part holds, unless one row alone is bigger. */
const PART_BYTES = 1_000_000;
/** A piece of a read stops before it passes this many characters of stored rows, unless it has none yet. */
const PIECE_CHARS = 4 * 1024 * 1024;
/** How many of the last saves are known again when sent again. One older is refused as changed since. */
const SAVES_KNOWN = 50;
/** Where the parts of a camp file wait for the last one, out of the tables. */
const OPENING = "opening";
/** Of a part's text, so one stored value stays well under the most it may be. */
const CHUNK_CHARS = 500_000;

/** Whose parts are waiting, and how many stored values each takes. */
interface Opening {
  readonly id: string;
  readonly chunks: readonly number[];
}

/** The stored rows that are a run's. */
const IN_RUNS = `"kind" IN (${BUNDLED_KINDS.map((kind) => `'${kind}'`).join(", ")})`;

interface Done {
  readonly id: string;
  readonly print: string;
  readonly revision: number;
}
interface Head {
  readonly revision: number;
  /** The next place to give out. */
  readonly nextPlace: number;
  readonly format: number;
  /** The camp's words and setup saves, as JSON; null until the camp itself was saved. */
  readonly words: string | null;
  readonly done: string;
}
const NEW_CAMP: Head = {
  revision: 0,
  nextPlace: 1,
  format: KEPT_FORMAT,
  words: null,
  done: "[]"
};

/** A family's row as stored, in a part. */
interface Entry {
  readonly place: number;
  readonly format: number;
  readonly id: string;
  readonly row: object;
}

type Changed = KeptCampRow & { readonly place: number };

const NEWER = refused("savedByNewerVersion");

/** Thrown to stop a read or a save before anything is written. */
class Stop extends Error {
  readonly reply: { readonly failure: Failure };
  constructor(reply: { readonly failure: Failure }) {
    super("stopped");
    this.reply = reply;
  }
}

/** Kept in a later form than this one writes, or in none that can be told. */
const isNewer = (format: unknown): boolean =>
  !(typeof format === "number" && format <= KEPT_FORMAT);

/**
 * A season, a week or the words as stored, with the form it was kept in, said only when it isn't the
 * first: one stored before forms were noted is of the first. An earlier one is the page's to bring up.
 */
function formed(text: string): object {
  const { format = 1, ...kept } = JSON.parse(text) as { format?: number };
  if (isNewer(format)) {
    throw new Stop(NEWER);
  }
  return format === 1 ? kept : { ...kept, format };
}

/** As it is stored, its form noted. */
const noted = (one: object): string =>
  JSON.stringify({ ...one, format: KEPT_FORMAT });

function entriesOf(kind: string, text: string): Entry[] {
  const entries = JSON.parse(text) as Entry[];
  if (
    !(KEPT_KINDS as readonly string[]).includes(kind) ||
    entries.some(({ format }) => isNewer(format))
  ) {
    throw new Stop(NEWER);
  }
  return entries;
}

/** The list as the fewest parts that hold it, each a JSON list. */
function partsOf(entries: readonly Entry[]): string[] {
  const parts: string[][] = [];
  let bytes = PART_BYTES;
  for (const entry of entries) {
    const text = JSON.stringify(entry);
    // With the comma or bracket beside it.
    const size = bytesIn(entry) + 1;
    if (bytes + size >= PART_BYTES) {
      parts.push([]);
      bytes = 1;
    }
    parts.at(-1)?.push(text);
    bytes += size;
  }
  return parts.map((part) => `[${part.join(",")}]`);
}

/** Throws when two of them name the same thing. */
function eachOnce<T>(
  all: readonly T[],
  nameOf: (one: T) => readonly string[],
  about: (one: T) => Record<string, string>
): void {
  const seen = new Set<string>();
  for (const one of all) {
    const name = JSON.stringify(nameOf(one));
    if (seen.has(name)) {
      throw new Stop(refused("sentTwice", about(one)));
    }
    seen.add(name);
  }
}

export class WholeCampRows {
  readonly #storage: DurableObjectStorage;

  constructor(storage: DurableObjectStorage) {
    this.#storage = storage;
  }

  /** `same`: nothing was saved, and the camp wasn't put back, since the page read what it holds. */
  read({
    held,
    next,
    apart,
    counted,
    run
  }: Omit<CampToRead, "what">): Answer<WholeCamp | { readonly same: true }> {
    return this.#atOnce(() => {
      const head = this.#head();
      const putBack = lastPutBack(this.#storage)?.mark;
      if (
        held?.revision === head.revision &&
        held.putBack === (putBack ?? null)
      ) {
        return { same: true };
      }
      if (
        [next, run].some(
          (asked) => asked !== null && asked.revision !== head.revision
        )
      ) {
        throw new Stop(changedSince("campChangedSince", {}));
      }
      const isFirst = next === null && run === null;
      const camp =
        !isFirst || head.words === null ? null : this.#camp(head.words);
      const piece = this.#piece(
        run !== null ? { run: run.name } : apart ? "but the runs'" : "all",
        next?.after ?? null,
        camp === null ? 0 : JSON.stringify(camp).length
      );
      const isWhole = next === null && piece.after === null;
      return {
        revision: head.revision,
        ...(putBack !== undefined && { putBack }),
        camp,
        rows: piece.rows.map(([, row]) => row),
        ...(isFirst && apart && { apart: this.#runs() }),
        ...(!isWhole && {
          places: piece.rows.map(([place]) => place),
          ...(counted && {
            has: piece.has,
            ...(isFirst && { of: this.#stored(apart) })
          })
        }),
        ...(piece.after !== null && {
          next: { revision: head.revision, after: piece.after }
        })
      };
    });
  }

  /** The characters stored of the rows a read of the whole camp gives. */
  #stored(isApart: boolean): number {
    return this.#storage.sql
      .exec<{ all: number }>(
        `SELECT COALESCE(SUM(length("entries")), 0) AS "all" FROM "keptRow"
         ${isApart ? `WHERE NOT ${IN_RUNS}` : ""}`
      )
      .one().all;
  }

  /** Every run whose seats or choices are kept. */
  #runs(): string[] {
    return this.#storage.sql
      .exec<{ name: string }>(
        `SELECT DISTINCT "name" FROM "keptRow" WHERE ${IN_RUNS} ORDER BY "name"`
      )
      .toArray()
      .map(({ name }) => name);
  }

  /**
   * The families' rows from `from` on, as many as a piece holds, `size` of it being taken already; each
   * with the place it is read in, and in that order. `after` is where the next piece starts, or null.
   */
  #piece(
    which: "all" | "but the runs'" | { readonly run: string },
    from: NextPiece["after"] | null,
    size: number
  ): {
    readonly rows: [number, KeptCampRow][];
    readonly after: NextPiece["after"] | null;
    /** The characters stored of `rows`. */
    readonly has: number;
  } {
    const rows: [number, KeptCampRow][] = [];
    let has = 0;
    let last: NextPiece["after"] | null = null;
    let after: NextPiece["after"] | null = null;
    const only =
      which === "all"
        ? ""
        : typeof which === "string"
          ? `AND NOT ${IN_RUNS}`
          : `AND ${IN_RUNS} AND "name" = ?`;
    for (const { kind, name, part, entries } of this.#storage.sql.exec<{
      kind: string;
      name: string;
      part: number;
      entries: string;
    }>(
      `SELECT "kind", "name", "part", "entries" FROM "keptRow"
       WHERE ("kind", "name", "part") > (?, ?, ?) ${only} ORDER BY "kind", "name", "part"`,
      from?.kind ?? "",
      from?.name ?? "",
      from?.part ?? -1,
      ...(typeof which === "string" ? [] : [which.run])
    )) {
      size += entries.length;
      if (rows.length > 0 && size > PIECE_CHARS) {
        after = last;
        break;
      }
      has += entries.length;
      for (const { place, format, id, row } of entriesOf(kind, entries)) {
        const known = kind as KeptCampRow["kind"];
        rows.push([
          place,
          {
            // Its own, for the page to bring up.
            format,
            kind: known,
            id,
            bundle: BUNDLED_KINDS.includes(known) ? name : null,
            row: row as Record<string, unknown>
          }
        ]);
      }
      last = { kind, name, part };
    }
    rows.sort(([a], [b]) => a - b);
    return { rows, after, has };
  }

  /** `print` is `printOf` the request as it came. All of it is written, or none. */
  save(
    save: CampSave,
    print: string,
    person: Person
  ): Answer<{ readonly revision: number }> {
    return this.#atOnce(() => {
      const head = this.#head();
      const done = JSON.parse(head.done) as Done[];
      const before = done.find(({ id }) => id === save.saveId);
      if (before !== undefined) {
        if (before.print !== print) {
          throw new Stop(refused("saveIdUsed"));
        }
        return { revision: before.revision };
      }
      if (save.from !== head.revision) {
        throw new Stop(changedSince("campChangedSince", {}));
      }
      // Never one the camp has had. A restore takes the count back (go-back.ts), so it is the time,
      // or one past the last where the clock is behind that or hasn't moved.
      const revision = Math.max(head.revision + 1, Date.now());
      const by = [person.email, new Date().toISOString()] as const;
      let place = head.nextPlace;
      const next = (): number => place++;
      const words =
        save.camp === null ? head.words : this.#saveCamp(save.camp, next, by);
      this.#saveRows(save.rows, next, by);
      this.#saveHead(
        revision,
        place,
        words,
        [...done, { id: save.saveId, print, revision }].slice(-SAVES_KNOWN),
        by
      );
      // The camp has moved on, so an open left halfway can never end: its campers aren't kept on.
      const left: unknown = this.#storage.kv.get(OPENING);
      if (left !== undefined) {
        this.#dropParts(left as Opening);
      }
      return { revision };
    });
  }

  /**
   * A camp file, part by part (`campOpen`). The last replaces all the camp keeps with all the parts, or
   * changes nothing; those before it are only kept aside. Refused when anyone saved since `from`, so the
   * copy the page saved of the camp is the camp replaced.
   */
  open(
    { part, of, save }: CampOpen,
    print: string,
    person: Person
  ): Answer<{ readonly revision: number } | { readonly waiting: number }> {
    return this.#atOnce(() => {
      const head = this.#head();
      const done = JSON.parse(head.done) as Done[];
      const before = done.find(({ id }) => id === save.saveId);
      if (before !== undefined) {
        if (before.print !== print) {
          throw new Stop(refused("saveIdUsed"));
        }
        return { revision: before.revision };
      }
      if (save.from !== head.revision) {
        throw new Stop(changedSince("campChangedSince", {}));
      }
      const { kv, sql } = this.#storage;
      const held: unknown = kv.get(OPENING);
      let waiting = held as Opening | undefined;
      if (part === 0) {
        this.#dropParts(waiting);
        waiting = { id: save.saveId, chunks: [] };
      }
      // Sent again because its reply was lost: it waits already.
      if (
        part < of - 1 &&
        waiting?.id === save.saveId &&
        waiting.chunks.length > part
      ) {
        return { waiting: part };
      }
      // Another file's first part takes the place of these.
      if (waiting?.id !== save.saveId || waiting.chunks.length !== part) {
        throw new Stop(changedSince("campChangedSince", {}));
      }
      if (part < of - 1) {
        const text = JSON.stringify(save);
        const chunks = Math.ceil(text.length / CHUNK_CHARS);
        for (let n = 0; n < chunks; n++) {
          kv.put(
            `${OPENING}:${String(part)}:${String(n)}`,
            text.slice(n * CHUNK_CHARS, (n + 1) * CHUNK_CHARS)
          );
        }
        kv.put(OPENING, {
          id: save.saveId,
          chunks: [...waiting.chunks, chunks]
        });
        return { waiting: part };
      }
      for (const table of ["keptSeason", "keptWeek", "keptRow"]) {
        sql.exec(`DELETE FROM "${table}"`);
      }
      const revision = Math.max(head.revision + 1, Date.now());
      const by = [person.email, new Date().toISOString()] as const;
      let place = 1;
      const next = (): number => place++;
      let words: string | null = null;
      // One part in memory at a time.
      for (let n = 0; n <= waiting.chunks.length; n++) {
        const one = n < waiting.chunks.length ? this.#part(waiting, n) : save;
        if (one.camp !== null) {
          words = this.#saveCamp(one.camp, next, by);
        }
        this.#saveRows(one.rows, next, by);
      }
      if (words === null) {
        // A camp with rows and no record of itself would be taken for a lost one.
        throw new Stop(refused("requestMissing", { field: "camp" }));
      }
      this.#saveHead(
        revision,
        place,
        words,
        [{ id: save.saveId, print, revision }],
        by
      );
      markReplaced(this.#storage);
      this.#dropParts(waiting);
      return { revision };
    });
  }

  /** One that waited, as it was read when it came. */
  #part({ chunks }: Opening, n: number): CampSave {
    let text = "";
    for (let c = 0; c < (chunks[n] ?? 0); c++) {
      text += String(
        this.#storage.kv.get(`${OPENING}:${String(n)}:${String(c)}`)
      );
    }
    return JSON.parse(text) as CampSave;
  }

  #dropParts(opening: Opening | undefined): void {
    opening?.chunks.forEach((chunks, n) => {
      for (let c = 0; c < chunks; c++) {
        this.#storage.kv.delete(`${OPENING}:${String(n)}:${String(c)}`);
      }
    });
    this.#storage.kv.delete(OPENING);
  }

  #saveHead(
    revision: number,
    nextPlace: number,
    words: string | null,
    done: readonly Done[],
    by: readonly [string, string]
  ): void {
    this.#storage.sql.exec(
      `INSERT OR REPLACE INTO "keptCamp"
         ("one", "revision", "nextPlace", "format", "words", "done", "savedBy", "savedAt")
       VALUES (1, ?, ?, ?, ?, ?, ?, ?)`,
      revision,
      nextPlace,
      KEPT_FORMAT,
      words,
      JSON.stringify(done),
      ...by
    );
  }

  /** In one transaction: a `Stop` or anything else thrown takes back all that was written. */
  #atOnce<T>(work: () => T): Answer<T> {
    try {
      return { answer: this.#storage.transactionSync(work) };
    } catch (error) {
      if (error instanceof Stop) {
        return error.reply;
      }
      throw error;
    }
  }

  #head(): Head {
    const [head] = this.#storage.sql
      .exec<Head & Record<string, SqlStorageValue>>(
        `SELECT "revision", "nextPlace", "format", "words", "done" FROM "keptCamp"`
      )
      .toArray();
    if (head !== undefined && isNewer(head.format)) {
      throw new Stop(NEWER);
    }
    return head ?? NEW_CAMP;
  }

  #camp(words: string): NonNullable<WholeCamp["camp"]> {
    const inOrder = <T>(table: "keptSeason" | "keptWeek"): T[] =>
      this.#storage.sql
        .exec<{ kept: string }>(
          `SELECT "kept" FROM "${table}" ORDER BY "place"`
        )
        .toArray()
        .map(({ kept }) => formed(kept) as T);
    const { format = 1, ...said } = formed(words) as { format?: number } & Pick<
      NonNullable<WholeCamp["camp"]>,
      "campWords" | "saves"
    >;
    return {
      format,
      ...said,
      seasons: inOrder("keptSeason"),
      schedules: inOrder("keptWeek")
    };
  }

  /** Gives the words as they are to be kept in the camp's own row. */
  #saveCamp(
    camp: NonNullable<CampSave["camp"]>,
    next: () => number,
    by: readonly [string, string]
  ): string {
    const { campWords, saves, seasons, schedules } = camp;
    const { goneSeasons, goneSchedules } = camp;
    const words = { campWords, saves };
    if (bytesIn(words) > MOST_STORED) {
      throw new Stop(refused("requestTooBig", { field: "camp" }));
    }
    eachOnce(
      [...seasons.map(({ setup }) => setup.season.id), ...goneSeasons],
      (season) => [season],
      (season) => ({ season })
    );
    eachOnce(
      [...schedules, ...goneSchedules],
      ({ season, program, week }) => [season, program, week],
      ({ week }) => ({ week })
    );
    const gone = new Set(goneSeasons);
    const left = schedules.find(({ season }) => gone.has(season));
    if (left !== undefined) {
      // Saved after its season's weeks are taken, it would be left with no season.
      throw new Stop(refused("sentTwice", { week: left.week }));
    }
    const { sql } = this.#storage;
    for (const season of goneSeasons) {
      sql.exec(`DELETE FROM "keptSeason" WHERE "id" = ?`, season);
      sql.exec(`DELETE FROM "keptWeek" WHERE "season" = ?`, season);
    }
    for (const { season, program, week } of goneSchedules) {
      sql.exec(
        `DELETE FROM "keptWeek" WHERE "season" = ? AND "program" = ? AND "week" = ?`,
        season,
        program,
        week
      );
    }
    // A conflict leaves the place as it was.
    for (const season of seasons) {
      sql.exec(
        `INSERT INTO "keptSeason" ("id", "place", "kept", "savedBy", "savedAt")
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT DO UPDATE SET "kept" = excluded."kept",
           "savedBy" = excluded."savedBy", "savedAt" = excluded."savedAt"`,
        season.setup.season.id,
        next(),
        noted(season),
        ...by
      );
    }
    for (const week of schedules) {
      sql.exec(
        `INSERT INTO "keptWeek"
           ("season", "program", "week", "place", "kept", "savedBy", "savedAt")
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT DO UPDATE SET "kept" = excluded."kept",
           "savedBy" = excluded."savedBy", "savedAt" = excluded."savedAt"`,
        week.season,
        week.program,
        week.week,
        next(),
        noted(week),
        ...by
      );
    }
    return noted(words);
  }

  #saveRows(
    rows: readonly KeptCampRow[],
    next: () => number,
    by: readonly [string, string]
  ): void {
    eachOnce(
      rows,
      ({ kind, id }) => [kind, id],
      ({ kind, id }) => ({ kind, id })
    );
    // By where they are stored, so each bundle is read and written once. A new row's place is by where
    // it came in the save, whichever bundle is written first; one kept already stays where it was.
    const stored = new Map<string, Changed[]>();
    for (const one of rows) {
      const at = JSON.stringify([one.kind, one.bundle ?? one.id]);
      const changed = { ...one, place: next() };
      const there = stored.get(at);
      if (there === undefined) {
        stored.set(at, [changed]);
      } else {
        there.push(changed);
      }
    }
    for (const [at, changed] of stored) {
      const [kind, name] = JSON.parse(at) as [string, string];
      this.#saveStored(kind, name, changed, by);
    }
  }

  #saveStored(
    kind: string,
    name: string,
    changed: readonly Changed[],
    by: readonly [string, string]
  ): void {
    const { sql } = this.#storage;
    const were = sql
      .exec<{ part: number; entries: string }>(
        `SELECT "part", "entries" FROM "keptRow"
         WHERE "kind" = ? AND "name" = ? ORDER BY "part"`,
        kind,
        name
      )
      .toArray();
    const entries = new Map(
      were
        .flatMap((part) => entriesOf(kind, part.entries))
        .map((entry) => [entry.id, entry])
    );
    for (const { id, row, place } of changed) {
      if (row === null) {
        // Under another bundle it would stay, though the save was answered as done.
        if (!entries.delete(id) && BUNDLED_KINDS.some((one) => one === kind)) {
          throw new Stop(refused("requestMissing", { kind, id }));
        }
      } else {
        entries.set(id, {
          place: entries.get(id)?.place ?? place,
          format: KEPT_FORMAT,
          id,
          row
        });
      }
    }
    const parts = partsOf(
      [...entries.values()].sort((a, b) => a.place - b.place)
    );
    parts.forEach((part, n) => {
      // One that is as it was isn't written.
      if (were[n]?.entries !== part) {
        sql.exec(
          `INSERT OR REPLACE INTO "keptRow"
             ("kind", "name", "part", "entries", "savedBy", "savedAt")
           VALUES (?, ?, ?, ?, ?, ?)`,
          kind,
          name,
          n,
          part,
          ...by
        );
      }
    });
    if (were.length > parts.length) {
      sql.exec(
        `DELETE FROM "keptRow" WHERE "kind" = ? AND "name" = ? AND "part" >= ?`,
        kind,
        name,
        parts.length
      );
    }
  }
}
