/** What the Worker does with requests it can't or won't answer, in workerd. */
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { after, before, describe, it } from "node:test";
import { startLocal, type LocalServer } from "../local/server.ts";
import { weekCases, workCounts } from "./rulebook.ts";

const MOST_BYTES = 1024 * 1024;

function refused(says: string, field?: string): string {
  const problem = field === undefined ? { says } : { field, says };
  return JSON.stringify({ failure: { kind: "refused", problem } });
}

describe("requests the Worker refuses", () => {
  let server: LocalServer;
  before(async () => {
    server = await startLocal({ minutes: 5 });
  });
  after(() => server.stop());

  const send = async (
    body: string | Uint8Array<ArrayBuffer>,
    init: RequestInit = {},
    address = "/week"
  ): Promise<{ status: number; text: string; headers: Headers }> => {
    const response = await fetch(`${server.url}${address}`, {
      method: "POST",
      headers: server.headers,
      body,
      ...init
    });
    return {
      status: response.status,
      text: await response.text(),
      headers: response.headers
    };
  };

  // Each of these is the core's own refusal, passed on.
  const ofTheCore: [string, string | Uint8Array<ArrayBuffer>, string][] = [
    ["nothing", "", refused("requestNotJson")],
    ["text that is not JSON", "not json", refused("requestNotJson")],
    ["JSON cut short", '{"call":"generate"', refused("requestNotJson")],
    [
      "bytes that are not text",
      new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]),
      refused("requestNotJson")
    ],
    [
      "JSON nested very deep",
      `{"call":"generate","camp":${"[".repeat(100_000)}${"]".repeat(100_000)}}`,
      refused("requestNotJson")
    ],
    ["a list", "[]", refused("requestHasNoCall", "call")],
    ["null", "null", refused("requestHasNoCall", "call")],
    ["no call", '{"camp":{}}', refused("requestHasNoCall", "call")],
    [
      "a call that is a number",
      '{"call":1}',
      refused("requestHasNoCall", "call")
    ],
    ["no camp", '{"call":"generate"}', refused("requestMissing", "camp")],
    [
      "a camp that is a list",
      '{"call":"generate","camp":[]}',
      refused("requestMissing", "camp")
    ],
    [
      "an id that is a number",
      '{"call":"generate","camp":{"groups":[{"id":1}]}}',
      refused("idNotText", "id")
    ],
    [
      "two groups with one id",
      '{"call":"generate","camp":{"groups":[{"id":"g1"},{"id":"g1"}]}}',
      refused("idTwice", "groups")
    ]
  ];
  for (const [name, body, want] of ofTheCore) {
    it(`${name}: the core's own refusal`, async () => {
      const got = await send(body);
      assert.equal(got.text, want);
      assert.equal(got.status, 400);
    });
  }

  it("the core's other calls, and calls it doesn't know: refused", async () => {
    for (const call of ["steps", "cell", "assignSeats", "nonsense", ""]) {
      const got = await send(
        JSON.stringify({ call, camp: {}, slot: "A:swim" })
      );
      assert.equal(got.text, refused("unknownCall", "call"));
      assert.equal(got.status, 400);
    }
  });

  it("a call named twice is judged by the one the core reads", async () => {
    const hidden = await send('{"call":"generate","call":"cell","slot":""}');
    assert.equal(hidden.text, refused("unknownCall", "call"));
    const last = await send('{"call":"cell","slot":"","call":"generate"}');
    assert.equal(last.text, refused("requestMissing", "camp"));
  });

  it("a camp with nothing in it is answered, as the core answers it", async () => {
    const got = await send('{"call":"generate","camp":{}}');
    assert.equal(got.status, 200);
    assert.match(got.text, /^\{"answer":\{.*"ok":false/);
  });

  it("a request at the limit is read; one byte more is not", async () => {
    const request = '{"call":"generate"}';
    const at = await send(request.padEnd(MOST_BYTES, " "));
    assert.equal(at.text, refused("requestMissing", "camp"));
    const over = await send(request.padEnd(MOST_BYTES + 1, " "));
    assert.equal(over.text, refused("requestTooBig"));
    assert.equal(over.status, 413);
  });

  it("a request too big that never says its size is stopped too", async () => {
    const status = await new Promise<number | undefined>((resolve, reject) => {
      // No content-length: Node sends it in pieces ("chunked").
      const request = httpRequest(
        `${server.url}/week`,
        { method: "POST", headers: server.headers },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        }
      );
      request.on("error", reject);
      request.write(" ".repeat(MOST_BYTES));
      request.end(" ");
    });
    assert.equal(status, 413);
  });

  it("any other address or method: refused", async () => {
    const address = await send("{}", {}, "/nowhere");
    assert.equal(address.text, refused("noSuchAddress"));
    assert.equal(address.status, 404);
    const response = await fetch(`${server.url}/week`, {
      headers: server.headers
    });
    assert.equal(await response.text(), refused("wrongMethod"));
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), "POST");
  });

  it("still builds the right week after all of these", async () => {
    const [first] = weekCases("rules.json", workCounts());
    assert.ok(first);
    const got = await send(first.ask);
    assert.equal(got.text, first.reply);
    assert.equal(got.headers.get("content-type"), "application/json");
    assert.equal(got.headers.get("cache-control"), "no-store");
  });
});
