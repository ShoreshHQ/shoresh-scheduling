/**
 * The engine benchmark (conversion convention 2026-12-21, point 7): the Rust engine's
 * WebAssembly on a small, a medium and a large synthetic camp, cold (compile, start and the first
 * Generate, as a screen's first build) and warm (a Generate on a started instance, after one unmeasured), plus the
 * release .wasm's size. The JavaScript engine's warm time is measured beside it for the record.
 *
 * Times depend on the machine, so each is compared with a yardstick timed in the same run: a
 * fixed piece of plain JavaScript work. The guard holds each measure's ratio to the yardstick
 * under its baseline ratio (baseline.json, from CI's runner) plus the margin stated there.
 */
import { generateWeek } from "c/engine";
import { mulberry32 } from "../../force-app/main/default/lwc/engine/random";
import { camp } from "../../force-app/main/default/lwc/engine/__tests__/data/camp";
import { engineInput, inSeason } from "../js/adapter";
import { neutralOf, rustAnswer } from "./compare";
import { sizedCamp } from "./camps";
import { instance } from "./wasmEngine";

/**
 * The camps measured: fixed seeds, so every run times the same work; each a camp the engine has
 * to work at (about 0.3 s, 0.6 s and 10 s for the Rust engine on a laptop). `times`: the runs
 * measured (the large camp's fewer, to keep CI's job short).
 */
export const BENCH_CAMPS = [
  { size: "small", seed: 6, times: 5 },
  { size: "medium", seed: 2, times: 5 },
  { size: "large", seed: 1, times: 3 }
];

const now = () => Number(process.hrtime.bigint()) / 1e6;

function median(list) {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** Milliseconds for f, the median of `times` runs after `warm` unmeasured ones. */
export function timed(f, times, warm = 1) {
  for (let i = 0; i < warm; i++) {
    f();
  }
  const out = [];
  for (let i = 0; i < times; i++) {
    const t = now();
    f();
    out.push(now() - t);
  }
  return median(out);
}

/**
 * The yardstick: fixed plain-JavaScript work much like an engine's (numbers drawn, sorted with a
 * comparator, maps filled, text built and read back), about 50 ms on a laptop.
 */
export function yardstick() {
  const r = mulberry32(12345);
  const xs = Array.from({ length: 200000 }, () => r());
  xs.sort((a, b) => a - b);
  const m = new Map();
  for (let i = 0; i < xs.length; i++) {
    const k = `k${Math.floor(xs[i] * 5000)}`;
    m.set(k, (m.get(k) || 0) + 1);
  }
  const text = JSON.stringify([...m.entries()]);
  return JSON.parse(text).length;
}

/** Every measure, in milliseconds, plus the yardstick's. */
export function measure(module, bytes) {
  const out = { wasmBytes: bytes.length, yardstickMs: 0, camps: {} };
  const sticks = [];
  for (const { size, seed, times } of BENCH_CAMPS) {
    const neutral = neutralOf(camp(sizedCamp(seed, size)));
    const jsInput = () => engineInput(neutral);
    sticks.push(timed(yardstick, 5));
    const cold = timed(
      () => rustAnswer(instance(new WebAssembly.Module(bytes)), neutral),
      times,
      0
    );
    const engine = instance(module);
    const warm = timed(() => rustAnswer(engine, neutral), times);
    const js = timed(
      () => inSeason(neutral, () => generateWeek(jsInput())),
      times
    );
    sticks.push(timed(yardstick, 5));
    out.camps[size] = { rustColdMs: cold, rustWarmMs: warm, jsWarmMs: js };
  }
  out.yardstickMs = median(sticks);
  return out;
}

/** The guard: each measure's ratio to the yardstick against its baseline, plus the margin. */
export function overBaseline(measured, baseline) {
  const over = [];
  const limit = (base) => base * (1 + baseline.margin);
  for (const [size, m] of Object.entries(baseline.camps)) {
    for (const key of ["rustColdMs", "rustWarmMs"]) {
      const ratio = measured.camps[size][key] / measured.yardstickMs;
      if (ratio > limit(m[key])) {
        over.push(
          `${size} ${key}: ${ratio.toFixed(3)} yardsticks, over the baseline ${m[key]} + ${baseline.margin * 100}%`
        );
      }
    }
  }
  if (measured.wasmBytes > baseline.wasmBytes * (1 + baseline.sizeMargin)) {
    over.push(
      `.wasm size ${measured.wasmBytes} bytes, over the baseline ${baseline.wasmBytes} + ${baseline.sizeMargin * 100}%`
    );
  }
  return over;
}
