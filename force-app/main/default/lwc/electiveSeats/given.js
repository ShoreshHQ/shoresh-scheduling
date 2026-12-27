import { linkedGiven } from "c/electiveEngine";

/**
 * What became of a run's linked choices (c/electiveEngine linkedGiven), from the engine's input. In a
 * file of its own, as the seating is (place.js), so that a page with the engine somewhere else can
 * put its own here: `run.view` is the run as it was read, which may already hold the answer. Null: no
 * answer came, which the counter says.
 */
export function givenOf(run, input) {
  return linkedGiven(input);
}
