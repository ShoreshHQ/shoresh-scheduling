/**
 * Putting a camp back to how it was at a time in the last 30 days (requests/go-back.ts says who may).
 * Cloudflare keeps a history of the camp's object and restores the whole of it, the list of people
 * included, when the object next starts.
 *
 * The way to reverse a restore is kept first, in a second object that the restore doesn't touch.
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

/** A way back that was kept: what to send as `undo`, and when it was asked for. */
export interface Reverse {
  readonly at: string;
  readonly undo: string;
}

/** The parts of an object's storage that hold them. */
export interface Shelf {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
}

const REVERSES = "reverses";
/** How many are kept: none is of use after 30 days, and nobody goes back this often. */
const MOST_KEPT = 50;

/** The newest first. */
export async function keptReverses(shelf: Shelf): Promise<Reverse[]> {
  return (await shelf.get<Reverse[]>(REVERSES)) ?? [];
}

/** One asked for at the same moment takes its place; no earlier one is written over. */
export async function keepReverse(
  shelf: Shelf,
  reverse: Reverse
): Promise<void> {
  const others = (await keptReverses(shelf)).filter(
    ({ at }) => at !== reverse.at
  );
  await shelf.put(REVERSES, [reverse, ...others].slice(0, MOST_KEPT));
}

export class WayBack {
  readonly #storage: DurableObjectStorage;
  readonly #history: () => History;
  readonly #stop: () => void;
  /** A restore was asked for and this object hasn't started again since. */
  #waiting = false;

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

  /** Asks for the restore, and gives the bookmark that reverses it exactly; null when refused. */
  async restore(target: string): Promise<string | null> {
    try {
      const before = await this.#history().onNextSessionRestoreBookmark(target);
      this.#waiting = true;
      return before;
    } catch (error) {
      logFailure("The camp's history could not be asked to go back", error);
      return null;
    }
  }

  /** Stops an object still waiting for its restore, so that the call that asked fails. */
  restartIfWaiting(): void {
    if (this.#waiting) {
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
