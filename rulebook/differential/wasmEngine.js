/**
 * The Rust engine's WebAssembly, loaded bare (no imports, no generated JavaScript), as a screen
 * loads it (core/README.md, "WebAssembly"); synchronous so a Jest test can ask it in a loop.
 * Where the file is: the ENGINE_WASM setting, else the release build in core/target.
 */
const fs = require("fs");
const path = require("path");
const engineHere = require("../../skills/helper-brief/engine-here");
// jsdom (the LWC preset's test page) has no TextEncoder of its own.
const { TextDecoder, TextEncoder } = require("util");

export const DEFAULT_WASM = path.join(
  __dirname,
  "..",
  "..",
  "core/target/wasm32-unknown-unknown/release/engine.wasm"
);

export function wasmFile() {
  return process.env.ENGINE_WASM || DEFAULT_WASM;
}

/** A compiled module and a way to start instances of it. */
export function loadModule(file = wasmFile()) {
  engineHere(file);
  if (!fs.existsSync(file)) {
    throw new Error(
      `No engine WebAssembly at ${file}: build it first (rulebook/differential/README.md).`
    );
  }
  const bytes = fs.readFileSync(file);
  return { bytes, module: new WebAssembly.Module(bytes) };
}

/** One instance: ask(request object) gives the door's answer as text. */
export function instance(module) {
  const ex = new WebAssembly.Instance(module, {}).exports;
  return {
    ask(request) {
      const text = new TextEncoder().encode(JSON.stringify(request));
      const at = ex.input(text.length);
      if (at === 0) {
        throw new Error("the engine had no room for the request");
      }
      new Uint8Array(ex.memory.buffer, at, text.length).set(text);
      const n = ex.answer(text.length);
      return new TextDecoder().decode(
        new Uint8Array(ex.memory.buffer, ex.output(), n)
      );
    }
  };
}
