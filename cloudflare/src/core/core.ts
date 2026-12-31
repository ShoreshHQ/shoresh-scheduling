/**
 * The one doorway to the Rust core: the Worker and the browser's background worker
 * (page/live-core.ts) both ask it through here.
 *
 * The core is a bare .wasm that imports nothing; text crosses as UTF-8 in its own memory
 * (core/README.md, "WebAssembly"): `input(len)` gives where to write a request, `answer(len)`
 * answers it and gives the answer's length, `output()` gives where the answer is.
 */

/** What the .wasm exports. */
export interface Engine {
  readonly memory: WebAssembly.Memory;
  readonly input: (length: number) => number;
  readonly answer: (length: number) => number;
  readonly output: () => number;
}

/** The core's reply: its answer, or which kind of no (core-shape.md, section 2), as it wrote it. */
export interface Reply {
  readonly kind: "answer" | "refused" | "changedSince";
  readonly json: Uint8Array;
}

/** The core writes its keys in order, so how a reply opens says which kind it is. */
const OPENINGS: readonly (readonly [string, Reply["kind"]])[] = [
  ['{"answer":', "answer"],
  ['{"failure":{"kind":"refused"', "refused"],
  ['{"failure":{"kind":"changedSince"', "changedSince"]
];
const LONGEST_OPENING = Math.max(...OPENINGS.map(([text]) => text.length));

function isEngine(
  exports: WebAssembly.Exports
): exports is WebAssembly.Exports & Engine {
  return (
    exports["memory"] instanceof WebAssembly.Memory &&
    typeof exports["input"] === "function" &&
    typeof exports["answer"] === "function" &&
    typeof exports["output"] === "function"
  );
}

/** Starts the core from its compiled module; `imports`, only for the copy that says how it goes. */
export function startEngine(
  module: WebAssembly.Module,
  imports: WebAssembly.Imports = {}
): Engine {
  const { exports } = new WebAssembly.Instance(module, imports);
  if (!isEngine(exports)) {
    throw new Error("the .wasm does not have the core's exports");
  }
  return exports;
}

function askOnce(engine: Engine, request: Uint8Array): Reply {
  const at = engine.input(request.length);
  if (at === 0) {
    throw new Error("the core had no room for the request");
  }
  new Uint8Array(engine.memory.buffer, at, request.length).set(request);
  const length = engine.answer(request.length);
  // Copied out: the next request writes over it.
  const json = new Uint8Array(
    engine.memory.buffer,
    engine.output(),
    length
  ).slice();
  const opening = new TextDecoder().decode(json.subarray(0, LONGEST_OPENING));
  const known = OPENINGS.find(([text]) => opening.startsWith(text));
  if (known === undefined) {
    throw new Error("the core's reply is neither an answer nor a failure");
  }
  return { kind: known[1], json };
}

/** The core, started at the first request and kept for the next. */
export class Core {
  readonly #start: () => Engine;
  #engine: Engine | undefined;

  constructor(start: () => Engine) {
    this.#start = start;
  }

  /**
   * Asks the core. An engine that stopped part way is broken for good (core/README.md), so it is
   * dropped and a fresh one asked once more; when that fails too, this throws. The first failure
   * is logged, so a core that keeps breaking is seen though every answer comes out right.
   */
  ask(request: Uint8Array): Reply {
    try {
      return this.#ask(request);
    } catch (error) {
      // Only what kind of failure: never the request, nor anything made from it.
      const kind = error instanceof Error ? error.name : "unknown";
      console.error(`The core failed (${kind}); asking a fresh one.`);
      return this.#ask(request);
    }
  }

  #ask(request: Uint8Array): Reply {
    const engine = this.#engine ?? this.#start();
    // Kept again only once it has answered.
    this.#engine = undefined;
    const reply = askOnce(engine, request);
    this.#engine = engine;
    return reply;
  }
}
