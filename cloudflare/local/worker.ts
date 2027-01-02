/**
 * The Worker as it runs on a developer's computer: the same Shoresh as src/worker.ts, with the
 * made-up Access in local/access.ts and, for the sign-in tests, a made-up list of people. It has a
 * door straight to a camp's tables too (`/local/...`), which puts the made-up camp in and lets the
 * tests break things. Never uploaded: wrangler.jsonc names src/worker.ts, which has none of this in it.
 *
 * `x-local-camp` names which made-up camp a request is about, so each test has its own.
 */
import { campSave } from "../../screens/records/kept-camp.ts";
import { printOf } from "../../screens/records/setup-store.ts";
import { Camp } from "../src/storage/camp.ts";
import {
  askedOfHistory,
  fail,
  fails,
  keepCopy,
  mend,
  PAST_THE_DAY,
  restoreWaiting,
  standInHistory,
  type Failing
} from "./history.ts";
import { WholeCampRows } from "../src/storage/kept-camp.ts";
import { migrate } from "../src/storage/migrations.ts";
import type { Listed, Person } from "../src/access/people.ts";
import type { Change, Changed } from "../src/storage/people.ts";
import { answering, ROUTES } from "../src/requests/requests.ts";
import type { Env } from "../src/settings.ts";
import type {
  Asked,
  GoingTo,
  History,
  Reverse
} from "../src/storage/go-back.ts";
import type { Statement } from "./tables.ts";

/** The next two transactions fail: a step of the tables' update is one (src/storage/migrations.ts). */
function failTwice(storage: DurableObjectStorage): void {
  const real = storage.transactionSync.bind(storage);
  let left = 2;
  storage.transactionSync = <T>(work: () => T): T => {
    if (left > 0) {
      left--;
      throw new Error("the tables can't be brought up to date just now");
    }
    return real(work);
  };
}

/** Refuses to say which tables there are (src/storage/migrations.ts) for as long as the day is to be spent. */
function spentAtStart(storage: DurableObjectStorage): void {
  const { sql } = storage;
  const real = sql.exec.bind(sql);
  sql.exec = <T extends Record<string, SqlStorageValue>>(
    query: string,
    ...values: unknown[]
  ) => {
    if (query.includes('"migration"') && fails(storage, "starting")) {
      throw new Error(PAST_THE_DAY);
    }
    return real<T>(query, ...values);
  };
}

class LocalCamp extends Camp {
  /** Whether this start is the one a restore happened at. */
  readonly #restored: boolean;

  constructor(state: DurableObjectState, env: object) {
    // Before the camp looks at its tables, as Cloudflare does it.
    const restored = restoreWaiting(state.storage);
    if (fails(state.storage, "updating-twice")) {
      failTwice(state.storage);
    }
    if (fails(state.storage, "starting")) {
      spentAtStart(state.storage);
    }
    super(state, env);
    this.#restored = restored;
  }

  fail(how: Failing | ""): void {
    if (how === "") {
      mend(this.ctx.storage);
    } else {
      fail(this.ctx.storage, how);
    }
  }

  override saveWhole(sent: Uint8Array, person: Person): Promise<string> {
    return this.#takenBack(() => super.saveWhole(sent, person));
  }

  override openWhole(sent: Uint8Array, person: Person): Promise<string> {
    return this.#takenBack(() => super.openWhole(sent, person));
  }

