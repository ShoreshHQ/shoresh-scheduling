/**
 * The core that seats the campers also says which time each of their choices is for and how they ranked
 * it (`chosen.ts`), and whom it couldn't give a linked choice whole, and why (ELECT-6.9).
 * The seats screen draws at once and the core answers later, so its answer comes with every run the door
 * gives, and `given.ts` and `chosen.ts` read it there.
 */
import { isDoneUnshown } from "../../../screens/records/failure.ts";
import { linkedQuestion } from "../../../screens/seats/asking.ts";
import { readRun, type RunView } from "../../../screens/seats/reading.ts";
import type { Door } from "../door/shared/calls.ts";
import { answerOf } from "../door/elective-core.ts";
import { chosenOf, type AnsweredView } from "./chosen.ts";
import type { RunGiven } from "./given.ts";

type Given = NonNullable<RunGiven["linkedGiven"]>;

/** The calls that answer with a run as it is now, and the one that answers with it inside. */
const RUNS = [
  "openRun",
  "assignSeats",
  "changeSeat",
  "finalizeRun",
  "startNewVersion"
].map((call) => `ElectiveSeatsController.${call}`);
const DOWNLOAD = "ElectiveSeatsController.runDownload";

const asks = (view: RunView): object => {
  const run = readRun<AnsweredView>({ ...view, linkedGiven: null });
  return linkedQuestion(run, chosenOf(run).asked);
};

/**
 * The same door, each run it answers with saying what its campers chose and what became of its
 * linked choices. When the core gives no answer the run still opens, or its save still stands, and the
 * screen says they couldn't be read or checked.
 */
export function withLinkedGiven(
  door: Door,
  askCoreRaw: (request: string) => Promise<string>
): Door {
  const answered = (run: RunView): Promise<Given | null> =>
    answerOf<Given>(
      { askCoreRaw },
      { call: "linkedGiven", input: asks(run) }
    ).catch((error: unknown) => {
      console.warn("What the campers chose isn't known.", error);
      return null;
    });
  const given = async (run: RunView): Promise<RunGiven> => ({
    ...run,
    linkedGiven: await answered(run)
  });
  const over = (
    name: string,
    then: (answer: unknown) => Promise<unknown>
  ): Door => {
    const answer = door[name];
    if (answer === undefined) {
      throw new Error(`The door doesn't answer ${name}.`);
    }
    return {
      // Kept, and not read back (CORE-6.25): there is no run here to add to.
      [name]: async (sent) => {
        const back = await answer(sent);
        return isDoneUnshown(back) ? back : then(back);
      }
    };
  };
  return Object.assign(
    { ...door },
    ...RUNS.map((name) => over(name, (run) => given(run as RunView))),
    over(DOWNLOAD, async (download) => {
      const { view, ...rest } = download as { readonly view: RunView };
      return { ...rest, view: await given(view) };
    })
  ) as Door;
}
