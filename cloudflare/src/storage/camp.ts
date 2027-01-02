/**
 * A camp's records: one Durable Object for the whole camp, in the camp's own Cloudflare account.
 * It answers one request at a time from its own SQLite, so nothing changes under a read or a save.
 */
import { DurableObject } from "cloudflare:workers";
import { refused, type Answer } from "../../../screens/records/failure.ts";
import {
  campOpen,
  campSave,
  campToRead
} from "../../../screens/records/kept-camp.ts";
import { readAs, type Shape } from "../../../screens/records/shape.ts";
import { printOf } from "../../../screens/records/setup-store.ts";
import {
  claim,
  forgetReverse,
  keepReverse,
  keptReverses,
  release,
  reverseDone,
  WayBack,
  type Asked,
  type GoingTo,
  type History,
  type Reverse,
  type Shelf
} from "./go-back.ts";
import { WholeCampRows } from "./kept-camp.ts";
import { isPastTheDay, logFailure } from "../log.ts";
import { textSent } from "./sent.ts";
import { migrate } from "./migrations.ts";
import type { Listed, Person } from "../access/people.ts";
import { changeList, everyone, type Change, type Changed } from "./people.ts";

const UNEXPLAINED = { failure: { kind: "unexplained" } };

/** What the camp keeps: its records and its list of people. */
interface Kept {
  readonly sql: SqlStorage;
  readonly whole: WholeCampRows;
}
type Unready = "newer" | "broken";

export class Camp extends DurableObject {
  /**
   * The one way to what the camp keeps: `answer` is given it only once the camp was looked at for a
   * restore, and runs with nothing in between. A lint rule refuses any other way to the storage here.
   */
  readonly #kept: <T>(answer: (kept: Kept | Unready) => T) => Promise<T>;
  readonly #migrate: () => boolean;
  /** Where the second object keeps the ways back. */
  readonly #shelf: Shelf;
  readonly #pitr: History;
  readonly #back: WayBack;
  /**
   * Whether its tables are the ones this code reads (migrations.ts); or the error that says the day's
   * allowance ran out before that could be told.
   */
  #tables: "ready" | Unready | Error;
  /** Looked at once each time the camp starts, which is when a restore happens; null until then. */
  #looked: Promise<void> | null = null;

