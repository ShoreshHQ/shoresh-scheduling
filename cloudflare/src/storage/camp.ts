/**
 * A camp's records: one Durable Object for the whole camp, in the camp's own Cloudflare account.
 * It answers one request at a time from its own SQLite, so nothing changes under a read or a save.
 */
import { DurableObject } from "cloudflare:workers";
import { refused, type Answer } from "../../../screens/records/failure.ts";
import { campSave, campToRead } from "../../../screens/records/kept-camp.ts";
import { whatToRead } from "../../../screens/records/records.ts";
import { changeSent } from "../../../screens/records/sent.ts";
import { readAs, type Shape } from "../../../screens/records/shape.ts";
import {
  setupChange,
  setupToRead,
  usesToRead,
  weekToStart
} from "../../../screens/records/setup.ts";
import { printOf, SetupStore } from "../../../screens/records/setup-store.ts";
import {
  askIn,
  CampSetupRows,
  campWordsNow,
  forOtherPrograms
} from "./camp-setup.ts";
import { CampWeeks } from "./camp-week.ts";
import { core } from "../core/engine.ts";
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
  type Reverse
} from "./go-back.ts";
import { WholeCampRows } from "./kept-camp.ts";
import { logFailure } from "../log.ts";
import { migrate } from "./migrations.ts";
import type { Listed, Person } from "../access/people.ts";

export type SetupAction = "read" | "uses" | "save" | "start-week";

const UNEXPLAINED = { failure: { kind: "unexplained" } };

export class Camp extends DurableObject {
  readonly #weeks: CampWeeks;
  readonly #whole: WholeCampRows;
  readonly #storage: DurableObjectStorage;
  readonly #back: WayBack;
  /** Whether its tables are the ones this code reads (migrations.ts). */
  #tables: "ready" | "newer" | "broken";

  constructor(state: DurableObjectState, env: object) {
    super(state, env);
    this.#storage = state.storage;
    this.#tables = this.#broughtUpToDate();
    this.#weeks = new CampWeeks(
      state.storage,
      core,
      forOtherPrograms(state.storage)
    );
    this.#whole = new WholeCampRows(state.storage);
    this.#back = new WayBack(
      state.storage,
      () => this.history(),
      () => {
        state.abort("putting the camp back");
      }
    );
  }

  #broughtUpToDate(): "ready" | "newer" | "broken" {
    try {
      return migrate(this.#storage) ? "ready" : "newer";
    } catch (error) {
      // The step that failed was put back; the next request tries it again.
      logFailure("The camp's tables could not be brought up to date", error);
      return "broken";
    }
  }

  /** Each takes the request's text and gives the reply's, so it crosses to the Worker as it is. */
  read(request: string): string {
    return this.#reply(request, whatToRead, (what) => this.#weeks.read(what));
  }

  save(request: string, person: Person): string {
    return this.#reply(request, changeSent, (asked) =>
      this.#weeks.save(asked, person)
    );
  }

  /**
   * The whole camp (kept-camp.ts). A `Response`, so its text is streamed to the Worker: as one string
   * it would stop at 32 MiB, the most one call's answer may be, which a camp can save past.
   */
  readWhole(request: string): Response {
    return new Response(
      this.#reply(request, campToRead, () => this.#whole.read())
    );
  }

  async saveWhole(request: string, person: Person): Promise<string> {
    // Worked out first: from here on nothing else runs until the reply is ready.
    const print = await printOf(request);
    return this.#reply(request, campSave, (save) =>
      this.#whole.save(save, print, person)
    );
  }

  /** The season's setup: `action` is the address's own (requests.ts). */
  async setup(
    action: SetupAction,
    request: string,
    person: Person
  ): Promise<string> {
    // Worked out first: from here on nothing else runs until the reply is ready.
    const print = action === "save" ? await printOf(request) : "";
    const ask = askIn(core);
    const store = new SetupStore(
      new CampSetupRows(this.#storage, person),
      (words) => campWordsNow(ask, words)
    );
    switch (action) {
      case "read":
        return this.#reply(request, setupToRead, (what) => store.read(what));
      case "uses":
        return this.#reply(request, usesToRead, (of) => store.uses(of));
      case "save":
        return this.#reply(request, setupChange, (change) =>
          store.save(change, print, ask)
        );
      case "start-week":
        return this.#reply(request, weekToStart, (week) =>
          store.startWeek(week)
        );
    }
  }

  /** Cloudflare's history of this camp; a computer has none, so local/worker.ts stands in. */
  protected history(): History {
    return this.ctx.storage;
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

  finishGoingBack(person: Person): boolean {
    this.#back.stopIfArmed();
    if (this.#state() !== "ready") {
      return false;
    }
    this.#back.renew(person);
    return true;
  }

  /** For the second object alone (theWayBack): the ways back, where no restore of the camp reaches. */
  claim(id: string, now: number): Promise<boolean> {
    return claim(this.ctx.storage, id, now);
  }

  release(id: string): Promise<void> {
    return release(this.ctx.storage, id);
  }

  keepReverse(asked: Asked): Promise<void> {
    return keepReverse(this.ctx.storage, asked);
  }

  reverseDone(id: string, undo: string): Promise<void> {
    return reverseDone(this.ctx.storage, id, undo);
  }

  forgetReverse(id: string): Promise<void> {
    return forgetReverse(this.ctx.storage, id);
  }

  keptReverses(): Promise<Reverse[]> {
    return keptReverses(this.ctx.storage);
  }

  /** Everyone on the camp's list; null when it can't be read. */
  people(): Listed[] | null {
    this.#back.stopIfArmed();
    if (this.#state() !== "ready") {
      return null;
    }
    try {
      return this.#storage.sql
        .exec<{ email: string; role: string }>(
          `SELECT "email", "role" FROM "person" ORDER BY "email"`
        )
        .toArray();
    } catch (error) {
      logFailure("The camp's list of people could not be read", error);
      return null;
    }
  }

  /** Whether its tables can be used, after another try at a step that failed. */
  #state(): "ready" | "newer" | "broken" {
    if (this.#tables === "broken") {
      this.#tables = this.#broughtUpToDate();
    }
    return this.#tables;
  }

  #reply<T>(
    request: string,
    shape: Shape<T>,
    work: (asked: T) => Answer<object>
  ): string {
    // A save that was still being worked out when a restore was asked for.
    this.#back.stopIfArmed();
    const tables = this.#state();
    if (tables !== "ready") {
      return JSON.stringify(
        tables === "newer" ? refused("savedByNewerVersion") : UNEXPLAINED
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
      return JSON.stringify("failure" in asked ? asked : work(asked.answer));
    } catch (error) {
      // Nothing was written.
      logFailure("A camp records request failed", error);
      return JSON.stringify(UNEXPLAINED);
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
