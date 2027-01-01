/**
 * A camp being read, and a save being sent, as the page is told of them (screens/records/web.ts): a read
 * is given up on only when nothing has come for a while, however long it takes in all.
 */
import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { asking, type Send } from "../../screens/records/web.ts";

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

describe("a save being sent", () => {
  it("passes on how much of it has gone, as the browser tells it", async () => {
    const told: unknown[] = [];
    const send: Send = (_address, _init, sent) => {
      sent?.(10, 40);
      sent?.(40, 40);
      return Promise.resolve(Response.json({ answer: 1 }));
    };
    await asking("/try", send)("camp/save", {}, { onSent: (...of) => told.push(of) });
    assert.deepEqual(told, [
      [10, 40],
      [40, 40]
    ]);
  });
});
