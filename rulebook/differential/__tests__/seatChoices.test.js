/**
 * Campers' choices as the camp keeps them: today's Elective Seats code (`c/electiveSeats` chosen.js
 * and `c/electiveEngine`, by js/seatChoiceCalls.js) and the Rust core's door read the same random runs,
 * which time each choice is for, how each activity is ranked then, each linked choice for each
 * division, and the seats that follow, compared whole, byte for byte (rulebook/differential/README.md).
 * DIFF_CHOICES_SEEDS runs (default 3,000; DIFF_CHOICES_FROM moves the first) from choiceCamps.js. The
 * JavaScript is the reference. The run fails unless it comes to every kind of thing in MUST_REACH
 * (checked from 1,000 runs).
 */
import { canonical } from "../../js/canonical";
import { answerOf } from "../../js/seatChoiceCalls";
import { MUST_REACH, reached, runOfSeed } from "../choiceCamps";
import { firstDifference } from "../compare";
import { instance, loadModule } from "../wasmEngine";

const SEEDS = Number(process.env.DIFF_CHOICES_SEEDS || 3000);
const FROM = Number(process.env.DIFF_CHOICES_FROM || 1);
const { module } = loadModule();

it(`reads seeded random runs' choices the same, and comes to every kind (${SEEDS} runs from ${FROM})`, () => {
  let engine;
  const got = new Map();
  const differ = [];
  for (let seed = FROM; seed < FROM + SEEDS && differ.length < 3; seed++) {
    // A fresh instance now and then keeps the engine's memory from growing over a long run.
    if ((seed - FROM) % 250 === 0) engine = instance(module);
    const input = runOfSeed(seed);
    const [given, seated] = ["linkedGiven", "assignSeats"].map((call) => {
      const answer = answerOf({
        call,
        input: JSON.parse(JSON.stringify(input))
      });
      const js = canonical({ answer });
      const rust = engine.ask({ call, input });
      if (js !== rust) {
        differ.push(
          `seed ${seed} ${call} ${firstDifference(js, rust)}\nrun ${JSON.stringify(input)}`
        );
      }
      return answer;
    });
    reached(input, given, seated, got);
  }
  console.log(
    `seat choices differential: ${SEEDS} runs from ${FROM}, ${differ.length} differ. Reached:\n` +
      [...got.entries()]
        .sort()
        .map(([what, n]) => `${String(n).padStart(7)}  ${what}`)
        .join("\n")
  );
  expect(differ).toEqual([]);
  // A smaller run can't be asked to reach everything.
  if (SEEDS >= 1000) {
    expect(MUST_REACH.filter((what) => !got.get(what))).toEqual([]);
  }
});
