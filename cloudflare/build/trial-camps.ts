/**
 * The open trial's made-up camps: plain data files in `trial/camps/`, one camp each (a week as
 * camp records hold it, `screens/records/records.ts`), named by the file. Nothing in the code
 * knows which camps there are: put a file in, or take one out, and the trial offers it (the file's
 * name is its address, `/try/<name>/`). `test/trial-camps.test.ts` holds whatever is there to the
 * records, to the engine and to each kind of setup.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { campWeek, type CampWeek } from "../../screens/records/records.ts";
import { readAs } from "../../screens/records/shape.ts";

export const CAMPS = path.resolve(import.meta.dirname, "../trial/camps");

export interface TrialCamp {
  /** The file's name, and the camp's address. */
  readonly key: string;
  /** What the choice calls it: the season's name. */
  readonly name: string;
  readonly camp: CampWeek;
  /** The file as it is, which is what the page is given. */
  readonly text: string;
}

/** The camps, smallest first. A file that isn't a camp stops the build, saying where. */
export function trialCamps(folder = CAMPS): TrialCamp[] {
  return readdirSync(folder)
    .filter((file) => /^[a-z][a-z0-9-]*\.json$/.test(file))
    .map((file): TrialCamp => {
      const text = readFileSync(path.join(folder, file), "utf8");
      const read = readAs(campWeek, JSON.parse(text));
      if ("failure" in read) {
        throw new Error(
          `${file} is not a camp: ${JSON.stringify(read.failure)}`
        );
      }
      return {
        key: file.replace(/\.json$/, ""),
        name: read.answer.season.name,
        camp: read.answer,
        text
      };
    })
    .sort(
      (a, b) =>
        a.camp.groups.length - b.camp.groups.length || (a.key < b.key ? -1 : 1)
    );
}