  /** Does `work` with its rows refused as past the day once written, when the camp is to fail so. */
  async #takenBack(work: () => Promise<string>): Promise<string> {
    const { storage } = this.ctx;
    const real = storage.transactionSync.bind(storage);
    if (fails(storage, "rows-written")) {
      // Thrown once the rows are written, so the test sees them taken back.
      storage.transactionSync = <T>(work: () => T): T =>
        real(() => {
          work();
          throw new Error(PAST_THE_DAY);
        });
    }
    try {
      return await work();
    } finally {
      storage.transactionSync = real;
    }
  }

  override people(): Promise<Listed[] | null> {
    return this.#spentOn("rows-read", () => super.people());
  }

  override changePeople(change: Change): Promise<Changed | null> {
    return this.#spentOn("rows-written", () => super.changePeople(change));
  }

  /** Does `work` with every statement refused as past the day, when the camp is to fail `how`. */
  async #spentOn<T>(how: Failing, work: () => Promise<T>): Promise<T> {
    const { sql } = this.ctx.storage;
    if (!fails(this.ctx.storage, how)) {
      return work();
    }
    const real = sql.exec.bind(sql);
    sql.exec = () => {
      throw new Error(PAST_THE_DAY);
    };
    try {
      return await work();
    } finally {
      sql.exec = real;
    }
  }

  override async finishGoingBack(): Promise<boolean> {
    if (this.#restored && fails(this.ctx.storage, "after-restore")) {
      throw new Error("the camp is not answering");
    }
    return super.finishGoingBack();
  }

  override async keepReverse(reverse: Asked): Promise<void> {
    if (fails(this.ctx.storage, "keeping")) {
      throw new Error("the way back can't be kept");
    }
    await super.keepReverse(reverse);
    if (fails(this.ctx.storage, "slow-keeping")) {
      await new Promise((done) => setTimeout(done, 1500));
    }
  }

  override async keptReverses(): Promise<Reverse[]> {
    if (fails(this.ctx.storage, "listing")) {
      throw new Error("the ways back can't be read");
    }
    return super.keptReverses();
  }

  override async release(id: string): Promise<void> {
    if (fails(this.ctx.storage, "releasing")) {
      throw new Error("the claim is never let go");
    }
    await super.release(id);
  }

  /** Each made-up camp has its own second object, as the Worker's wrapper below names it. */
  protected override ways(): DurableObjectStub<LocalCamp> {
    const { CAMP } = this.env as LocalEnv;
    return CAMP.getByName(`${this.ctx.id.name ?? ""}.way-back`);
  }

  kvPut(value: string): void {
    this.ctx.storage.kv.put("kept-by-key", value);
  }

  kvGet(): string {
    return String(this.ctx.storage.kv.get("kept-by-key"));
  }

  /** Stands in for Cloudflare's history (history.ts). */
  protected override history(): History {
    return standInHistory(this.ctx.storage);
  }

  /** Keeps a copy of the camp as it is now, to go back to. */
  keepNow(): void {
    keepCopy(this.ctx.storage, Date.now());
  }

  askedOfHistory(): string[] {
    return askedOfHistory(this.ctx.storage);
  }

  /** Runs these in order, all or none, and gives back each one's rows and what it cost. */
  run(statements: string): string {
    const { sql } = this.ctx.storage;
    return this.ctx.storage.transactionSync(() => {
      sql.exec("PRAGMA defer_foreign_keys = ON");
      return JSON.stringify(
        (JSON.parse(statements) as Statement[]).map(({ query, values }) => {
          const cursor = sql.exec(query, ...values);
          const rows = cursor.toArray();
          return {
            rows,
            rowsRead: cursor.rowsRead,
            rowsWritten: cursor.rowsWritten
          };
        })
      );
    });
  }

  /** The rows a save of the camp reads and writes, as Cloudflare counts them, doing it as Camp does. */
  async count(request: string): Promise<string> {
    const { storage } = this.ctx;
    const cursors: { rowsRead: number; rowsWritten: number }[] = [];
    const counted = {
      sql: {
        exec: (query: string, ...values: unknown[]) => {
          const cursor = storage.sql.exec(query, ...values);
          cursors.push(cursor);
          return cursor;
        }
      },
      kv: storage.kv,
      transactionSync: <T>(work: () => T) => storage.transactionSync(work)
    } as unknown as DurableObjectStorage;
    const asked: unknown = JSON.parse(request);
    const person: Person = {
      email: "scheduler@camp.example",
      role: "scheduler"
    };
    const print = await printOf(request);
    const reply = new WholeCampRows(counted).save(
      campSave(asked, ""),
      print,
      person
    );
    return JSON.stringify({
      reply,
      rowsRead: cursors.reduce((sum, { rowsRead }) => sum + rowsRead, 0),
      rowsWritten: cursors.reduce(
        (sum, { rowsWritten }) => sum + rowsWritten,
        0
      ),
      bytesKept: storage.sql.databaseSize
    });
  }

  /** Empties the camp, its tables as they were at this step (src/storage/migrations.ts). */
  async startAt(step: number): Promise<void> {
    await this.ctx.storage.deleteAll();
    migrate(this.ctx.storage, step);
  }

  /** Stops the camp as a restart would: its next request starts it again. */
  restart(): void {
    this.ctx.abort("restarted by a test");
  }
}

interface LocalEnv extends Env {
  readonly CAMP: DurableObjectNamespace<LocalCamp>;
  /** Where the stand-in for Access publishes its keys. */
  readonly LOCAL_KEYS: string;
  /** Made-up people, as JSON, in place of the list the camp keeps (local/server.ts). */
  readonly LOCAL_PEOPLE?: string;
  /** `npm run dev` only: the token given to a request without one. */
  readonly LOCAL_SIGN_IN?: string;
}

const worker = answering<LocalEnv>({
  ask: (env) => (url, init) => {
    const { origin, pathname } = new URL(url);
    return origin === env.ACCESS_TEAM_DOMAIN
      ? fetch(env.LOCAL_KEYS + pathname, init)
      : Promise.reject(new Error("asked someone else for the keys"));
  },
  // A test can say it is later than it is, to see keys and sign-ins grow old.
  now: (request) =>
    Date.now() + Number(request.headers.get("x-local-seconds-later")) * 1000
});

