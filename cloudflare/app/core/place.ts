/**
 * Who sits where, and what did not run, from the Rust core in a background worker: what
 * `lwc/electiveSeats/place.js` asks today's engine (app/build.ts).
 */
import type { Placed, Question } from "../../../screens/seats/asking.ts";
import { answerOf } from "../door/elective-core.ts";
import { core } from "./core.ts";

export const placeSeats = (input: Question): Promise<Placed> =>
  answerOf<Placed>(
    { askCoreRaw: core.forSaves },
    { call: "assignSeats", input }
  );
