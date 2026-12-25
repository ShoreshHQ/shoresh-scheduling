/** Learned answers, and guesses said to be right. */
import type { Family } from "./door.ts";

export const learned = (): Family => ({
  answers: {},
  // Only an import guesses.
  parts: { seasonSetup: () => ({ guesses: [] }) }
});
