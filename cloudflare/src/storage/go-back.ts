/**
 * Putting a camp back to how it was at a time in the last 30 days (requests/go-back.ts says who may).
 * Cloudflare keeps a history of the camp's object and restores the whole of it, the list of people
 * included, when the object next starts.
 *
 * The way to reverse a restore is kept first, in a second object that the restore doesn't touch. The
 * camp's object asks for the restore and restarts itself in one step (camp.ts), so no restore is ever
 * left waiting for some later restart to do it.
 *
 * A restored camp can't be saved over from a page that saw something later: weeks and seasons have
 * revisions never repeated, and the whole camp's is at least the time of its save (kept-camp.ts). Once
 * the camp is back it is given new ones all the same, so that a save the restore took back, sent again
 * because its reply was lost, isn't done again.
 */
import { KEPT_FORMAT } from "../../../screens/records/kept-camp.ts";
import type { Person } from "../access/people.ts";
import { logFailure } from "../log.ts";

/** Where to go: a moment, or the bookmark that reverses a restore. */
export type GoingTo = { readonly time: number } | { readonly bookmark: string };

/** Cloudflare's history of one object's records. */
export interface History {
  getCurrentBookmark(): Promise<string>;
  getBookmarkForTime(time: number): Promise<string>;
  onNextSessionRestoreBookmark(bookmark: string): Promise<string>;
}

/** A way back as it is first kept, before the restore is asked for. */
export interface Asked {
  /** One request's own, so that two at the same moment are both kept. */
  readonly id: string;
  readonly at: string;
  /** What to send as `undo`. */
  readonly undo: string;
}

/** `done` once the history took the request; until then nobody knows whether the camp went back. */
export interface Reverse extends Asked {
  readonly done: boolean;
}

/** The parts of an object's storage that hold them. */
export interface Shelf {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
}

/** Restored counts start from here, in seconds: later than any a page reached by saving. */
const REVISIONS_FROM = Date.UTC(2026, 0, 1);

const REVERSES = "reverses";
/** How many are kept: none is of use after 30 days, and nobody goes back this often. */
const MOST_KEPT = 50;
const UNDER_WAY = "underWay";
/** A restore takes seconds. One that died lets the next through after this. */
const HELD_FOR = 2 * 60 * 1000;

interface Counted {
  revision: number;
}
/** A season as kept, as far as its special days' and events' counts go. */
interface SeasonKept {
  revision: string;
  setup: Partial<
    Record<"specialDays" | "specialEvents", { plan: Counted | null }[]>
  >;
}
/** The families' rows held to a count of their own. */
const COUNTED_KINDS = `'schedules', 'electiveRuns'`;

/**
 * New numbers on the camp kept whole. A page takes the restored camp in and goes on
 * (door/web-shelf.ts), so no count it saw may come round again.
 */
function renumber(sql: SqlStorage, since: number): void {
  const raise = (one: Counted): void => {
    one.revision = Math.max(one.revision + 1, since);
  };
  sql.exec(
    `UPDATE "keptWeek" SET "kept" =
       json_set("kept", '$.rev', max(json_extract("kept", '$.rev') + 1, ?))`,
    since
  );
  for (const { id, kept } of sql
    .exec<{ id: string; kept: string }>(`SELECT "id", "kept" FROM "keptSeason"`)
    .toArray()) {
    const season = JSON.parse(kept) as SeasonKept;
    season.revision = crypto.randomUUID();
    const { specialDays = [], specialEvents = [] } = season.setup;
    for (const { plan } of [...specialDays, ...specialEvents]) {
      if (plan !== null) {
        raise(plan);
      }
    }
    sql.exec(
      `UPDATE "keptSeason" SET "kept" = ? WHERE "id" = ?`,
      JSON.stringify(season),
      id
    );
  }
  for (const { kind, name, part, entries } of sql
    .exec<{ kind: string; name: string; part: number; entries: string }>(
      `SELECT "kind", "name", "part", "entries" FROM "keptRow"
        WHERE "kind" IN (${COUNTED_KINDS})`
    )
    .toArray()) {
    const all = JSON.parse(entries) as { row: Counted }[];
    for (const { row } of all) {
      raise(row);
    }
    sql.exec(
      `UPDATE "keptRow" SET "entries" = ? WHERE "kind" = ? AND "name" = ? AND "part" = ?`,
      JSON.stringify(all),
      kind,
      name,
      part
    );
  }
}

interface Claim {
  readonly id: string;
  readonly until: number;
}

