/** What the Worker does with requests it can't or won't answer, in workerd. */
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { after, before, describe, it } from "node:test";
import { startLocal, type LocalServer } from "../local/server.ts";
import { MOST_SAVE_BYTES } from "../../screens/records/kept-camp.ts";
import { MOST_BYTES } from "../src/requests/records-door.ts";

function refused(says: string, field?: string): string {
  const problem = field === undefined ? { says } : { field, says };
  return JSON.stringify({ failure: { kind: "refused", problem } });
}

const READ = '{"what":"camp"}';

describe("requests the Worker refuses", () => {
  let server: LocalServer;
  before(async () => {
    server = await startLocal({ minutes: 5 });
  });
  after(() => server.stop());

  const send = async (
    body: string | Uint8Array<ArrayBuffer>,
    address = "/camp/read"
  ): Promise<{ status: number; text: string; headers: Headers }> => {
    const response = await fetch(`${server.url}${address}`, {
      method: "POST",
      headers: server.headers,
      body
    });
    return {
      status: response.status,
      text: await response.text(),
      headers: response.headers
    };
  };

  it("a request at the limit is read; one byte more is not", async () => {
    const at = await send(READ.padEnd(MOST_BYTES, " "));
    assert.match(at.text, /^\{"answer":\{"revision":0,/);
    const over = await send(READ.padEnd(MOST_BYTES + 1, " "));
    assert.equal(over.text, refused("requestTooBig"));
    assert.equal(over.status, 413);
  });

  it("a request too big that never says its size is stopped too", async () => {
    const status = await new Promise<number | undefined>((resolve, reject) => {
      // No content-length: Node sends it in pieces ("chunked").
      const request = httpRequest(
        `${server.url}/camp/save`,
        { method: "POST", headers: server.headers },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        }
      );
      request.on("error", reject);
      request.write(" ".repeat(MOST_SAVE_BYTES));
      request.end(" ");
    });
    assert.equal(status, 413);
  });

  it("any other address or method: refused", async () => {
    const address = await send("{}", "/nowhere");
    assert.equal(address.text, refused("noSuchAddress"));
    assert.equal(address.status, 404);
    const response = await fetch(`${server.url}/camp/read`, {
      headers: server.headers
    });
    assert.equal(await response.text(), refused("wrongMethod"));
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), "POST");
  });

  it("still reads the camp after all of these", async () => {
    const got = await send(READ);
    assert.match(got.text, /^\{"answer":\{"revision":0,/);
    assert.equal(got.headers.get("content-type"), "application/json");
    assert.equal(got.headers.get("cache-control"), "no-store");
  });
});
