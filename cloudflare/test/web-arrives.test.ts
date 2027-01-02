/**
 * A camp being read, and a save being sent, as the page is told of them (screens/records/web.ts): a read
 * is given up on only when nothing has come for a while, however long it takes in all.
 */
import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { asking, fileAsItComes, type Send } from "../../screens/records/web.ts";

/** A reply whose body the test gives piece by piece. */
function dribbled() {
  let body: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start: (one) => {
      body = one;
    }
  });
  let signal: AbortSignal | undefined;
  const send: Send = (_address, init) => {
    signal = init.signal ?? undefined;
    signal?.addEventListener("abort", () => {
      body.error(signal?.reason);
    });
    return Promise.resolve(new Response(stream));
  };
  return {
    send,
    give: (text: string) => {
      body.enqueue(new TextEncoder().encode(text));
    },
    end: () => {
      body.close();
    }
  };
}
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) {
    await new Promise((done) => setImmediate(done));
  }
};
const read = (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const reply = dribbled();
  let arrived = 0;
  const answer = asking("/try", reply.send)(
    "camp/read",
    { what: "camp" },
    {
      onArrived: () => {
        arrived += 1;
      }
    }
  );
  return { ...reply, answer, arrived: () => arrived };
};

describe("a camp being read", () => {
  it("is waited for as long as it keeps coming, and says each time some does", async (t) => {
    const { give, end, answer, arrived } = read(t);
    await settle();
    for (const part of ['{"ans', 'wer":', '"all', ' of it"']) {
      t.mock.timers.tick(29_000);
      give(part);
      await settle();
    }
    give("}");
    end();
    assert.deepEqual(await answer, { answered: "all of it" });
    assert.ok(arrived() >= 5, String(arrived()));
  });

  it("is given up on once nothing has come for 30 seconds", async (t) => {
    const { give, answer } = read(t);
    await settle();
    give('{"ans');
    await settle();
    t.mock.timers.tick(30_001);
    assert.deepEqual(await answer, { failure: { kind: "noAnswer" } });
  });
});

/** What won't pack small: only a save that takes a while to send is watched going. */
const LARGE = {
  text: Array.from({ length: 5000 }, () => crypto.randomUUID()).join("")
};
const ADDRESS = "http://camp.test/camp/save";

/** The browser's own way of sending, as far as the page uses it: the test says what becomes of it. */
class Sending extends EventTarget {
  static last: Sending;
  readonly upload = new EventTarget();
  responseURL = "";
  responseText = "";
  status = 0;
  isAborted = false;
  constructor() {
    super();
    Sending.last = this;
  }
  open = (): undefined => undefined;
  setRequestHeader = (): undefined => undefined;
  send = (): undefined => undefined;
  abort(): void {
    this.isAborted = true;
    this.dispatchEvent(new Event("abort"));
  }
  reply(from: string, text: string): void {
    Object.assign(this, {
      responseURL: from,
      responseText: text,
      status: 200
    });
    this.dispatchEvent(new Event("load"));
  }
}
/** Sent as a browser sends it, with nothing else asked of the camp unless it is listed here. */
async function inBrowser(t: TestContext) {
  const also: string[] = [];
  Object.assign(globalThis, {
    XMLHttpRequest: Sending,
    location: new URL("http://camp.test/")
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "XMLHttpRequest");
    Reflect.deleteProperty(globalThis, "location");
  });
  t.mock.method(globalThis, "fetch", (url: string | URL) => {
    also.push(String(url));
    return Promise.resolve({ type: "opaqueredirect", status: 0 });
  });
  const limit = new AbortController();
  t.mock.method(AbortSignal, "timeout", () => limit.signal);
  const told: unknown[] = [];
  const answer = asking("http://camp.test/camp")("save", LARGE, {
    onSent: (...of) => told.push(of)
  });
  // Packing it takes a moment.
  while ((Sending.last as Sending | undefined) === undefined) {
    await settle();
  }
  const sending = Sending.last;
  t.after(() => {
    Reflect.deleteProperty(Sending, "last");
  });
  return { answer, told, also, limit, sending };
}

describe("a save being sent", () => {
  it("passes on how much of it has gone, as the browser tells it", async (t) => {
    const { sending, answer, told } = await inBrowser(t);
    for (const loaded of [10, 40]) {
      sending.upload.dispatchEvent(
        Object.assign(new Event("progress"), {
          lengthComputable: true,
          loaded,
          total: 40
        })
      );
    }
    sending.reply(ADDRESS, '{"answer":1}');
    assert.deepEqual(await answer, { answered: 1 });
    assert.deepEqual(told, [
      [10, 40],
      [40, 40]
    ]);
  });

  it("is stopped when its time is up", async (t) => {
    const { sending, answer, limit } = await inBrowser(t);
    limit.abort();
    assert.ok(sending.isAborted);
    assert.deepEqual(await answer, { failure: { kind: "noAnswer" } });
  });

  it("that fails is no answer, whatever the sign-in has done: it may have arrived", async (t) => {
    const { sending, answer, also } = await inBrowser(t);
    sending.dispatchEvent(new Event("error"));
    assert.deepEqual(await answer, { failure: { kind: "noAnswer" } });
    assert.deepEqual(also, []);
  });

  it("asks for a sign-in when the reply is another address's", async (t) => {
    const { sending, answer } = await inBrowser(t);
    sending.reply("http://sign-in.test/", "<html>");
    assert.match(JSON.stringify(await answer), /signInNeeded/);
  });

  it("that is quickly sent isn't watched, and is sent on to a sign-in, which is seen", async () => {
    let isWatched = true;
    const send: Send = (_address, _init, sent) => {
      isWatched = sent !== undefined;
      return Promise.resolve({
        type: "opaqueredirect",
        status: 0
      } as Response);
    };
    const said = await asking("/try", send)(
      "camp/save",
      {},
      { onSent: () => 0 }
    );
    assert.equal(isWatched, false);
    assert.match(JSON.stringify(said), /signInNeeded/);
  });
});

describe("a camp's file on a slow line", () => {
  it("is waited for as long as it keeps coming", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const reply = dribbled();
    t.mock.method(globalThis, "fetch", reply.send);
    const file = fileAsItComes("/camps/medium.json", {}, 30_000);
    await settle();
    for (const part of ["a", "b", "c"]) {
      t.mock.timers.tick(29_000);
      reply.give(part);
      await settle();
    }
    reply.end();
    assert.deepEqual(await file, { ok: true, text: "abc" });
  });
});
