/**
 * A save waiting for the core when a build is cancelled, which stops the core for everyone: it asks
 * the fresh one and is kept (page/core-in-background.ts). The records are the tab's own; only the
 * browser's worker is made up, and it answers with the real core.
 */
import assert from "node:assert/strict";
import {
  afterEach,
  beforeEach,
  describe,
  it,
  type TestContext
} from "node:test";
import { recordsInThisBrowser } from "../../screens/records/in-browser.ts";
import type { CampRecords, OpenedWeek } from "../../screens/records/records.ts";
import { slotsIn } from "../../screens/records/slots.ts";
import {
  coreInBackground,
  type CoreInBackground
} from "../page/core-in-background.ts";
import type { FromCore, ToCore } from "../page/messages.ts";
import { handCamp } from "./by-hand.ts";
import { replyTo } from "./engine.ts";
import { weekOf } from "./place.ts";

/** Every worker started, in order. One that `isBusy` hears what it is asked and never answers. */
let workers: MadeUpWorker[] = [];
let isBusy = false;

class MadeUpWorker extends EventTarget {
  readonly asked: string[] = [];
  isStopped = false;

  constructor() {
    super();
    workers.push(this);
  }
  #say(data: FromCore): void {
    queueMicrotask(() => {
      if (!this.isStopped) {
        this.dispatchEvent(new MessageEvent("message", { data }));
      }
    });
  }
  postMessage(message: ToCore): void {
    if ("module" in message) {
      this.#say({ started: true });
      return;
    }
    this.asked.push(message.request);
    if (!isBusy) {
      this.#say({ answered: message.ask, reply: replyTo(message.request) });
    }
  }
  terminate(): void {
    this.isStopped = true;
  }
}

const until = async (isSo: () => boolean): Promise<void> => {
  const last = Date.now() + 5_000;
  while (!isSo()) {
    assert.ok(Date.now() < last, "it never came");
    await new Promise((resolve) => setImmediate(resolve));
  }
};

