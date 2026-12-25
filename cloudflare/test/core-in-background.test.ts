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
import type { CoreAtWork } from "../../screens/week/open-week.ts";
import { askForSave, coreInBackground } from "../page/core-in-background.ts";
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
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
};

describe("a build is cancelled while a save waits for the core", () => {
  const { Worker: worker } = globalThis;
  let fetches = 0;
  let isReached = true;

  beforeEach((t) => {
    workers = [];
    isBusy = false;
    fetches = 0;
    isReached = true;
    Object.assign(globalThis, { Worker: MadeUpWorker });
    const { mock } = t as TestContext;
    mock.method(globalThis, "fetch", () => {
      fetches += 1;
      return isReached
        ? Promise.resolve(new Response())
        : Promise.reject(new Error("nothing answers"));
    });
    mock.method(WebAssembly, "compileStreaming", () => Promise.resolve({}));
  });
  afterEach(() => {
    Object.assign(globalThis, { Worker: worker });
  });

  /**
   * A camp in the tab with Bunk 1's first cell on Monday locked, and a change to its second, which the
   * core is asked about. The page's core, as the page asks it.
   */
  async function saving(): Promise<{
    readonly core: CoreAtWork;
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
      (request) => askForSave(core, request)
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
              locked: monday.blocks.map((_, b) => b === 0),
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
    core.stop();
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
      core.stop();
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
});
