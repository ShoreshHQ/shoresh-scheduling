/**
 * The doorway when the core breaks (core/README.md: after a trap, or no room, start a fresh one
 * and ask once more). The real .wasm can't be made to break, so stand-ins do; and the Worker's
 * own answer to a failure it can't explain.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Core, startEngine, type Engine } from "../src/core.ts";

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
