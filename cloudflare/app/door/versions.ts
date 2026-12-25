/** Versions, publishing and My Schedules. */
import type { Family } from "./door.ts";

export const versions = (): Family => ({
  answers: {
    // Nothing here can make a version yet, so there are none: true, not made up.
    "SchedulesController.getVersions": () => Promise.resolve([]),
    "SchedulesController.getSavedSchedules": () => Promise.resolve([])
  },
  parts: {
    seasonSetup: () => ({ failedSends: [] }),
    weekInputs: () => ({ published: null }),
    roots: () => ({ latestVersion: null })
  }
});
