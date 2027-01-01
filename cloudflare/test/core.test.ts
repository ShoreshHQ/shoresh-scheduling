/**
 * The doorway when the core breaks (core/README.md: after a trap, or no room, start a fresh one
 * and ask once more). The real .wasm can't be made to break, so stand-ins do; and the Worker's
 * own answer to a failure it can't explain.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Core, startEngine, type Engine } from "../src/core/core.ts";
import { statusOf } from "../src/requests/status.ts";
import { wasm } from "./engine.ts";

const REQUEST = new TextEncoder().encode("{}");

/** A stand-in engine that always replies `text`, unless `broken` says how it fails. */
function standIn(text: string, broken?: "trap" | "no room"): Engine {
  const memory = new WebAssembly.Memory({ initial: 1 });
  const reply = new TextEncoder().encode(text);
  return {
    memory,
    input: () => (broken === "no room" ? 0 : 1024),
    answer: () => {
      if (broken === "trap") {
        throw new WebAssembly.RuntimeError("unreachable");
      }
      new Uint8Array(memory.buffer).set(reply, 4096);
      return reply.length;
    },
    output: () => 4096
  };
}

/** A core whose engines are these, in turn, and how many it has started. */
function coreOf(...engines: Engine[]): { core: Core; started: () => number } {
  let started = 0;
  const core = new Core(() => {
    const engine = engines[started];
    started++;
    assert.ok(engine, "started more engines than the test has");
    return engine;
  });
  return { core, started: () => started };
}

const GOOD = '{"answer":true}';

describe("the doorway to the core", () => {
  it("keeps one engine for every request", () => {
    const { core, started } = coreOf(standIn(GOOD));
    core.ask(REQUEST);
    core.ask(REQUEST);
    assert.equal(started(), 1);
  });

  for (const broken of ["trap", "no room"] as const) {
    it(`after a ${broken}, asks a fresh engine once more and keeps it`, () => {
      const { core, started } = coreOf(standIn(GOOD, broken), standIn(GOOD));
      const reply = core.ask(REQUEST);
      assert.equal(new TextDecoder().decode(reply.json), GOOD);
      core.ask(REQUEST);
      assert.equal(started(), 2);
    });
  }

  it("logs the first failure, with nothing of the request in it", (t) => {
    const log = t.mock.method(console, "error", () => undefined);
    const { core } = coreOf(standIn(GOOD, "trap"), standIn(GOOD));
    core.ask(new TextEncoder().encode("a camper's name"));
    assert.deepEqual(
      log.mock.calls.map((call) => call.arguments),
      [["The core failed (RuntimeError); asking a fresh one."]]
    );
  });

  it("reads the reply where the core's memory is after it grew", () => {
    const engine = standIn(GOOD);
    const { core, started } = coreOf({
      ...engine,
      answer: (length) => {
        // Growing moves the memory: a view taken before this is empty after it.
        engine.memory.grow(1);
        return engine.answer(length);
      }
    });
    assert.equal(new TextDecoder().decode(core.ask(REQUEST).json), GOOD);
    assert.equal(started(), 1);
  });

  it("a reply stays as it was while another request is answered", () => {
    const engine = standIn(GOOD);
    let text = '{"answer":"first"}';
    const { core } = coreOf({
      ...engine,
      answer: () => {
        const reply = new TextEncoder().encode(text);
        new Uint8Array(engine.memory.buffer).set(reply, engine.output());
        return reply.length;
      }
    });
    const first = core.ask(REQUEST);
    text = '{"answer":"other"}';
    core.ask(REQUEST);
    assert.equal(new TextDecoder().decode(first.json), '{"answer":"first"}');
  });

  it("gives each kind of reply its status", () => {
    // The week call never answers "changed since", so the Worker's own tests can't meet it.
    assert.equal(statusOf("answer"), 200);
    assert.equal(statusOf("refused"), 400);
    assert.equal(statusOf("changedSince"), 409);
  });

  it("throws when the fresh engine breaks too, and starts anew next time", () => {
    const { core, started } = coreOf(
      standIn(GOOD, "trap"),
      standIn(GOOD, "trap"),
      standIn(GOOD)
    );
    assert.throws(() => core.ask(REQUEST), WebAssembly.RuntimeError);
    assert.equal(core.ask(REQUEST).kind, "answer");
    assert.equal(started(), 3);
  });

  it("tells an answer from each kind of failure", () => {
    const kindOf = (text: string): string =>
      coreOf(standIn(text), standIn(text)).core.ask(REQUEST).kind;
    assert.equal(kindOf(GOOD), "answer");
    assert.equal(
      kindOf('{"failure":{"kind":"refused","problem":{"says":"x"}}}'),
      "refused"
    );
    assert.equal(
      kindOf('{"failure":{"kind":"changedSince","problem":{"says":"x"}}}'),
      "changedSince"
    );
    assert.throws(() => kindOf(""), /neither an answer nor a failure/);
    assert.throws(() => kindOf('{"failure":{"kind":"new"}}'));
  });

  it("refuses a .wasm without the core's exports", () => {
    // The smallest .wasm there is: nothing in it.
    const empty = new WebAssembly.Module(
      new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0])
    );
    assert.throws(() => startEngine(empty), /does not have the core's exports/);
  });
});

function refused(says: string, field?: string): string {
  const problem = field === undefined ? { says } : { field, says };
  return JSON.stringify({ failure: { kind: "refused", problem } });
}

describe("what the core itself refuses", () => {
  const core = new Core(() => startEngine(wasm()));
  const send = (body: string | Uint8Array): string =>
    new TextDecoder().decode(
      core.ask(typeof body === "string" ? new TextEncoder().encode(body) : body)
        .json
    );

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
    it(name, () => {
      assert.equal(send(body), want);
    });
  }

  it("the calls it doesn't know", () => {
    for (const call of ["nonsense", ""]) {
      assert.equal(
        send(JSON.stringify({ call, camp: {} })),
        refused("unknownCall", "call")
      );
    }
  });

  it("a call named twice is judged by the last one it reads", () => {
    const last = send('{"call":"cell","slot":"","call":"generate"}');
    assert.equal(last, refused("requestMissing", "camp"));
  });

  it("a camp with nothing in it is answered", () => {
    assert.match(
      send('{"call":"generate","camp":{}}'),
      /^\{"answer":\{.*"ok":false/
    );
  });
});
