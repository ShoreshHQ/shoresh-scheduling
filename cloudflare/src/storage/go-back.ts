/**
 * Putting a camp back to how it was at a time in the last 30 days (requests/go-back.ts says who may).
 * Cloudflare keeps a history of the camp's object and restores the whole of it, the list of people
 * included, when the object next starts.
 *
 * So it takes two steps. Ask for the restore; then stop the object and, once it is back, give the camp
 * new revisions, so a page that was open before reads it again and can't save over it. The second step
 * can't be asked for in the first: whatever is written before the restart goes back with the rest.
 */
import { KEPT_FORMAT } from "../../../screens/records/kept-camp.ts";
import type { Person } from "../access/people.ts";
import { logFailure } from "../log.ts";

/** Where to go: a moment, or the bookmark that reverses a restore. */
export type GoingTo = { readonly time: number } | { readonly bookmark: string };

/** Cloudflare's history of one object's records. */
export interface History {
  getBookmarkForTime(time: number): Promise<string>;
  onNextSessionRestoreBookmark(bookmark: string): Promise<string>;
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

  /** Gives the bookmark that reverses it, or null when the history can't go there. */
  async ask(to: GoingTo): Promise<string | null> {
    try {
      const history = this.#history();
      const bookmark =
        "bookmark" in to
          ? to.bookmark
          : await history.getBookmarkForTime(to.time);
      const before = await history.onNextSessionRestoreBookmark(bookmark);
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

  /**
   * New revisions on everything, so nothing read before this is saved from again. The whole camp's
   * is a count that just went back: the time now is past any it has had, at one a save.
   */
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
