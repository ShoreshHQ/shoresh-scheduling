/**
 * Writes down the first generateWeek call of each test (input and result) as one JSON line in
 * $RULEBOOK_HARVEST_OUT/<test file>.jsonl. Later calls in the same test are left out: a test that
 * loops over hundreds of camps gives one case, and the camps worth more get their own (make.js).
 * A week built as the file loads (outside any test, shared by the tests below it) is kept every
 * time, numbered, as no test name tells them apart.
 */
const fs = require("fs");
const path = require("path");

const seen = new Set();
let loading = 0;
const MAX_BYTES = 250000;

function testNow() {
  const state = expect.getState();
  return {
    file: path.basename(state.testPath || "unknown"),
    name: state.currentTestName || ""
  };
}

export const record = {
  snapshot(input) {
    const terms = input && input.terms;
    if (terms && !terms.__words) {
      return { unharvestable: "terms built outside buildTerms" };
    }
    const copy = JSON.parse(JSON.stringify({ ...input, terms: undefined }));
    if (terms) {
      copy.campWords = terms.__words;
    }
    return copy;
  },
  call(input, result) {
    const out = process.env.RULEBOOK_HARVEST_OUT;
    const now = testNow();
    const file = now.file;
    const name = now.name || `(built as the file loads, ${++loading})`;
    const key = `${file}::${name}`;
    if (!out || seen.has(key) || input.unharvestable) {
      return;
    }
    seen.add(key);
    const line = JSON.stringify({ file, name, input, result });
    if (line.length > MAX_BYTES) {
      return;
    }
    fs.mkdirSync(out, { recursive: true });
    fs.appendFileSync(path.join(out, `${file}.jsonl`), line + "\n");
  }
};
