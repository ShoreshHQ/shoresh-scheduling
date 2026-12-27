/**
 * The core that seats the campers also says whom it couldn't give a linked choice whole, and why
 * (ELECT-6.9). The seats screen draws at once and the core answers later, so its answer comes with every
 * run the door gives, and `given.ts` reads it there. Apart from that file, which today's `board.js` reads,
 * because this one reads `reading.js` and `asking.js`.
 */
import { linkedQuestion } from "todays/electiveSeats/asking";
import { readRun } from "todays/electiveSeats/reading";
import type { Door } from "../door/calls.ts";
import { answerOf } from "../door/elective-core.ts";
import type { LinkedGiven, RunGiven } from "./given.ts";

/** A run as the door answers it, in as much as is read here. */
interface Run {
  readonly linkedChoices: readonly object[];
}
const NONE: LinkedGiven = { setAside: [], split: [] };

/** The calls that answer with a run as it is now, and the one that answers with it inside. */
const RUNS = [
  "openRun",
  "assignSeats",
  "changeSeat",
  "finalizeRun",
  "startNewVersion"
].map((call) => `ElectiveSeatsController.${call}`);
const DOWNLOAD = "ElectiveSeatsController.runDownload";

/**
 * The same door, each run it answers with saying what became of its linked choices. Only a side line of
 * the screen: when the core gives no answer the run still opens, or its save still stands, and the
 * screen says they couldn't be checked.
 */
export function withLinkedGiven(
  door: Door,
  askCoreRaw: (request: string) => Promise<string>
): Door {
  const answered = (run: Run): Promise<LinkedGiven | null> =>
    answerOf<LinkedGiven>(
      { askCoreRaw },
      { call: "linkedGiven", input: linkedQuestion(readRun(run)) }
    ).catch((error: unknown) => {
      console.warn("What became of the linked choices isn't known.", error);
      return null;
    });
  const given = async (run: Run): Promise<Run & RunGiven> => ({
    ...run,
    linkedGiven: run.linkedChoices.length === 0 ? NONE : await answered(run)
  });
  const over = (
    name: string,
    then: (answer: unknown) => Promise<unknown>
  ): Door => {
    const answer = door[name];
    if (answer === undefined) {
      throw new Error(`The door doesn't answer ${name}.`);
    }
    return { [name]: async (sent) => then(await answer(sent)) };
  };
  return Object.assign(
    { ...door },
    ...RUNS.map((name) => over(name, (run) => given(run as Run))),
    over(DOWNLOAD, async (download) => {
      const { view, ...rest } = download as { readonly view: Run };
      return { ...rest, view: await given(view) };
    })
  ) as Door;
}
