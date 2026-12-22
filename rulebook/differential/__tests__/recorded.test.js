/**
 * The differential on every recorded week case (rulebook/cases/week): the JavaScript engine and
 * the Rust engine's WebAssembly, compared with each other byte for byte (each is also compared
 * with the case files by its own rulebook runner). Its own file, so Jest runs it beside the
 * seeded camps. DIFF_ONLY=<file> runs one case file.
 */
import { firstDifference, jsAnswer, rustAnswer } from "../compare";
import { instance, loadModule } from "../wasmEngine";

const fs = require("fs");
const path = require("path");

const WEEK = path.join(__dirname, "..", "..", "cases", "week");
const few = (list) => list.slice(0, 5);
const { module } = loadModule();
let engine = instance(module);

/** Asks; a trap leaves an instance broken, so the next case gets a fresh one. */
function rust(camp) {
  const got = rustAnswer(engine, camp);
  if (got.startsWith("trapped:")) {
    engine = instance(module);
  }
  return got;
}

describe("the JavaScript and Rust engines give the same answer", () => {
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
});
