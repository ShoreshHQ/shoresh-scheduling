/** Elective seats and linked choices. */
import { electiveRows } from "./translate.ts";
import type { Family } from "./door.ts";

export const electives = (): Family => ({
  answers: {},
  parts: {
    // Nothing here can make a linked choice, or give seats, yet.
    seasonSetup: (week) => ({
      electives: { ...electiveRows(week), linkedChoices: [] }
    }),
    roots: () => ({ seats: [], shortSeats: [] })
  }
});
