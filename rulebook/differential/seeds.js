/**
 * The differential (conversion convention 2026-12-21, point 5): the JavaScript engine and the
 * Rust engine on seeded random synthetic camps; zero differences (the recorded week cases:
 * __tests__/recorded.test.js). Plus invariants on the Rust engine's answers, checked by a checker
 * written apart from either engine (force-app/.../engine/__tests__/data/check.js): no hard rule
 * broken unless a flag names it (so no group or place booked past its limit), locked, fixed and
 * not-at-camp cells come back as they went in, no cell left blank without a reason, and the same
 * request gives the same bytes asked again.
 *
 * How many seeds: DIFF_SEEDS (default 100, what CI runs on every engine change), dealt to the
 * SHARDS seed files; DIFF_FROM moves the first seed. The full run: README.md.
 */
import { problems } from "../../force-app/main/default/lwc/engine/__tests__/data/check";
import { canonical } from "../js/canonical";
import { importOf, seededCamp } from "./camps";
import { firstDifference, jsAnswer, neutralOf, rustAnswer } from "./compare";
import { instance, loadModule } from "./wasmEngine";

const SEEDS = Number(process.env.DIFF_SEEDS || 100);
const FROM = Number(process.env.DIFF_FROM || 1);
/** The seed files (__tests__/seeds-*.test.js), which Jest runs side by side. */
export const SHARDS = 2;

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

/**
 * Shard n's seeds (0-based): its share of FROM .. FROM + SEEDS - 1 in one run, so each shard gets
 * every kind of camp (camps.js cycles them by seed).
 */
function seedsOf(n) {
  const size = Math.ceil(SEEDS / SHARDS);
  const out = [];
  for (
    let seed = FROM + n * size;
    seed < Math.min(FROM + SEEDS, FROM + (n + 1) * size);
    seed++
  ) {
    out.push(seed);
  }
  return out;
}

export function runSeeds(n) {
  const seeds = seedsOf(n);
  describe("the JavaScript and Rust engines give the same answer", () => {
    // A shard can be empty when DIFF_SEEDS is under SHARDS.
    (seeds.length ? it : it.skip)(
      `on seeded random camps (${seeds.length} seeds of ${FROM} to ${FROM + SEEDS - 1}, shard ${n + 1} of ${SHARDS})`,
      () => {
        const differ = [];
        const broken = [];
        const kinds = {};
        let notOk = 0;
        // Camps whose build compared with, or kept, the imported week (step 8's floor, GEN-8.21).
        let floors = 0;
        const imports = {};
        for (const seed of seeds) {
          const { kind, spec, input } = seededCamp(seed);
          kinds[kind] = (kinds[kind] || 0) + 1;
          if (kind === "imported") {
            imports[importOf(seed)] = (imports[importOf(seed)] || 0) + 1;
          }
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
          if (answer.floor && answer.floor.used !== "none") {
            floors++;
          }
          // A cell left Open because the build's work ran out (why "budget") says so; it doesn't
          // claim nothing fits there (rulebook/README.md, "A week case"). The checker, written
          // for small camps that never run out, reads every Open cell as that claim.
          const outOfWork = new Set(
            answer.openCells
              .filter((c) => c.why === "budget")
              .map((c) => `${c.date}|${c.groupId}|${c.blockId}`)
          );
          // A camp with elective offerings: an elective takes room at its place at its time
          // (ELECT-4.13, piece D), which the checker, written for the cells alone, doesn't count,
          // so it would call such an Open cell fillable. The two engines are still compared byte
          // for byte on these camps, and every other rule is still checked.
          const electives = (input.electiveOfferings || []).length > 0;
          for (const p of problems(spec, input, answer)) {
            const m = /^listed as impossible but isn't: (.*)$/.exec(p);
            if (m && electives) {
              continue;
            }
            if (!(m && outOfWork.has(m[1]))) {
              broken.push(`seed ${seed} (${kind}): ${p}`);
            }
          }
          // Same input, same output: every third seed is asked again, on this instance (nothing kept
          // from the calls before, convention point 4) or on a fresh one, in turn. Not every seed,
          // since an ask is the run's dearest step; every later seed is asked on the reused instance
          // and compared with JavaScript anyway.
          if (seed % 3 === 0) {
            const fresh = seed % 2 === 1;
            const again = fresh
              ? rustAnswer(instance(module), neutral)
              : rust(neutral);
            if (again !== rs) {
              broken.push(
                `seed ${seed} (${kind}): asked again${fresh ? " on a fresh instance" : ""}, it answered otherwise`
              );
            }
          }
        }
        // Said in the log, so a run shows what it covered.
        console.log(
          `differential shard ${n + 1}: ${seeds.length} seeds, ${JSON.stringify(kinds)}, imported weeks ${JSON.stringify(imports)}, ${notOk} answered not ok, ${floors} built against an imported week, ${differ.length} differ, ${broken.length} invariants broken`
        );
        expect(few(differ)).toEqual([]);
        expect(few(broken)).toEqual([]);
        // Most camps must build, or the invariants check little.
        expect(notOk).toBeLessThan(seeds.length / 10);
        // The imported camps must reach the floor, or the import path goes untested.
        if (kinds.imported >= 5) {
          expect(floors).toBeGreaterThan(0);
        }
      }
    );

    (n === 0 ? it : it.skip)(
      "compares answers byte for byte: one changed character is a difference",
      () => {
        const { input } = seededCamp(1);
        const neutral = neutralOf(input);
        const rs = rust(neutral);
        expect(jsAnswer(neutral)).toBe(rs);
        const answer = JSON.parse(rs).answer;
        answer.ruleChecks += 1;
        expect(canonical({ answer })).not.toBe(rs);
      }
    );
  });
}
