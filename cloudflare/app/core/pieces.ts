/**
 * Generated Schedule's builder (lwc/generatedSchedule/pieces.js) with the Rust core behind it, in a
 * background worker: the same call, and the same answer as today's engine gives. app/build.ts puts
 * it in that file's place, so the screen is unchanged.
 */
import { coreInBackground } from "../../page/core-in-background.ts";
import { CoreNotStarted } from "../../../screens/week/open-week.ts";
import { thrown } from "../door/errors.ts";
import { TERMS } from "../door/words.ts";
import { generateRequest, weekIn } from "./engine-input.ts";

/** How often the screen is asked whether it still wants the week (Cancel, or another week open). */
const ASK_MS = 50;
const WORDS = TERMS.map(([term]) => term);

const core = coreInBackground("engine.wasm", "core-worker.js");

/**
 * onProgress(part, now): how far, 0 to 1, and what it is doing, as c/engine's NOW says it.
 * stillWanted(): once it says no, the core is stopped and the answer is null.
 */
export async function buildInPieces(
  input: Readonly<Record<string, unknown>>,
  onProgress: (part: number, now: unknown) => void,
  stillWanted: () => boolean = () => true
): Promise<unknown> {
  let now: unknown;
  let stopped = false;
  /** Whether to go on. The first no stops the core. */
  const wanted = (): boolean => {
    if (!stopped && !stillWanted()) {
      stopped = true;
      core.stop();
    }
    return !stopped;
  };
  const asking = setInterval(wanted, ASK_MS);
  try {
    const week = weekIn(
      await core.ask(generateRequest(input, WORDS), (part, said) => {
        if (wanted()) {
          now = said === null ? now : JSON.parse(said);
          onProgress(part, now);
        }
      })
    );
    if (!wanted()) {
      return null;
    }
    if (week === null) {
      throw new Error("the core refused the week");
    }
    return week;
  } catch (error) {
    if (!wanted()) {
      return null;
    }
    throw error instanceof CoreNotStarted ? thrown(error.failure) : error;
  } finally {
    clearInterval(asking);
  }
}