describe("a build is cancelled while a save waits for the core", () => {
  const { Worker: worker } = globalThis;
  let fetches = 0;
  let isReached = true;
  /** The core's file, while it is still coming. */
  let coming: Promise<object> = Promise.resolve({});

  beforeEach((t) => {
    workers = [];
    isBusy = false;
    fetches = 0;
    isReached = true;
    coming = Promise.resolve({});
    Object.assign(globalThis, { Worker: MadeUpWorker });
    const { mock } = t as TestContext;
    mock.method(globalThis, "fetch", () => {
      fetches += 1;
      return isReached
        ? Promise.resolve(new Response())
        : Promise.reject(new Error("nothing answers"));
    });
    mock.method(WebAssembly, "compileStreaming", () => coming);
  });
  afterEach(() => {
    Object.assign(globalThis, { Worker: worker });
  });

  /**
   * A camp in the tab with Bunk 1's first cell on Monday locked, and a change to its second, which the
   * core is asked about. The page's core, as the page asks it.
   */
  async function saving(): Promise<{
    readonly core: CoreInBackground;
    readonly read: () => Promise<OpenedWeek>;
    readonly save: () => ReturnType<CampRecords["save"]>;
  }> {
    const camp = handCamp();
    const [monday, ...others] = camp.schedule.days;
    assert.ok(monday);
    const locks = monday.groups.map((_, g) =>
      monday.blocks.map((_b, b) => (g === 0 && b === 0 ? "1" : "")).join(",")
    );
    const days = [{ ...monday, locks }, ...others];
    const kept = { ...camp, schedule: { ...camp.schedule, option: 1, days } };
    const core = coreInBackground("engine.wasm", "core-worker.js");
    const records = recordsInThisBrowser(
      () => Promise.resolve(kept),
      { read: () => null, write: () => undefined },
      core.forSaves
    );
    const read = async (): Promise<OpenedWeek> => {
      const reply = await records.read(weekOf(kept));
      assert.ok("answer" in reply);
      return reply.answer;
    };
    const { seen } = await read();
    const before = slotsIn(monday, 0);
    return {
      core,
      read,
      save: () =>
        records.save({
          what: "handEdit",
          season: kept.season.id,
          program: kept.program.id,
          week: kept.week.id,
          seen,
          runs: [
            {
              date: monday.date,
              group: monday.groups[0]?.id ?? "",
              timeBlocks: monday.blocks.map(({ id }) => id),
              before,
              after: before.map((slot, b) => (b === 1 ? "A:art" : slot)),
              locked: monday.blocks.map((_, b) => (b === 0 ? "1" : "")),
              leaves: null
            }
          ],
          items: [{ kind: "A", id: "art", name: "Art" }]
        })
    };
  }
  const secondCell = ({ schedule }: OpenedWeek): string | undefined => {
    const [day] = schedule.days;
    assert.ok(day);
    return slotsIn(day, 0)[1];
  };

  it("the save asks the fresh core, once, and is kept", async () => {
    const { core, read, save } = await saving();
    isBusy = true;
    const reply = save();
    await until(() => workers[0]?.asked.length === 1);
    isBusy = false;
    core.forBuilds.stop();
    assert.ok("answer" in (await reply));
    assert.equal(secondCell(await read()), "A:art");
    const [first, second] = workers;
    assert.equal(workers.length, 2);
    assert.match(first?.asked[0] ?? "", /"lockGate"/);
    assert.deepEqual(second?.asked, first?.asked);
  });

  it("stopped again, it isn't kept and says so, and the same save works later", async () => {
    const { core, read, save } = await saving();
    const before = await read();
    isBusy = true;
    const reply = save();
    for (const times of [1, 2]) {
      await until(() => workers[times - 1]?.asked.length === 1);
      core.forBuilds.stop();
    }
    assert.deepEqual(await reply, { failure: { kind: "noAnswer" } });
    assert.equal(workers.length, 2);
    assert.deepEqual(await read(), before);
    isBusy = false;
    assert.ok("answer" in (await save()));
    assert.equal(secondCell(await read()), "A:art");
  });

  it("a core that didn't come is waited for once, not twice", async () => {
    const { read, save } = await saving();
    const before = await read();
    isReached = false;
    assert.deepEqual(await save(), { failure: { kind: "noAnswer" } });
    assert.equal(fetches, 1);
    assert.deepEqual(await read(), before);
  });

  it("its file sent to the sign-in page says the sign-in ended, not that nothing answered", async (t) => {
    t.mock.method(globalThis, "fetch", () =>
      Promise.resolve(new Response(null, { status: 302 }))
    );
    const core = coreInBackground("engine.wasm", "core-worker.js");
    await assert.rejects(core.forBuilds.ask("{}"), {
      failure: { kind: "refused", problem: { says: "signInNeeded" } }
    });
  });

  it("a save stopped while the core's file is still coming is asked once it is there", async () => {
    const { promise, resolve } = Promise.withResolvers<object>();
    coming = promise;
    const { core, read, save } = await saving();
    const reply = save();
    await until(() => fetches === 1);
    core.forBuilds.stop();
    resolve({});
    assert.ok("answer" in (await reply));
    assert.equal(secondCell(await read()), "A:art");
    // One file, one worker, asked once: the question that was stopped never reached it.
    assert.equal(fetches, 1);
    assert.deepEqual(
      workers.map(({ asked }) => asked.length),
      [1]
    );
  });

  it("one that never answers is given up on after a minute, and not asked again", async (t) => {
    const { read, save } = await saving();
    const before = await read();
    isBusy = true;
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let answered = 0;
    const ask = (): ReturnType<typeof save> => {
      const reply = save();
      void reply.then(() => {
        answered += 1;
      });
      return reply;
    };
    const first = ask();
    await until(() => workers[0]?.asked.length === 1);
    t.mock.timers.tick(59_999);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual([answered, workers.length], [0, 1]);
    assert.equal(workers[0]?.isStopped, false);
    t.mock.timers.tick(1);
    assert.deepEqual(await first, { failure: { kind: "noAnswer" } });
    assert.equal(workers[0].isStopped, true);
    assert.equal(workers.length, 1);
    assert.deepEqual(await read(), before);
    // The next is asked of a fresh one, which is left running however long after.
    isBusy = false;
    assert.ok("answer" in (await ask()));
    t.mock.timers.tick(120_000);
    assert.deepEqual(
      workers.map(({ isStopped }) => isStopped),
      [true, false]
    );
  });

  it("one asked just before another is given up on has its own minute in all", async (t) => {
    const { forSaves } = coreInBackground("engine.wasm", "core-worker.js");
    isBusy = true;
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const late = /didn't answer in time/;
    const first = assert.rejects(forSaves("one"), late);
    await until(() => workers[0]?.asked.length === 1);
    t.mock.timers.tick(20_000);
    const second = assert.rejects(forSaves("two"), late);
    await until(() => workers[0]?.asked.length === 2);
    t.mock.timers.tick(40_000);
    await first;
    // The second is asked once more, of a fresh one, for what is left of its minute.
    await until(() => workers[1]?.asked.length === 1);
    t.mock.timers.tick(20_000);
    await second;
    assert.equal(workers.length, 2);
  });

  it("a build stopped while the core's file is still coming goes no further", async () => {
    const { promise, resolve } = Promise.withResolvers<object>();
    coming = promise;
    const { forBuilds } = coreInBackground("engine.wasm", "core-worker.js");
    const reply = forBuilds.ask("a week");
    await until(() => fetches === 1);
    forBuilds.stop();
    resolve({});
    await assert.rejects(reply, /the core was stopped/);
    assert.equal(workers.length, 0);
  });

  it("a core that breaks once it has started leaves nobody waiting", async () => {
    const { core, read, save } = await saving();
    const before = await read();
    isBusy = true;
    const build = assert.rejects(
      core.forBuilds.ask("a week"),
      /the core was stopped/
    );
    const reply = save();
    // The save asks a fresh one, which breaks too.
    for (const [times, asked] of [
      [1, 2],
      [2, 1]
    ] as const) {
      await until(() => workers[times - 1]?.asked.length === asked);
      workers[times - 1]?.dispatchEvent(new Event("error"));
    }
    await build;
    assert.deepEqual(await reply, { failure: { kind: "noAnswer" } });
    assert.ok(workers.every(({ isStopped }) => isStopped));
    assert.deepEqual(await read(), before);
    isBusy = false;
    assert.ok("answer" in (await save()));
  });

  it("warmed, its file is fetched before any question, once, and a question then uses it", async () => {
    const { forBuilds, warm } = coreInBackground(
      "engine.wasm",
      "core-worker.js"
    );
    warm();
    warm();
    // The engine's file and its worker's script, each once.
    await until(() => fetches === 2);
    assert.equal(workers.length, 0, "nothing is asked, so no worker starts");
    await forBuilds.ask("a week");
    assert.equal(fetches, 2, "the question found them there");
  });

  it("warmed where nothing answers, it says nothing and is fetched again at the first question", async () => {
    isReached = false;
    const { forBuilds, warm } = coreInBackground(
      "engine.wasm",
      "core-worker.js"
    );
    warm();
    await until(() => fetches === 2);
    await new Promise((resolve) => setTimeout(resolve, 20));
    isReached = true;
    await forBuilds.ask("a week");
    assert.equal(fetches, 3, "only the engine's file is fetched again");
  });
});
