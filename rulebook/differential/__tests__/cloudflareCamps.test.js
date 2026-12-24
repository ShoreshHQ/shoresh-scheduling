/**
 * The Cloudflare part measures the benchmark's own three camps (bench.js BENCH_CAMPS) in
 * Cloudflare's program, where this repository's camp makers can't run, so they are kept as
 * files: cloudflare/bench/camps/. This holds the files to what the makers make. CAMPS_WRITE=1
 * writes them again.
 */
import { camp } from "../../../force-app/main/default/lwc/engine/__tests__/data/camp";
import { BENCH_CAMPS } from "../bench";
import { sizedCamp } from "../camps";
import { neutralOf, withPlaced } from "../compare";

const fs = require("fs");
const path = require("path");

const FOLDER = path.join(__dirname, "../../../cloudflare/bench/camps");

it.each(BENCH_CAMPS)(
  "the $size camp's file is the camp the benchmark times",
  ({ size, seed }) => {
    const file = path.join(FOLDER, `${size}.json`);
    const made = `${JSON.stringify(withPlaced(neutralOf(camp(sizedCamp(seed, size)))))}\n`;
    if (process.env.CAMPS_WRITE) {
      fs.writeFileSync(file, made);
    }
    expect(fs.readFileSync(file, "utf8")).toBe(made);
  }
);
