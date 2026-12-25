/**
 * The local Worker starts even when another program takes one of its ports first. Wrangler picks up
 * a port only after this program has let it go, so in between anything on the computer may take it.
 */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { Server as WebServer } from "node:http";
import { createServer, Server, type AddressInfo } from "node:net";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, it, mock } from "node:test";
import { startLocal, TRIES, type LocalServer } from "../local/server.ts";

const IN_USE = /^Error: The Worker did not start:\n[^]*Address already in use/;

const close: Server["close"] = Reflect.get(Server.prototype, "close");
const listen = Reflect.get(Server.prototype, "listen") as (
  ...args: unknown[]
) => Server;

const portOf = (server: Server): number =>
  (server.address() as AddressInfo).port;

/** Holds a port, as another program would. */
function hold(port: number): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      resolve(server);
    });
  });
}

let others: Server[] = [];

/** Every port picked and let go from now on; each that `takes` says is taken at once. */
function letGo(takes: (nth: number) => boolean): number[] {
  const ports: number[] = [];
  mock.method(
    Server.prototype,
    "close",
    function (this: Server, done?: () => void) {
      // The stand-in for Access is no picked port.
      if (this instanceof WebServer || others.includes(this)) {
        return close.call(this, done);
      }
      const port = portOf(this);
      const nth = ports.push(port) - 1;
      return close.call(this, () => {
        if (!takes(nth)) {
          done?.();
          return;
        }
        void hold(port).then((other) => {
          others.push(other);
          done?.();
        });
      });
    }
  );
  return ports;
}

const emit = Reflect.get(EventEmitter.prototype, "emit") as (
  ...args: unknown[]
) => boolean;
const push: Readable["push"] = Reflect.get(Readable.prototype, "push");

/** What a program says of a taken port comes only once it has ended, as it may. */
function lastWordsComeLate(): { late: number } {
  const seen = { late: 0 };
  const kept = new Map<Readable, unknown[]>();
  mock.method(
    Readable.prototype,
    "push",
    function (this: Readable, chunk: unknown) {
      const waiting = kept.get(this);
      if (waiting !== undefined) {
        waiting.push(chunk);
        return true;
      }
      if (String(chunk).includes("Address already in use")) {
        kept.set(this, [chunk]);
        return true;
      }
      return push.call(this, chunk);
    }
  );
  mock.method(
    EventEmitter.prototype,
    "emit",
    function (this: EventEmitter, ...args: unknown[]) {
      if (args[0] === "exit" && kept.size > 0) {
        setTimeout(() => {
          for (const [stream, chunks] of kept) {
            seen.late++;
            for (const chunk of chunks) {
              push.call(stream, chunk);
            }
          }
          kept.clear();
        }, 100);
      }
      return emit.apply(this, args);
    }
  );
  return seen;
}

/** The timers that keep this program running. */
const timers = (): number =>
  process.getActiveResourcesInfo().filter((one) => one === "Timeout").length;

async function answers(server: LocalServer): Promise<void> {
  const response = await fetch(server.url, { headers: server.headers });
  await response.arrayBuffer();
  assert.equal(response.status, 200);
}

describe("the local Worker's ports", () => {
  afterEach(() => {
    mock.restoreAll();
    for (const other of others) {
      other.close();
    }
    others = [];
  });

  for (const [nth, which] of ["its own", "its inspector's"].entries()) {
    it(`starts on others when something takes ${which} first`, async () => {
      const ports = letGo((one) => one === nth);
      const server = await startLocal({ minutes: 2 });
      try {
        assert.equal(others.length, 1);
        assert.equal(ports.length, 4);
        assert.deepEqual(
          [Number(new URL(server.url).port), server.inspectorPort],
          ports.slice(2)
        );
        await answers(server);
      } finally {
        await server.stop();
      }
    });
  }

  it("gives up after a few tries, with the whole log", async () => {
    const ports = letGo(() => true);
    await assert.rejects(startLocal({ minutes: 2 }), IN_USE);
    assert.equal(ports.length, 2 * TRIES);
  });

  it("fails at once when the port asked for is taken", async () => {
    const other = await hold(0);
    others.push(other);
    const ports = letGo(() => false);
    await assert.rejects(
      startLocal({ minutes: 2, port: portOf(other) }),
      IN_USE
    );
    assert.equal(ports.length, 2);
  });

  it("fails at once when anything else is wrong", async () => {
    const ports = letGo(() => false);
    await assert.rejects(
      // Its records can't be kept inside a file.
      startLocal({
        minutes: 2,
        recordsIn: path.join(import.meta.filename, "in")
      }),
      (error: Error) => {
        assert.match(error.message, /^The Worker did not start:\n[^]*\w/);
        assert.doesNotMatch(error.message, /Address already in use/);
        return true;
      }
    );
    assert.equal(ports.length, 2);
  });

  it("hears what it says last, even after it has ended", async () => {
    letGo((nth) => nth === 0);
    const words = lastWordsComeLate();
    const server = await startLocal({ minutes: 2 });
    try {
      assert.equal(words.late, 1);
      await answers(server);
    } finally {
      await server.stop();
    }
  });

  it("leaves no time limit running when it can't be started at all", async () => {
    const node = process.execPath;
    const before = timers();
    process.execPath = path.join(import.meta.dirname, "no-such-program");
    try {
      await assert.rejects(startLocal({ minutes: 1 }), { code: "ENOENT" });
    } finally {
      process.execPath = node;
    }
    assert.equal(timers(), before);
  });

  it("never gives two of its own parts the same port", async () => {
    // The computer may give a port again as soon as it is let go: here it always does.
    const ports = letGo(() => false);
    mock.method(
      Server.prototype,
      "listen",
      function (this: Server, ...args: unknown[]) {
        const [port, ...rest] = args;
        return listen.call(
          this,
          port === 0 ? (ports.at(-1) ?? 0) : port,
          ...rest
        );
      }
    );
    const server = await startLocal({ minutes: 2 });
    try {
      assert.equal(ports.length, 2);
      await answers(server);
    } finally {
      await server.stop();
    }
  });
});
