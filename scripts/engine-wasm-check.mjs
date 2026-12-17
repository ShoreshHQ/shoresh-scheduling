#!/usr/bin/env node
/**
 * Loads the Rust engine's WebAssembly the way a Salesforce screen and a Cloudflare Worker will:
 * the bare .wasm file, WebAssembly.instantiate with no imports, no generated JavaScript
 * (core/README.md, "WebAssembly"). Then sends the rulebook's cell and at-camp cases through its
 * door and compares each answer, byte for byte, with what `cargo run --bin rulebook` checks.
 *
 * Usage: node scripts/engine-wasm-check.mjs <engine.wasm>   (exit 1 on any difference)
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bytes = readFileSync(process.argv[2]);
const module = await WebAssembly.compile(bytes);
const imports = WebAssembly.Module.imports(module);
if (imports.length > 0) {
  console.error(
    `The engine needs imports, so a bare load fails: ${JSON.stringify(imports)}`
  );
  process.exit(1);
}
const { exports } = await WebAssembly.instantiate(module, {});

/** Sends one request's text through the door; gives the answer's text. */
function ask(raw) {
  const text = new TextEncoder().encode(raw);
  const at = exports.input(text.length);
  new Uint8Array(exports.memory.buffer, at, text.length).set(text);
  const n = exports.answer(text.length);
  const out = new Uint8Array(exports.memory.buffer, exports.output(), n);
  return new TextDecoder().decode(out);
}

const read = (name) =>
  JSON.parse(readFileSync(path.join(root, "rulebook/cases", name), "utf8"));
const checks = [
  ...read("cells.json").cells.map((c) => [
    { call: "cell", slot: c.slot },
    {
      answer: {
        carriesOn: c.carriesOn,
        owner: c.owner,
        setTime: c.setTime,
        startsActivity: c.startsActivity
      }
    }
  ]),
  ...read("atCamp.json").atCamp.map((c) => [
    { call: "atCamp", availability: c.availability, partOfDay: c.partOfDay },
    { answer: c.atCamp }
  ]),
  // A request it can't read comes back as a failure, not a trap.
  [
    "not json",
    { failure: { kind: "refused", problem: { says: "requestNotJson" } } }
  ]
];

let failed = 0;
for (const [request, want] of checks) {
  const got = ask(
    typeof request === "string" ? request : JSON.stringify(request)
  );
  // The keys of each expected answer are written in sorted order above, as the door writes them.
  if (got !== JSON.stringify(want)) {
    failed++;
    console.error(
      `FAIL ${JSON.stringify(request)}\n  want ${JSON.stringify(want)}\n  got  ${got}`
    );
  }
}

console.log(
  `WebAssembly (${bytes.length} bytes, no imports): ${checks.length - failed} of ${checks.length} answers match`
);
process.exit(failed ? 1 : 0);
