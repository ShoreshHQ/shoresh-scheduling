/**
 * Elective seats' engine (lwc/electiveSeats/place.js) with the Rust core behind it, in a background
 * worker: the same call, and the same answer as today's engine gives. app/build.ts puts it in that
 * file's place, so the screen is unchanged.
 */
import { answerOf } from "../door/elective-core.ts";
import { core } from "./core.ts";

/** Who sits where, and what did not run, for a run's input (asking.js engineInput). */
export const placeSeats = (input: object): Promise<object> =>
  answerOf({ askCoreRaw: core.forSaves }, { call: "assignSeats", input });
