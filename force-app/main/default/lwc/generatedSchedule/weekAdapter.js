import previewPublish from "@salesforce/apex/GeneratedScheduleController.previewPublish";
import publish from "@salesforce/apex/GeneratedScheduleController.publish";
import unpublish from "@salesforce/apex/GeneratedScheduleController.unpublish";
import saveVersion from "@salesforce/apex/GeneratedScheduleController.saveVersion";
import deleteVersion from "@salesforce/apex/GeneratedScheduleController.deleteVersion";
import restoreVersion from "@salesforce/apex/GeneratedScheduleController.restoreVersion";
import restoreVersionAsNew from "@salesforce/apex/GeneratedScheduleController.restoreVersionAsNew";
import undoBuild from "@salesforce/apex/GeneratedUndoController.undoBuild";
import getWeekSources from "@salesforce/apex/WeekApplyController.getWeekSources";
import keepGeneratedWeek from "@salesforce/apex/RainyDayController.keepGeneratedWeek";

/**
 * Where Generated Schedule's week is saved, beside c/generatedWeek (which reads and saves the
 * week itself): the calls to the server of this screen's own, and its side of c/buildWeek and
 * c/buildScreen. The week is loadWeek's answer (loaded), read again whole after an update or a
 * Restore (the server sends back only whether it was done, and what had no room).
 */
export function generatedWeekAdapter(host) {
  return {
    screen: host,
    scheduleId: () => (host.loaded && host.loaded.scheduleId) || null,
    revision: () => (host.loaded ? host.loaded.revision : null),
    origin: "Generated",
    weekKey: () => host.loadedFor,
    busy: () => host.actionsDisabled,
    reading: () => host.reading,
    // Each call spelled out with the Apex method's own parameter names, so CI-3 checks them.
    weekSources: ({ programId, weekId }) =>
      getWeekSources({ programId, weekId }),
    keepBeforeRain: ({ scheduleId, name }) =>
      keepGeneratedWeek({ scheduleId, name }),
    previewPublish: ({ scheduleId }) => previewPublish({ scheduleId }),
    publish: ({ scheduleId, seenRevisions, seenPublishedId }) =>
      publish({ scheduleId, seenRevisions, seenPublishedId }),
    unpublish: ({ scheduleId, seenPublishedId }) =>
      unpublish({ scheduleId, seenPublishedId }),
    saveVersion: ({ scheduleId, name }) => saveVersion({ scheduleId, name }),
    deleteVersion: ({ scheduleId, versionId }) =>
      deleteVersion({ scheduleId, versionId }),
    // A week not generated yet: the version becomes its Generated Schedule (decision 9). Undo
    // keeps the week first as "Before Undo", Restore as "Before Restore" (word walk W6).
    restoreVersion: async ({ scheduleId, versionId, seenRevisions, undo }) => {
      // What had no room, a line each; nothing when it was refused.
      let notPlaced;
      if (!scheduleId) {
        notPlaced = await restoreVersionAsNew({
          programId: host.programId,
          weekId: host.weekId,
          versionId
        });
      } else if (undo) {
        notPlaced = await undoBuild({ scheduleId, versionId, seenRevisions });
      } else {
        notPlaced = await restoreVersion({
          scheduleId,
          versionId,
          seenRevisions
        });
      }
      return { refused: !notPlaced, notPlaced };
    },
    showRestored: (result, ticket, restored) =>
      host.showRestoredWeek(ticket, {
        ...restored,
        notPlaced: result.notPlaced
      }),
    // Held as a save someone else's got in the way of is (Reload reads the week), on the quiet
    // line Manual Build shows for it, not the alert box.
    refuseRestore: (text) => {
      host.conflict = { message: text, quiet: true };
      host.focusAfterRender = { selector: '[data-id="reload"]' };
    },
    // Set as the hold ends, so the render that enables its button focuses it.
    versionsOver: () => {
      if (host.focusAfterVersions) {
        host.focusAfterRender = { selector: host.focusAfterVersions };
        host.focusAfterVersions = null;
      }
    },
    sayDone: (text) => host.sayDone(text),
    // Not a read's error: the next read of the week leaves it.
    showError: (error) => {
      host.error = error;
      host.errorFromRead = false;
    },
    beginUpdate: () => {
      host.loadTicket += 1;
      host.weekTicket += 1;
      host.reading = false;
      host.loading = false;
      return host.loadTicket;
    },
    isCurrent: (ticket) => ticket === host.loadTicket,
    showUpdated: (result, ticket) => host.showUpdated(ticket),
    edited: () => host.forgetReadsForEdit(),
    readAfterWork: () => {
      host.readAfterRun = true;
    },
    readIfAsked: () => host.readAfterSetup()
  };
}
