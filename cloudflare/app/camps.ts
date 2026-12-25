/**
 * A made-up camp as this page is given it: the trial's own file, and beside it when its set times
 * meet (camps/, which door/set-times.ts reads). One with no time given stops the build.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { readAs } from "../../screens/records/shape.ts";
import { trialCamps } from "../build/trial-camps.ts";
import { setTimes, withNoTimes, type Camp } from "./door/set-times.ts";

export function appCamp(key: string): Camp {
  const trial = trialCamps().find((one) => one.key === key);
  const file = path.join(import.meta.dirname, "camps", `${key}.json`);
  const times = readAs(setTimes, JSON.parse(readFileSync(file, "utf8")));
  if (trial === undefined || "failure" in times) {
    throw new Error(`${file} doesn't give a trial camp's set times.`);
  }
  const camp = { ...trial.camp, ...times.answer };
  const without = withNoTimes(camp);
  if (without.length > 0) {
    throw new Error(`${file} doesn't say when these meet: ${without.join()}`);
  }
  return camp;
}
