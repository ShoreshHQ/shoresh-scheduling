import previewPublish from "@salesforce/apex/ManualBuildController.previewPublish";
import publish from "@salesforce/apex/ManualBuildController.publish";
import unpublish from "@salesforce/apex/ManualBuildController.unpublish";
import saveVersion from "@salesforce/apex/ManualBuildController.saveVersion";
import deleteVersion from "@salesforce/apex/ManualBuildController.deleteVersion";
import restoreVersion from "@salesforce/apex/ManualBuildController.restoreVersion";
import getDraft from "@salesforce/apex/ManualBuildController.getDraft";
import startBlankWeek from "@salesforce/apex/ManualBuildController.startBlankWeek";
import startFromWeek from "@salesforce/apex/ManualBuildController.startFromWeek";
import saveSlots from "@salesforce/apex/ManualBuildController.saveSlots";
import getWeekSources from "@salesforce/apex/ManualBuildController.getWeekSources";
import removeFromManualBuild from "@salesforce/apex/AddedActivityController.removeFromManualBuild";
import keepManualWeek from "@salesforce/apex/RainyDayController.keepManualWeek";

/**
 * Where Manual Build's week is saved: every call to the server of this screen's own, and its side
 * of c/buildWeek and c/buildScreen. The week is ManualBuildController's draft, and an update or a
 * Restore sends back the draft as it is now.
 */
export function manualWeekAdapter(host) {
  return {
    screen: host,
    scheduleId: () => {
      const draft = host.schedule;
      return draft && draft.schedule ? draft.schedule.id : null;
    },
    revision: () => (host.server ? host.server.revisions : null),
    origin: "Manual",
    weekKey: () => host.weekKey,
    busy: () => host.editorHeld || host.versionsWorking || host.publishing,
    reading: () => host.reads > 0,
    // Each call spelled out with the Apex method's own parameter names, so CI-3 checks them.
    getDraft: ({ programId, weekId }) => getDraft({ programId, weekId }),
    startBlankWeek: ({ programId, weekId }) =>
      startBlankWeek({ programId, weekId }),
    startFromWeek: ({ programId, weekId, sourceId }) =>
      startFromWeek({ programId, weekId, sourceId }),
    saveSlots: ({ scheduleId, edits }) => saveSlots({ scheduleId, edits }),
    weekSources: ({ programId, weekId }) =>
      getWeekSources({ programId, weekId }),
    removeAddedActivity: ({ scheduleId, activityId }) =>
      removeFromManualBuild({ scheduleId, activityId }),
    keepBeforeRain: ({ scheduleId, name }) =>
      keepManualWeek({ scheduleId, name }),
    previewPublish: ({ scheduleId }) => previewPublish({ scheduleId }),
    publish: ({ scheduleId, seenRevisions, seenPublishedId }) =>
      publish({ scheduleId, seenRevisions, seenPublishedId }),
    unpublish: ({ scheduleId, seenPublishedId }) =>
      unpublish({ scheduleId, seenPublishedId }),
    saveVersion: ({ scheduleId, name }) => saveVersion({ scheduleId, name }),
    deleteVersion: ({ scheduleId, versionId }) =>
      deleteVersion({ scheduleId, versionId }),
    // A Restore sent: the last one's refusal is behind it.
    restoreVersion: async ({ scheduleId, versionId, seenRevisions }) => {
      host.restoreRefused = false;
      const draft = await restoreVersion({
        scheduleId,
        versionId,
        seenRevisions
      });
      return { refused: !!draft.changedSince, draft };
    },
    showRestored: (result, ticket, { id, said }) => {
      host.showRestored(result.draft, id, said);
      return true;
    },
    // Its line, with Reload: focus goes to Reload once drawn.
    refuseRestore: () => {
      host.restoreRefused = true;
      host.focusReloadAfterRender = true;
    },
    versionsOver: () => {},
    sayDone: (text) => host.say(text),
    showError: (error) => {
      host.error = error;
    },
    beginUpdate: () => {
      host.loadTicket += 1;
      return host.loadTicket;
    },
    isCurrent: (ticket) => ticket === host.loadTicket,
    showUpdated: (result) => {
      host.showUpdated(result.view);
      return true;
    },
    edited: () => host.forgetReadsForEdit(),
    readAfterWork: () => {
      host.readAfterRun = true;
    },
    readIfAsked: () => host.readAfterSetup()
  };
}
