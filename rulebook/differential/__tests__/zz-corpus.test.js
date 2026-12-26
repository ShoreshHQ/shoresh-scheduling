// SCRATCH, never committed: writes the random requests and today's JavaScript answers, one JSON
// line each, for the Rust replay test that stands in for the WebAssembly in a mutation run.
import { canonical } from "../../js/canonical";
import { answerOf } from "../../js/learnedScreenCalls";
import { poolsOf, requestsOf } from "../learnedRequests";
const fs = require("fs");
const path = require("path");
const { cases } = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../../cases/learnedScreen/cases.json"), "utf8")
);
it("writes the corpus", () => {
  const out = process.env.CORPUS_OUT;
  const seeds = Number(process.env.DIFF_LEARNED_SEEDS || 2000);
  const lines = [];
  const js = (request) => {
    try {
      const a = answerOf(JSON.parse(JSON.stringify(request)));
      return canonical({ answer: a === undefined ? null : a });
    } catch (e) {
      return `threw: ${e && e.message}`;
    }
  };
  for (const c of cases) {
    lines.push(JSON.stringify({ id: c.id, request: c.ask, js: js(c.ask) }));
  }
  const pools = poolsOf(cases);
  for (let seed = 1; seed <= seeds; seed++) {
    for (const request of requestsOf(seed, pools)) {
      lines.push(JSON.stringify({ id: `seed ${seed}`, request, js: js(request) }));
    }
  }
  fs.writeFileSync(out, lines.join("\n") + "\n");
  expect(lines.length).toBeGreaterThan(cases.length);
});
