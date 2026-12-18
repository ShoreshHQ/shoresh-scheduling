/**
 * The harvest's stand-in for c/electiveEngine (jest.harvest.config.js): the real seat solver,
 * with every assignSeats call written down (its input and answer) under the test that made it,
 * as one JSON line in $RULEBOOK_HARVEST_OUT/seats/<test file>.jsonl. The same input twice in one
 * file is written once. `npm run rulebook:seats` makes the seat cases from them (makeSeats.js).
 */
import * as real from "../../force-app/main/default/lwc/electiveEngine/electiveEngine";

export * from "../../force-app/main/default/lwc/electiveEngine/electiveEngine";

const fs = require("fs");
const path = require("path");

const seen = new Set();
// A case bigger than this is a size test's camp, not a rule's.
const MAX_BYTES = 250000;

export function assignSeats(input) {
  const before = JSON.stringify(input ?? {});
  const result = real.assignSeats(input);
  const out = process.env.RULEBOOK_HARVEST_OUT;
  const state = expect.getState();
  const file = path.basename(state.testPath || "unknown");
  const key = `${file}::${before}`;
  if (out && !seen.has(key)) {
    seen.add(key);
    const line = JSON.stringify({
      file,
      name: state.currentTestName || "(as the file loads)",
      input: JSON.parse(before),
      result
    });
    if (line.length <= MAX_BYTES) {
      fs.mkdirSync(path.join(out, "seats"), { recursive: true });
      fs.appendFileSync(path.join(out, "seats", `${file}.jsonl`), line + "\n");
    }
  }
  return result;
}
