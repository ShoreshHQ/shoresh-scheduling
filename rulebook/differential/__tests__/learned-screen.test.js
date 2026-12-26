/**
 * "What Shoresh has learned": today's c/learned and the Rust core's typed learned screen
 * (core/engine/src/learned_screen/) on the same requests, byte for byte: every recorded
 * learnedScreen case, then seeded random requests of every call (learnedRequests.js), then the
 * requests the random ones reach too rarely. The random requests must reach every family, every
 * kind of history line and every pattern band, or the run fails. The core's own invariants, on the
 * same kinds of request, are in learned_screen/requests.rs.
 *
 * How many seeds: DIFF_LEARNED_SEEDS (default 5000); DIFF_LEARNED_FROM moves the first. Each seed
 * makes one request of every call.
 */
import { canonical } from "../../js/canonical";
import { answerOf } from "../../js/learnedScreenCalls";
import { firstDifference } from "../compare";
import {
  MUST_REACH,
  PINNED,
  poolsOf,
  reached,
  requestsOf
} from "../learnedRequests";
import { instance, loadModule } from "../wasmEngine";

const fs = require("fs");
const path = require("path");

const SEEDS = Number(process.env.DIFF_LEARNED_SEEDS || 5000);
const FROM = Number(process.env.DIFF_LEARNED_FROM || 1);

const { cases } = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "../../cases/learnedScreen/cases.json"),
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

it("answers every recorded learned screen case the same", () => {
  const differ = [];
  for (const c of cases) {
    const { js, rust } = both(c.ask);
    if (js !== rust) {
      differ.push(`${c.id} ${firstDifference(js, rust)}`);
    }
  }
  expect(few(differ)).toEqual([]);
});

it("answers the requests the random ones reach too rarely the same", () => {
  for (const request of PINNED) {
    const { js, rust } = both(request);
    expect(rust).toBe(js);
    expect(rust).not.toContain("demoted");
  }
});

it(`answers seeded random requests the same, and reaches every rule (${SEEDS} seeds of ${FROM} to ${FROM + SEEDS - 1})`, () => {
  const pools = poolsOf(cases);
  const differ = [];
  const got = new Set();
  // Where today's JavaScript stops with an error on a key it can't read ("change|runsIn" with no
  // item or weeks, "program" with no list of programs: register 130), the core names it by its parts
  // or as none. Nothing to compare there, so the core's own tests hold those (requests.rs).
  let stopped = 0;
  let asked = 0;
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    for (const request of requestsOf(seed, pools)) {
      const { js, rust } = both(request);
      asked++;
      if (
        /^threw: Cannot read properties of undefined \(reading '(split|map|includes)'\)$/.test(
          js
        )
      ) {
        stopped++;
        continue;
      }
      if (js !== rust) {
        differ.push(
          `seed ${seed}, ${request.call} ${firstDifference(js, rust)}\nrequest ${JSON.stringify(request)}`
        );
        continue;
      }
      reached(request, JSON.parse(rust).answer, got);
    }
  }
  console.log(
    `learned screen differential: ${SEEDS} seeds, ${got.size} things reached, ${differ.length} differ, ${stopped} of ${asked} requests stopped JavaScript`
  );
  expect(few(differ)).toEqual([]);
  expect(stopped).toBeLessThan(asked / 50);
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
