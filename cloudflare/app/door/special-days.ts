/** Special Days, Special events and Trips. */
import type { Family } from "./door.ts";

export const specialDays = (): Family => ({
  answers: {},
  parts: {
    seasonSetup: () => ({
      special: { specialDays: [], specialEvents: [], briefs: [] }
    }),
    weekInputs: () => ({ specials: { days: [] } })
  }
});
