/**
 * The open trial's local server starts even when another program takes one of its ports first, as
 * the Worker's does (ports.test.ts): wrangler picks a port up only after it has been let go.
 */
import assert from "node:assert/strict";
import { Server as WebServer } from "node:http";
import { createServer, Server, type AddressInfo } from "node:net";
import { afterEach, describe, it, mock } from "node:test";
import { startTrial, TRIES } from "../local/server.ts";

const close: Server["close"] = Reflect.get(Server.prototype, "close");

let others: Server[] = [];

/** Every port picked and let go from now on; each that `takes` says is taken at once. */
function letGo(takes: (nth: number) => boolean): number[] {
  const ports: number[] = [];
  mock.method(
    Server.prototype,
    "close",
    function (this: Server, done?: () => void) {
      if (this instanceof WebServer || others.includes(this)) {
        return close.call(this, done);
      }
      const port = (this.address() as AddressInfo).port;
      const nth = ports.push(port) - 1;
      return close.call(this, () => {
        if (!takes(nth)) {
          done?.();
          return;
        }
        const other = createServer();
        others.push(other);
        other.once("listening", () => done?.());
        other.listen(port, "127.0.0.1");
      });
    }
  );
  return ports;
}

describe("the open trial's ports", () => {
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
      const server = await startTrial({ minutes: 2 });
      try {
        assert.equal(others.length, 1);
        assert.equal(ports.length, 4);
        assert.deepEqual(
          [Number(new URL(server.url).port), server.inspectorPort],
          ports.slice(2)
        );
        const response = await fetch(`${server.url}/try/`);
        await response.arrayBuffer();
        assert.equal(response.status, 200);
      } finally {
        await server.stop();
      }
    });
  }

  it("gives up after a few tries, with what wrangler said", async () => {
    const ports = letGo(() => true);
    await assert.rejects(startTrial({ minutes: 2 }), /Address already in use/);
    assert.equal(ports.length, TRIES * 2);
  });

  it("fails at once when the port asked for is taken", async () => {
    const ports = letGo(() => true);
    await assert.rejects(
      startTrial({ minutes: 2, port: 1 }),
      /Address already in use|did not start/
    );
    assert.equal(ports.length, 2);
  });
});
