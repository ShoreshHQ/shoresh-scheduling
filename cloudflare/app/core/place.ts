/**
 * Elective seats' engine (lwc/electiveSeats/place.js) with the Rust core behind it, in a background
 * worker: the same call, and the same answer as today's engine gives. app/build.ts puts it in that
 * file's place, so the screen is unchanged.
 */
import { core } from "./core.ts";
import { seatsFrom } from "./seats.ts";

export const placeSeats = (input: object): Promise<object> =>
  seatsFrom(core, input);
