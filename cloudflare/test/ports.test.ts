/**
 * The local Worker starts even when another program takes one of its ports first. Wrangler picks up
 * a port only after this program has let it go, so in between anything on the computer may take it.
 */
import assert from "node:assert/strict";
import { Server as WebServer } from "node:http";
import { createServer, Server, type AddressInfo } from "node:net";
import path from "node:path";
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
