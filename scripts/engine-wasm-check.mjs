#!/usr/bin/env node
/**
 * Loads the Rust engine's WebAssembly the way a Salesforce screen and a Cloudflare Worker will:
 * the bare .wasm file, WebAssembly.instantiate with no imports, no generated JavaScript
 * (core/README.md, "WebAssembly"). Then sends the rulebook's cell and at-camp cases, every rules
 * area's case (camp words, locks, learned answers, seat rules, patterns, set times: each reply, answer or
 * failure, as it is),
 * every seat case (the elective seat solver) and one whole week case (a Generate from an
 * imported week, every protocol step) through its door and compares
 * each answer, byte for byte, with what `cargo run --bin rulebook` checks.
 *
 * Usage: node scripts/engine-wasm-check.mjs <engine.wasm>   (exit 1 on any difference)
 */
import { readdirSync, readFileSync } from "node:fs";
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
// A trap (the build aborts on a panic) leaves an instance broken, and input() gives 0 when it
// can't make room: either way the doorway starts a fresh instance and asks once more
// (core/README.md, "WebAssembly").
let exports = (await WebAssembly.instantiate(module, {})).exports;
let fresh = 0;

/** Sends one request's text through the door; gives the answer's text. */
function askOnce(raw) {
  const text = new TextEncoder().encode(raw);
  const at = exports.input(text.length);
  if (at === 0) {
    throw new Error("the engine had no room for the request");
  }
  new Uint8Array(exports.memory.buffer, at, text.length).set(text);
  const n = exports.answer(text.length);
  const out = new Uint8Array(exports.memory.buffer, exports.output(), n);
  return new TextDecoder().decode(out);
}

async function ask(raw) {
  try {
    return askOnce(raw);
  } catch {
    exports = (await WebAssembly.instantiate(module, {})).exports;
    fresh++;
    return askOnce(raw);
  }
}

const read = (name) =>
  JSON.parse(readFileSync(path.join(root, "rulebook/cases", name), "utf8"));
const seatFiles = readdirSync(path.join(root, "rulebook/cases/seats"))
  .filter((f) => f.endsWith(".json"))
  .sort();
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
  // Every rules area's case, its whole reply (rulebook/README.md, "A rules case").
  ...[
    "campWords",
    "locks",
    "learned",
    "seatRules",
    "patterns",
    "learnedScreen",
    "setTimes",
    "seatChoices"
  ].flatMap((area) =>
    read(`${area}/cases.json`).cases.map((c) => [c.ask, c.reply])
  ),
  // Every seat case: the elective seat solver (rulebook/README.md, "A seat case").
  ...seatFiles.flatMap((f) =>
    read(`seats/${f}`).cases.flatMap((c) => [
      [{ call: "assignSeats", input: c.input }, { answer: c.seats }],
      ...(c.linkedGiven
        ? [[{ call: "linkedGiven", input: c.input }, { answer: c.linkedGiven }]]
        : [])
    ])
  ),
  // A request it can't read comes back as a failure, not a trap.
  [
    "not json",
    { failure: { kind: "refused", problem: { says: "requestNotJson" } } }
  ]
];

/** JSON with every object's keys sorted and no spaces, as the door writes it. */
function canonical(value) {
  const sorted = (v) =>
    Array.isArray(v)
      ? v.map(sorted)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, sorted(v[k])])
          )
        : v;
  return JSON.stringify(sorted(value));
}

// One whole week case: a Generate that builds again from the imported week (GEN-8.21), so every
// step and both builds run in the WebAssembly. Its run work is compared too (cases/work.json).
const WEEK_CASE = "floor-009";
const weekCase = read("week/floor.json").cases.find((c) => c.id === WEEK_CASE);
const work = new Map(read("work.json").work);
checks.push([
  { call: "generate", camp: weekCase.camp },
  {
    answer: JSON.parse(
      canonical({ ...weekCase.week, ruleChecks: work.get(WEEK_CASE) })
    )
  }
]);

let failed = 0;
for (const [request, want] of checks) {
  const got = await ask(
    typeof request === "string" ? request : JSON.stringify(request)
  );
  if (got !== canonical(want)) {
    failed++;
    console.error(
      `FAIL ${JSON.stringify(request)}\n  want ${JSON.stringify(want)}\n  got  ${got}`
    );
  }
}

// The fresh-instance path: an instance that gives no room stands in for a broken one. Said on
// its own line, so the answers' count above counts only answers.
exports = { ...exports, input: () => 0 };
const again = await ask(
  JSON.stringify({ call: "atCamp", availability: "AllDay" })
);
const freshWorks = again === '{"answer":true}' && fresh === 1;
if (!freshWorks) {
  console.error(
    `FAIL a fresh instance after a broken one: got ${again}, ${fresh} fresh`
  );
}

console.log(
  `WebAssembly (${bytes.length} bytes, no imports): ${checks.length - failed} of ${checks.length} answers match`
);
console.log(
  `A fresh instance after a broken one: ${freshWorks ? "answers" : "FAILED"}`
);
process.exit(failed || !freshWorks ? 1 : 0);