async function local(
  action: string,
  request: Request,
  camp: DurableObjectStub<LocalCamp>
): Promise<Response> {
  switch (action) {
    case "routes":
      return Response.json(
        [...ROUTES].map(([address, { method, needs }]) => [
          address,
          method,
          needs
        ])
      );
    case "run":
      return new Response(await camp.run(await request.text()));
    case "count-keep":
      return new Response(await camp.count(await request.text()));
    case "start-at":
      await camp.startAt(Number(await request.text()));
      return new Response("done");
    case "kv-put":
      await camp.kvPut(await request.text());
      return new Response("done");
    case "kv-get":
      return new Response(await camp.kvGet());
    case "keep-way-back":
      await camp.keepReverse(await request.json<Asked>());
      return new Response("done");
    case "keep-now":
      await camp.keepNow();
      return new Response("done");
    case "fail":
      await camp.fail((await request.text()) as Failing | "");
      return new Response("done");
    case "history":
      return Response.json(await camp.askedOfHistory());
    case "restart":
      // The call that stops it never hears back.
      await Promise.resolve(camp.restart()).catch(() => undefined);
      return new Response("done");
    default:
      return new Response("no such local action", { status: 404 });
  }
}

/**
 * Stands in for the camp's binding: the made-up camp this request is about, under the one name the
 * Worker may ask for, with the made-up people in place of its list when there are some. `cut` loses
 * the connection to the camp before or after it is asked to go back, for good; "the-ask" loses that
 * one call alone. "day-limit" refuses every call, as an object that can't be started for the day does.
 */
function onlyThe(
  made: () => DurableObjectStub<LocalCamp>,
  madeWayBack: () => DurableObjectStub<LocalCamp>,
  madeUp: string | undefined,
  cut: string | null
): LocalEnv["CAMP"] {
  const reached = (): unknown => {
    if (cut === "day-limit") {
      const spent = (): Promise<never> =>
        Promise.reject(new Error(PAST_THE_DAY));
      return {
        readWhole: spent,
        saveWhole: spent,
        openWhole: spent,
        people: spent
      };
    }
    const camp = made();
    const lost = (): Promise<never> =>
      Promise.reject(new Error("the connection to the camp was lost"));
    return {
      readWhole: (request: string) => camp.readWhole(request),
      saveWhole: (sent: Uint8Array, person: Person) =>
        camp.saveWhole(sent, person),
      openWhole: (sent: Uint8Array, person: Person) =>
        camp.openWhole(sent, person),
      findPoint: (to: GoingTo) => camp.findPoint(to),
      goBackTo: async (bookmark: string, id: string) => {
        if (cut === null) {
          await camp.goBackTo(bookmark, id);
          return;
        }
        if (cut === "after-arming") {
          await Promise.resolve(camp.goBackTo(bookmark, id)).catch(
            () => undefined
          );
        }
        await lost();
      },
      finishGoingBack: () =>
        cut === null || cut === "the-ask" ? camp.finishGoingBack() : lost(),
      people: () =>
        madeUp === undefined
          ? camp.people()
          : Promise.resolve(JSON.parse(madeUp) as Listed[]),
      changePeople: (change: Change) => camp.changePeople(change)
    };
  };
  return {
    getByName: (name: string) => {
      if (name === "way-back") {
        return madeWayBack();
      }
      if (name !== "camp") {
        throw new Error("asked for another object than the camp's");
      }
      return reached();
    }
  } as unknown as LocalEnv["CAMP"];
}

export { LocalCamp as Camp };

export default {
  async fetch(request, env) {
    const named = request.headers.get("x-local-camp");
    const camp = env.CAMP.getByName(named ?? "camp");
    const { pathname } = new URL(request.url);
    if (env.RUNS_ON === "this computer" && pathname.startsWith("/local/")) {
      // A page of another site can't send this header without asking first, and is never told yes.
      if (named === null) {
        return new Response("name the camp in x-local-camp", { status: 403 });
      }
      try {
        return await local(pathname.slice("/local/".length), request, camp);
      } catch (error) {
        return new Response(String(error), { status: 500 });
      }
    }
    const signedIn = new Request(request);
    if (
      env.LOCAL_SIGN_IN !== undefined &&
      !request.headers.has("cf-access-jwt-assertion")
    ) {
      signedIn.headers.set("cf-access-jwt-assertion", env.LOCAL_SIGN_IN);
    }
    return worker.fetch(signedIn, {
      ...env,
      CAMP: onlyThe(
        () => env.CAMP.getByName(named ?? "camp"),
        () => env.CAMP.getByName(`${named ?? "camp"}.way-back`),
        env.LOCAL_PEOPLE,
        request.headers.get("x-local-cut")
      )
    });
  }
} satisfies ExportedHandler<LocalEnv>;
