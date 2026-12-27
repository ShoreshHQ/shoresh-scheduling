/**
 * Elective seats: today's `c/electiveEngine` assignSeats and the Rust core's door answer the same
 * random synthetic camps, compared whole, byte for byte (rulebook/differential/README.md). First
 * every recorded seat case, then DIFF_SEATS_SEEDS camps (default 3,000; DIFF_SEATS_FROM moves the
 * first) from seatCamps.js. The JavaScript is the reference, known bugs included; agreement is
 * not a statement that either is right. The run fails unless the camps reach every kind of thing
 * listed in seatCamps.js MUST_REACH (checked from 1,000 camps).
 */
import { assignSeats } from "c/electiveEngine";
import { canonical } from "../../js/canonical";
import { firstDifference } from "../compare";
import { MUST_REACH, campOf, reached } from "../seatCamps";
import { instance, loadModule } from "../wasmEngine";

const fs = require("fs");
const path = require("path");

const SEEDS = Number(process.env.DIFF_SEATS_SEEDS || 3000);
const FROM = Number(process.env.DIFF_SEATS_FROM || 1);

const { module } = loadModule();
let engine = instance(module);
let asked = 0;

/** Both answers to one input, written as the door writes its own. */
function both(input) {
  let js;
  let answer = null;
  try {
    answer = assignSeats(JSON.parse(JSON.stringify(input)));
    js = canonical({ answer });
  } catch (e) {
    js = `threw: ${e && e.message}`;
  }
  let rust;
  // A fresh instance now and then keeps the engine's memory from growing over a long run.
  if (++asked % 500 === 0) {
    engine = instance(module);
  }
  try {
    rust = engine.ask({ call: "assignSeats", input });
  } catch (e) {
    // A trap leaves an instance broken: the next request gets a fresh one.
    engine = instance(module);
    rust = `trapped: ${e && e.message}`;
  }
  return { js, rust, answer };
}

function recorded() {
  const dir = path.join(__dirname, "../../cases/seats");
  const out = [];
  for (const file of fs.readdirSync(dir).sort()) {
    const doc = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    for (const c of doc.cases) {
      out.push([c.id, c.input]);
    }
  }
  return out;
}

it("answers every recorded seat case the same", () => {
  const cases = recorded();
  expect(cases.length).toBeGreaterThan(500);
  const differ = [];
  for (const [id, input] of cases) {
    const { js, rust } = both(input);
    if (js !== rust) {
      differ.push(`${id} ${firstDifference(js, rust)}`);
    }
  }
  expect(differ.slice(0, 5)).toEqual([]);
});

it(`answers seeded random camps the same, and reaches every kind (${SEEDS} camps from ${FROM})`, () => {
  const differ = [];
  const got = new Map();
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    const input = campOf(seed);
    const { js, rust, answer } = both(input);
    if (js !== rust) {
      differ.push(
        `seed ${seed} ${firstDifference(js, rust)}\ncamp ${JSON.stringify(input)}`
      );
      if (differ.length >= 3) {
        break;
      }
      continue;
    }
    reached(input, answer, got);
  }
  console.log(
    `seats differential: ${SEEDS} camps from ${FROM}, ${differ.length} differ. Reached:\n` +
      [...got.entries()]
        .sort()
        .map(([k, n]) => `${String(n).padStart(7)}  ${k}`)
        .join("\n")
  );
  expect(differ.slice(0, 3)).toEqual([]);
  // A smaller run can't be asked to reach everything.
  if (SEEDS >= 1000) {
    expect(MUST_REACH.filter((m) => !got.get(m))).toEqual([]);
  }
});

it("compares answers byte for byte: one changed seat is a difference", () => {
  const input = campOf(4);
  const { js } = both(input);
  expect(js).not.toBe(js.replace('"seats":[', '"seats":[{},'));
});
