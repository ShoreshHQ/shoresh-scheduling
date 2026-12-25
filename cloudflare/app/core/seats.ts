/** Elective seats asked of the Rust core, which has no Cancel here: it answers in time, or it is stopped. */
import {
  WAIT_MS,
  type CoreInBackground
} from "../../page/core-in-background.ts";
import { answerOf } from "../door/elective-core.ts";

/**
 * Who sits where, and what did not run, for a run's input (seats.js engineInput). A core that doesn't
 * answer in the time a week's may take to come is refused in the same words, and stopped, so that the
 * next press asks a fresh one.
 */
export function seatsFrom(
  core: CoreInBackground,
  input: object
): Promise<object> {
  const askCore = (request: string): Promise<string> =>
    new Promise((resolve, reject) => {
      const late = setTimeout(() => {
        reject(new Error("the core didn't answer"));
        core.forBuilds.stop();
      }, WAIT_MS);
      core
        .forSaves(request)
        .then(resolve, reject)
        .finally(() => {
          clearTimeout(late);
        });
    });
  return answerOf({ askCore }, { call: "assignSeats", input });
}
