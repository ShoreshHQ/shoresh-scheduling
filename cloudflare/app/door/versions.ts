/** Versions, publishing and My Schedules. */
import type { Door } from "./calls.ts";

export const versions = (): Door => ({
  // Nothing here can make a version yet, so there are none: true, not made up.
  "SchedulesController.getVersions": () => Promise.resolve([]),
  "SchedulesController.getSavedSchedules": () => Promise.resolve([])
});
