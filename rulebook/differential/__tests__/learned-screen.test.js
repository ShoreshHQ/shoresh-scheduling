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

/** Every stored question a request holds: the one asked, a row's, and those of its lists. */
function questionsOf(request) {
  const out = [request.question, request.row && request.row.question];
  for (const list of [request.rows, request.events, request.answers]) {
    for (const item of Array.isArray(list) ? list : []) {
      out.push(item && item.question);
    }
  }
  return out.filter((q) => typeof q === "string");
}

/**
 * Whether JavaScript stopping on this request is expected: one of its questions is a "program" key
 * (no list of programs) or a "change|runsIn" key (no item or weeks), and the error is JavaScript
 * reading a missing part (register 130). Nothing else is excused.
 */
export function stopsJavaScript(request, js) {
  return (
    /^threw: Cannot read properties of undefined \(reading '(split|includes)'\)$/.test(
      js
    ) &&
    questionsOf(request).some((q) => /^(program|change\|runsIn)(\||$)/.test(q))
  );
}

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
  // Where today's JavaScript stops reading a "program" or "change|runsIn" question (stopsJavaScript,
  // register 130), the core names it by its parts or as none. Nothing to compare there: the core's
  // own exact-answer tests hold those (requests.rs). Any other error in JavaScript, and any trap in
  // the WebAssembly, is a failure (it differs from the core's answer).
  let stopped = 0;
  let asked = 0;
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    for (const request of requestsOf(seed, pools)) {
      const { js, rust } = both(request);
      asked++;
      if (!rust.startsWith("trapped: ") && stopsJavaScript(request, js)) {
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
  // A smaller run can't be asked to reach everything.
  if (SEEDS >= 1000) {
    // About 0.2% in practice: a rise is a generator or a core that has changed.
    expect(stopped).toBeLessThan(asked * 0.003);
    expect(MUST_REACH.filter((m) => !got.has(m))).toEqual([]);
  }
});

it("compares answers byte for byte: one changed character is a difference", () => {
  const { js, rust } = both(cases[0].ask);
  expect(js).toBe(rust);
  expect(canonical({ answer: JSON.parse(rust).answer, x: 1 })).not.toBe(rust);
});

it("excuses only a stop on a program or change|runsIn question", () => {
  const stop = "threw: Cannot read properties of undefined (reading 'split')";
  const withQuestion = (question) => ({ call: "learnedDescribe", question });
  expect(stopsJavaScript(withQuestion("program|x"), stop)).toBe(true);
  expect(stopsJavaScript(withQuestion("change|runsIn|a"), stop)).toBe(true);
  expect(
    stopsJavaScript(
      { call: "learnedHistory", events: [{ question: "program" }] },
      stop
    )
  ).toBe(true);
  // A "program" field in the setup is no program question.
  expect(
    stopsJavaScript(
      { call: "learnedDescribe", question: "kind|x", setup: { programs: [] } },
      stop
    )
  ).toBe(false);
  expect(stopsJavaScript(withQuestion("kind|Swim"), stop)).toBe(false);
  expect(stopsJavaScript(withQuestion("program|x"), "threw: boom")).toBe(false);
  expect(
    stopsJavaScript(
      withQuestion("program|x"),
      "threw: Cannot read properties of undefined (reading 'map')"
    )
  ).toBe(false);
});
