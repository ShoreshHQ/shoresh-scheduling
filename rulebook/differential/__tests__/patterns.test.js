/**
 * Patterns and suggestions: today's c/patterns and the Rust core's typed patterns
 * (core/engine/src/patterns/) on the same requests, byte for byte: every recorded patterns case,
 * then seeded random requests of every call (patternRequests.js). The random requests must reach
 * every rule listed in MUST_REACH, or the run fails. Today's JavaScript is the reference, known
 * quirks included. The core's own checks, on the same kinds of request, are in patterns/random.rs.
 *
 * How many seeds: DIFF_PATTERNS_SEEDS (default 3000); DIFF_PATTERNS_FROM moves the first. Each
 * seed makes one request of each of the ten calls.
 */
import { canonical } from "../../js/canonical";
import { answerOf } from "../../js/patternCalls";
import { firstDifference } from "../compare";
import { MUST_REACH, reached, requestsOf } from "../patternRequests";
import { instance, loadModule } from "../wasmEngine";

const fs = require("fs");
const path = require("path");

const SEEDS = Number(process.env.DIFF_PATTERNS_SEEDS || 3000);
const FROM = Number(process.env.DIFF_PATTERNS_FROM || 1);

const { cases } = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "../../cases/patterns/cases.json"),
    "utf8"
  )
);

const { module } = loadModule();
let engine = instance(module);

/** Both answers to one request, written as the door writes its own. */
function both(request) {
  let js;
  try {
    const answer = answerOf(JSON.parse(JSON.stringify(request)));
    js = canonical({ answer: answer === undefined ? null : answer });
  } catch (e) {
    js = `threw: ${e && e.message}`;
  }
  let rust;
  try {
    rust = engine.ask(request);
  } catch (e) {
    // A trap leaves an instance broken: the next request gets a fresh one.
    engine = instance(module);
    rust = `trapped: ${e && e.message}`;
  }
  return { js, rust };
}

const few = (list) => list.slice(0, 5);

it("answers every recorded patterns case the same", () => {
  const differ = [];
  for (const c of cases) {
    const { js, rust } = both(c.ask);
    if (js !== rust) {
      differ.push(`${c.id} ${firstDifference(js, rust)}`);
    }
  }
  expect(few(differ)).toEqual([]);
});

it(`answers seeded random requests the same, and reaches every rule (${SEEDS} seeds of ${FROM} to ${FROM + SEEDS - 1})`, () => {
  const differ = [];
  const got = new Set();
  let asked = 0;
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    for (const request of requestsOf(seed)) {
      const { js, rust } = both(request);
      asked++;
      if (js !== rust) {
        differ.push(
          `seed ${seed}, ${request.call} ${firstDifference(js, rust)}\nrequest ${JSON.stringify(request)}`
        );
        continue;
      }
      const answer = JSON.parse(rust).answer;
      reached(request, answer, got);
    }
  }
  console.log(
    `patterns differential: ${SEEDS} seeds, ${asked} requests, ${got.size} things reached, ${differ.length} differ`
  );
  expect(few(differ)).toEqual([]);
  // A smaller run can't be asked to reach everything.
  if (SEEDS >= 1000) {
    expect(MUST_REACH.filter((m) => !got.has(m))).toEqual([]);
  }
});

it("compares answers byte for byte: one changed character is a difference", () => {
  const { js, rust } = both(cases[0].ask);
  expect(js).toBe(rust);
  expect(canonical({ answer: JSON.parse(rust).answer, x: 1 })).not.toBe(rust);
});
