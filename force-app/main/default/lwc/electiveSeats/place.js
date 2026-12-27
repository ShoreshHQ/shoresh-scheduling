import { assignSeats } from "c/electiveEngine";

/**
 * The seat engine's answer for a run's input (asking.js engineInput): who sits where, and what did
 * not run. In a file of its own and awaited, as Generated Schedule's builder is (pieces.js), so
 * that a page with the engine somewhere else can put its own here.
 */
export function placeSeats(input) {
  return Promise.resolve(input).then(assignSeats);
}