  constructor(state: DurableObjectState, env: object) {
    super(state, env);
    this.#migrate = () => migrate(state.storage);
    this.#shelf = state.storage;
    this.#pitr = state.storage;
    this.#tables = this.#broughtUpToDate();
    const kept = {
      sql: state.storage.sql,
      whole: new WholeCampRows(state.storage)
    };
    this.#kept = async (answer) => {
      const tables = await this.#markedIfPutBack();
      this.#back.stopIfArmed();
      return answer(tables === "ready" ? kept : tables);
    };
    this.#back = new WayBack(
      state.storage,
      () => this.history(),
      () => {
        state.abort("putting the camp back");
      }
    );
  }

  #broughtUpToDate(): "ready" | Unready | Error {
    try {
      return this.#migrate() ? "ready" : "newer";
    } catch (error) {
      // The step that failed was put back; the next request tries it again.
      logFailure("The camp's tables could not be brought up to date", error);
      return error instanceof Error && isPastTheDay(error) ? error : "broken";
    }
  }

  /**
   * Each takes the request's text and gives the reply's, so it crosses to the Worker as it is.
   *
   * The whole camp (kept-camp.ts). A `Response`, so its text is streamed to the Worker: as one string
   * it would stop at 32 MiB, the most one call's answer may be, which a camp can save past.
   */
  async readWhole(request: string): Promise<Response> {
    return this.#kept(
      (kept) =>
        new Response(
          this.#reply(kept, request, campToRead, (whole, asked) =>
            whole.read(asked)
          )
        )
    );
  }

  /** One part of a camp file being opened, as a save is sent (kept-camp.ts, `open`). */
  async openWhole(sent: Uint8Array, person: Person): Promise<string> {
    return this.#written(sent, campOpen, (whole, part, print) =>
      whole.open(part, print, person)
    );
  }

  /** As bytes, packed or not (sent.ts): a call takes 32 MiB of them, and a text with one Hebrew letter would be twice its size. */
  async saveWhole(sent: Uint8Array, person: Person): Promise<string> {
    return this.#written(sent, campSave, (whole, save, print) =>
      whole.save(save, print, person)
    );
  }

  async #written<T>(
    sent: Uint8Array,
    shape: Shape<T>,
    work: (whole: WholeCampRows, asked: T, print: string) => Answer<object>
  ): Promise<string> {
    let request: string | null;
    try {
      request = await textSent(sent);
    } catch {
      return JSON.stringify(refused("requestNotJson"));
    }
    if (request === null) {
      return JSON.stringify(refused("requestTooBig"));
    }
    // Worked out first: nothing else runs between the look and the reply.
    const print = await printOf(request);
    return this.#kept((kept) =>
      this.#reply(kept, request, shape, (whole, asked) =>
        work(whole, asked, print)
      )
    );
  }

  /** Cloudflare's history of this camp; a computer has none, so local/worker.ts stands in. */
  protected history(): History {
    return this.#pitr;
  }

  /** The steps of putting the camp back (go-back.ts). None waits for its tables to be read. */
  findPoint(to: GoingTo): Promise<{ target: string; now: string } | null> {
    this.#back.stopIfArmed();
    return this.#back.find(to);
  }

  /**
   * Asks for the restore and restarts, so the call never returns: the way back `id` names says what
   * happened. Nothing else reaches the object in between.
   */
  async goBackTo(bookmark: string, id: string): Promise<void> {
    await this.ctx.blockConcurrencyWhile(async () => {
      const before = await this.#back.arm(bookmark);
      try {
        const ways = this.ways();
        await (before === null
          ? ways.forgetReverse(id)
          : ways.reverseDone(id, before));
      } catch (error) {
        logFailure("What happened to a way back could not be kept", error);
      }
      this.#back.stopIfArmed();
    });
  }

  /** The object that keeps the ways back; local/worker.ts has one for each made-up camp. */
  protected ways(): DurableObjectStub<Camp> {
    return theWayBack(this.env as { CAMP: DurableObjectNamespace<Camp> });
  }

  async finishGoingBack(): Promise<boolean> {
    const ready = (): Promise<boolean> =>
      this.#kept((kept) => typeof kept !== "string");
    // A step that failed as the camp came back is tried once more before it is called unreadable.
    return (await ready()) || (await ready());
  }

  /**
   * Marks the camp when it was put back since it last ran (go-back.ts). Throws while the ways back can't be
   * read: what would be answered then might be taken for the camp it was before.
   *
   * Gives the tables' state as it was for this look. A request is answered by that and no later one: tables
   * that came up to date since weren't looked at.
   */
  async #markedIfPutBack(): Promise<"ready" | Unready> {
    const tables = this.#state();
    if (tables !== "ready") {
      return tables;
    }
    this.#looked ??= Promise.resolve(this.ways().keptReverses()).then(
      ([newest]) => {
        this.#back.renew(newest);
      }
    );
    try {
      await this.#looked;
    } catch (error) {
      this.#looked = null;
      throw error;
    }
    return tables;
  }

  /** For the second object alone (theWayBack): the ways back, where no restore of the camp reaches. */
  claim(id: string, now: number): Promise<boolean> {
    return claim(this.#shelf, id, now);
  }

  release(id: string): Promise<void> {
    return release(this.#shelf, id);
  }

  keepReverse(asked: Asked): Promise<void> {
    return keepReverse(this.#shelf, asked);
  }

  reverseDone(id: string, undo: string): Promise<void> {
    return reverseDone(this.#shelf, id, undo);
  }

  forgetReverse(id: string): Promise<void> {
    return forgetReverse(this.#shelf, id);
  }

  keptReverses(): Promise<Reverse[]> {
    return keptReverses(this.#shelf);
  }

  /** Everyone on the camp's list; null when it can't be read. */
  people(): Promise<Listed[] | null> {
    return this.#kept((kept) => {
      if (typeof kept === "string") {
        return null;
      }
      try {
        return everyone(kept.sql);
      } catch (error) {
        // Said as what it is (requests.ts), not as a list that can't be read.
        if (isPastTheDay(error)) {
          throw error;
        }
        logFailure("The camp's list of people could not be read", error);
        return null;
      }
    });
  }

  /** Makes one change to the list of people; null when it can't be. */
  changePeople(change: Change): Promise<Changed | null> {
    return this.#kept((kept) => {
      if (typeof kept === "string") {
        return null;
      }
      try {
        return changeList(kept.sql, change);
      } catch (error) {
        if (isPastTheDay(error)) {
          throw error;
        }
        logFailure("The camp's list of people could not be changed", error);
        return null;
      }
    });
  }

  /**
   * Whether its tables can be used, after another try at a step that failed. Throws when the day's
   * allowance has run out, which is said as what it is (requests.ts).
   */
  #state(): "ready" | Unready {
    if (this.#tables === "broken" || this.#tables instanceof Error) {
      this.#tables = this.#broughtUpToDate();
    }
    if (this.#tables instanceof Error) {
      throw this.#tables;
    }
    return this.#tables;
  }

  #reply<T>(
    kept: Kept | Unready,
    request: string,
    shape: Shape<T>,
    work: (whole: WholeCampRows, asked: T) => Answer<object>
  ): string {
    if (typeof kept === "string") {
      return JSON.stringify(
        kept === "newer" ? refused("savedByNewerVersion") : UNEXPLAINED
      );
    }
    let json: unknown;
    try {
      json = JSON.parse(request);
    } catch {
      return JSON.stringify(refused("requestNotJson"));
    }
    try {
      const asked = readAs(shape, json);
      return JSON.stringify(
        "failure" in asked ? asked : work(kept.whole, asked.answer)
      );
    } catch (error) {
      // Nothing was written.
      logFailure("A camp records request failed", error);
      return JSON.stringify(
        isPastTheDay(error) ? refused("dayLimit") : UNEXPLAINED
      );
    }
  }
}

/** The camp's one object, always by this name. */
export function theCamp(env: {
  readonly CAMP: DurableObjectNamespace<Camp>;
}): DurableObjectStub<Camp> {
  return env.CAMP.getByName("camp");
}

/** A second object, which nothing restores: it holds the ways back from a restore of the camp's. */
export function theWayBack(env: {
  readonly CAMP: DurableObjectNamespace<Camp>;
}): DurableObjectStub<Camp> {
  return env.CAMP.getByName("way-back");
}
