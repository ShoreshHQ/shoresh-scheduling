/** Versions, publishing and My Schedules. */
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import type { Sent } from "./shared/calls.ts";
import type { Family } from "./door.ts";
import {
  draftToEdit,
  keptSchedules,
  NOT_FOUND,
  type Screen
} from "./shared/drafts.ts";
import {
  changedFromServer,
  refusalFromServer,
  shownAfter
} from "./shared/errors.ts";
import type { Here, Row } from "./shared/here.ts";
import { CHANGED_SINCE, openManualDraft } from "./week/manual-draft.ts";
import { openSchedule, versionRow } from "./published/open-schedule.ts";
import {
  preview,
  publish,
  publishedState,
  unpublish
} from "./published/publish.ts";
import {
  deleteVersion,
  noRoomSaid,
  restoreInto,
  startFrom
} from "./published/restore.ts";
import {
  checkedName,
  listed,
  listedIn,
  NAME_LIMIT,
  newSchedule,
  scheduleRowOf
} from "./shared/version-rows.ts";

/** Roots' newest version or published schedule (RootsTable). */
function latestOf({ camp }: Here, { programs }: SeasonSetup): Row | null {
  const newest = listed(camp).find((one) =>
    programs.some(({ id }) => id === one.program)
  );
  return newest === undefined
    ? null
    : {
        name: newest.name,
        weekId: newest.week,
        savedAt: newest.savedAt,
        published: newest.status === "Published"
      };
}

/** What Generated Schedule and Manual Build ask alike, each of its own draft. */
function onDraft(here: Here, screen: Screen) {
  const draftOf = ({ scheduleId }: Sent) =>
    draftToEdit(here, scheduleId, screen);
  return {
    /** The week as it is before a rainy day: an automatic name is shortened, never refused (WEEK-6.14). */
    keepAsItIs: async (sent: Sent) => {
      const draft = await draftOf(sent);
      const { name } = sent;
      const { id, rows } = newSchedule(draft, {
        name: checkedName(
          typeof name === "string" && name.length > NAME_LIMIT
            ? `${name.slice(0, NAME_LIMIT - 3)}...`
            : name,
          draft.week
        ),
        reason: "AutoSaved"
      });
      here.camp.keep(rows);
      return id;
    },
    saveVersion: async (sent: Sent) => {
      const draft = await draftOf(sent);
      const { id, rows } = newSchedule(draft, {
        name: checkedName(sent["name"], draft.week),
        reason: "SavedByHand"
      });
      here.camp.keep(rows);
      return id;
    },
    restore: async (sent: Sent) =>
      restoreInto(here, await draftOf(sent), {
        versionId: sent["versionId"],
        seen: sent["seenRevisions"]
      }),
    deleteVersion: async (sent: Sent) => {
      deleteVersion(here, await draftOf(sent), sent["versionId"]);
      return null;
    },
    previewPublish: async (sent: Sent) => preview(here, await draftOf(sent)),
    publish: async (sent: Sent) =>
      publish(here, await draftOf(sent), {
        revisions: sent["seenRevisions"],
        publishedId: sent["seenPublishedId"]
      }),
    unpublish: async (sent: Sent) =>
      unpublish(here, await draftOf(sent), sent["seenPublishedId"])
  };
}

/** What this screen may think each is called: as it was last listed, or as it has named it since. */
type Shown = Map<string, readonly (string | null)[]>;

async function rename(
  here: Here,
  shown: Shown,
  { scheduleId, name }: Sent
): Promise<null> {
  const { camp, opened, schedules } = here;
  const found = keptSchedules(here).find(({ id }) => id === scheduleId);
  if (found === undefined) {
    const isBuiltWeek = (await schedules()).some(({ id }) => id === scheduleId);
    throw refusalFromServer(
      isBuiltWeek ? "This copy can't rename Generated Schedule." : NOT_FOUND
    );
  }
  const named = checkedName(name, await opened(found.program, found.week));
  const seen = shown.get(found.id);
  if (seen !== undefined) {
    if (!seen.includes(found.name)) {
      // Told what it is called now, so the next is their choice.
      shown.set(found.id, [found.name]);
      throw changedFromServer(
        `Someone else just renamed this "${String(found.name)}", so yours wasn't saved. Rename it again to use yours.`
      );
    }
    shown.set(found.id, [...seen, named]);
  }
  camp.keep([scheduleRowOf({ ...found, name: named })]);
  return null;
}

export const versions = (here: Here): Family => {
  const { camp, opened } = here;
  const generated = onDraft(here, "Generated");
  const manual = onDraft(here, "Manual");
  const shown: Shown = new Map();
  const list = (sent: Sent, statuses: Parameters<typeof listedIn>[2]) => {
    const found = listedIn(camp, sent, statuses);
    for (const one of found) {
      shown.set(one.id, [one.name]);
    }
    return Promise.resolve(found.map(versionRow));
  };
  return {
    answers: {
      "SchedulesController.getVersions": (sent) => list(sent, ["Version"]),
      "SchedulesController.getSavedSchedules": (sent) =>
        list(sent, ["Version", "Published"]),
      "SchedulesController.openSchedule": ({ scheduleId }) =>
        openSchedule(here, scheduleId),
      "SchedulesController.renameSchedule": (sent) => rename(here, shown, sent),

      "GeneratedScheduleController.saveVersion": generated.saveVersion,
      "GeneratedScheduleController.restoreVersion": async (sent) =>
        noRoomSaid(await generated.restore(sent)),
      "GeneratedScheduleController.restoreVersionAsNew": async ({
        programId,
        weekId,
        versionId
      }) =>
        noRoomSaid(
          await startFrom(here, await opened(programId, weekId), versionId)
        ),
      "GeneratedScheduleController.deleteVersion": generated.deleteVersion,
      "GeneratedScheduleController.previewPublish": generated.previewPublish,
      "GeneratedScheduleController.publish": generated.publish,
      "GeneratedScheduleController.unpublish": generated.unpublish,

      "ManualBuildController.saveVersion": manual.saveVersion,
      "RainyDayController.keepGeneratedWeek": generated.keepAsItIs,
      "RainyDayController.keepManualWeek": manual.keepAsItIs,
      "ManualBuildController.restoreVersion": async (sent) => {
        if (!(await manual.restore(sent))) {
          return CHANGED_SINCE;
        }
        return shownAfter(undefined, async () => {
          const draft = keptSchedules(here).find(
            ({ id }) => id === sent["scheduleId"]
          );
          return draft === undefined
            ? CHANGED_SINCE
            : openManualDraft(here, draft);
        });
      },
      "ManualBuildController.deleteVersion": manual.deleteVersion,
      "ManualBuildController.previewPublish": manual.previewPublish,
      "ManualBuildController.publish": manual.publish,
      "ManualBuildController.unpublish": manual.unpublish
    },
    parts: {
      seasonSetup: () => ({ failedSends: [] }),
      weekInputs: (week) => ({ published: publishedState(here, week) }),
      roots: (setup) => ({ latestVersion: latestOf(here, setup) })
    }
  };
};