/**
 * Takes the one turn at putting the camp back; false while another has it. An object takes nothing
 * else in between reading its storage and writing it, so two can't both get it.
 */
export async function claim(
  shelf: Shelf,
  id: string,
  now: number
): Promise<boolean> {
  const held = await shelf.get<Claim | null>(UNDER_WAY);
  if (held && held.until > now) {
    return false;
  }
  await shelf.put(UNDER_WAY, { id, until: now + HELD_FOR });
  return true;
}

/** Lets the turn go, unless another has taken it since. */
export async function release(shelf: Shelf, id: string): Promise<void> {
  const held = await shelf.get<Claim | null>(UNDER_WAY);
  if (held?.id === id) {
    await shelf.put(UNDER_WAY, null);
  }
}

/** The newest first. */
export async function keptReverses(shelf: Shelf): Promise<Reverse[]> {
  return (await shelf.get<Reverse[]>(REVERSES)) ?? [];
}

export async function keepReverse(shelf: Shelf, asked: Asked): Promise<void> {
  const earlier = await keptReverses(shelf);
  await shelf.put(
    REVERSES,
    [{ ...asked, done: false }, ...earlier].slice(0, MOST_KEPT)
  );
}

/** The history took it: `undo` is now the exact moment the camp will leave. */
export async function reverseDone(
  shelf: Shelf,
  id: string,
  undo: string
): Promise<void> {
  const all = await keptReverses(shelf);
  await shelf.put(
    REVERSES,
    all.map((one) => (one.id === id ? { ...one, undo, done: true } : one))
  );
}

/** The history refused it, so there is nothing to go back from: using it would only lose saves. */
export async function forgetReverse(shelf: Shelf, id: string): Promise<void> {
  const all = await keptReverses(shelf);
  await shelf.put(
    REVERSES,
    all.filter((one) => one.id !== id)
  );
}

export class WayBack {
  readonly #storage: DurableObjectStorage;
  readonly #history: () => History;
  readonly #stop: () => void;
  /** A restore has been asked for, and this object must not answer anything else. */
  #armed = false;

  constructor(
    storage: DurableObjectStorage,
    history: () => History,
    stop: () => void
  ) {
    this.#storage = storage;
    this.#history = history;
    this.#stop = stop;
  }

  /** Where to go, and where the camp is now; null when the history can't. Changes nothing. */
  async find(to: GoingTo): Promise<{ target: string; now: string } | null> {
    try {
      const history = this.#history();
      const now = await history.getCurrentBookmark();
      const target =
        "bookmark" in to
          ? to.bookmark
          : await history.getBookmarkForTime(to.time);
      return { target, now };
    } catch (error) {
      logFailure("The camp's history could not be read", error);
      return null;
    }
  }

  /**
   * Asks for the restore, and gives the bookmark that reverses it exactly; null when refused. The
   * caller stops the object next, whichever it was: a restore asked for is done at the next start,
   * however long off that is, and everything saved until then would go with it.
   */
  async arm(target: string): Promise<string | null> {
    this.#armed = true;
    try {
      return await this.#history().onNextSessionRestoreBookmark(target);
    } catch (error) {
      logFailure("The camp's history could not be asked to go back", error);
      return null;
    }
  }

  /** Restarts an armed object, so that the call that reached it fails instead of being answered. */
  stopIfArmed(): void {
    if (this.#armed) {
      this.#stop();
    }
  }

  /** New revisions on everything, so nothing read before the restore is saved from again. */
  renew(by: Person): void {
    const { sql } = this.#storage;
    const now = new Date();
    this.#storage.transactionSync(() => {
      sql.exec(`UPDATE "season" SET "revision" = ?`, crypto.randomUUID());
      sql.exec(`UPDATE "schedule" SET "revision" = ?`, crypto.randomUUID());
      renumber(sql, Math.floor((now.getTime() - REVISIONS_FROM) / 1000));
      sql.exec(
        `INSERT INTO "keptCamp"
           ("one", "revision", "nextPlace", "format", "words", "done", "savedBy", "savedAt")
         VALUES (1, ?, 1, ?, NULL, '[]', ?, ?)
         ON CONFLICT ("one") DO UPDATE SET
           "revision" = max("revision" + 1, excluded."revision"),
           "savedBy" = excluded."savedBy", "savedAt" = excluded."savedAt"`,
        now.getTime(),
        KEPT_FORMAT,
        by.email,
        now.toISOString()
      );
    });
  }
}
