/**
 * The engine benchmark and its guard (bench.js; rulebook/differential/README.md). BENCH_RECORD=1
 * prints the ratios to put in baseline.json and checks nothing.
 */
import { measure, overBaseline } from "../bench";
import { loadModule } from "../wasmEngine";

const baseline = require("../baseline.json");

it("the Rust engine is no slower, and its .wasm no bigger, than the baseline allows", () => {
  const { bytes, module } = loadModule();
  const measured = measure(module, bytes);
  const ratios = {};
  for (const [size, m] of Object.entries(measured.camps)) {
    ratios[size] = Object.fromEntries(
      Object.entries(m).map(([k, v]) => [
        k,
        +(v / measured.yardstickMs).toFixed(3)
      ])
    );
  }
  console.log(
    `benchmark: ${JSON.stringify({ ...measured, ratios }, (k, v) => (typeof v === "number" ? +v.toFixed(3) : v), 2)}`
  );
  if (process.env.BENCH_RECORD) {
    return;
  }
  expect(overBaseline(measured, baseline)).toEqual([]);
});
