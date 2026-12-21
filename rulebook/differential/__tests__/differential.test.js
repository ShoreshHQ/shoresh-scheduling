/**
 * The differential (conversion convention 2026-12-21, point 5): the JavaScript engine and the
 * Rust engine on seeded random synthetic camps and on every recorded week case; zero
 * differences. Plus invariants checked on the Rust engine's answers by a checker written apart
 * from either engine (force-app/.../engine/__tests__/data/check.js): no hard rule broken unless a
 * flag names it (so no group or place double-booked past its limit), locked, fixed and
 * not-at-camp cells come back as they went in, no cell left blank without a reason, and the same
 * request gives the same bytes, on the same instance and on a fresh one.
 *
 * How many seeds: DIFF_SEEDS (default 150, what CI runs on every engine change); DIFF_FROM moves
 * the first seed. The full run is documented in rulebook/differential/README.md.
 */
import { problems } from "../../../force-app/main/default/lwc/engine/__tests__/data/check";
import { canonical } from "../../js/canonical";
import { seededCamp } from "../camps";
import { firstDifference, jsAnswer, neutralOf, rustAnswer } from "../compare";
import { instance, loadModule } from "../wasmEngine";

const fs = require("fs");
const path = require("path");

const SEEDS = Number(process.env.DIFF_SEEDS || 150);
const FROM = Number(process.env.DIFF_FROM || 1);
const WEEK = path.join(__dirname, "..", "..", "cases", "week");

/** The first few of a list, so a failure's report stays readable. */
const few = (list) => list.slice(0, 5);

const { module } = loadModule();
let engine = instance(module);

/** Asks; a trap leaves an instance broken, so the next camp gets a fresh one. */
function rust(neutral) {
  const got = rustAnswer(engine, neutral);
  if (got.startsWith("trapped:")) {
    engine = instance(module);
  }
  return got;
}

describe("the JavaScript and Rust engines give the same answer", () => {
  it(`on seeded random camps (seeds ${FROM} to ${FROM + SEEDS - 1})`, () => {
    const differ = [];
    const broken = [];
    const kinds = {};
    let notOk = 0;
    for (let seed = FROM; seed < FROM + SEEDS; seed++) {
      const { kind, spec, input } = seededCamp(seed);
      kinds[kind] = (kinds[kind] || 0) + 1;
      const neutral = neutralOf(input);
      const js = jsAnswer(neutral);
      const rs = rust(neutral);
      if (js !== rs) {
        differ.push(`seed ${seed} (${kind}) ${firstDifference(js, rs)}`);
        continue;
      }
      // Invariants on the Rust answer, by the checker written apart from both engines.
      const answer = JSON.parse(rs).answer;
      if (!answer || answer.ok !== true) {
        notOk++;
        continue;
      }
      for (const p of problems(spec, input, answer)) {
        broken.push(`seed ${seed} (${kind}): ${p}`);
      }
      // Same input, same output: asked again, on this instance (nothing kept from the calls
      // before, convention point 4) for even seeds, on a fresh one for odd seeds. Alternated,
      // since each ask is the run's dearest step.
      const again =
        seed % 2 === 0 ? rust(neutral) : rustAnswer(instance(module), neutral);
      if (again !== rs) {
        broken.push(
          `seed ${seed} (${kind}): asked again${seed % 2 ? " on a fresh instance" : ""}, it answered otherwise`
        );
      }
    }
    // Said in the log, so a run shows what it covered.
    console.log(
      `differential: ${SEEDS} seeds from ${FROM}, ${JSON.stringify(kinds)}, ${notOk} answered not ok, ${differ.length} differ, ${broken.length} invariants broken`
    );
    expect(few(differ)).toEqual([]);
    expect(few(broken)).toEqual([]);
    // Most camps must build, or the invariants check little.
    expect(notOk).toBeLessThan(SEEDS / 10);
  });

  const files = fs
    .readdirSync(WEEK)
    .filter((f) => f.endsWith(".json"))
    .sort();
  it.each(process.env.DIFF_ONLY ? [process.env.DIFF_ONLY] : files)(
    "on every recorded week case in %s",
    (file) => {
      const { cases } = JSON.parse(
        fs.readFileSync(path.join(WEEK, file), "utf8")
      );
      const differ = [];
      for (const c of cases) {
        const js = jsAnswer(c.camp);
        const rs = rust(c.camp);
        if (js !== rs) {
          differ.push(`${c.id} ${firstDifference(js, rs)}`);
        }
      }
      expect(few(differ)).toEqual([]);
      expect(cases.length).toBeGreaterThan(0);
    }
  );

  it("compares answers byte for byte: one changed character is a difference", () => {
    const { input } = seededCamp(1);
    const neutral = neutralOf(input);
    const rs = rust(neutral);
    expect(jsAnswer(neutral)).toBe(rs);
    const answer = JSON.parse(rs).answer;
    answer.ruleChecks += 1;
    expect(canonical({ answer })).not.toBe(rs);
  });
});
