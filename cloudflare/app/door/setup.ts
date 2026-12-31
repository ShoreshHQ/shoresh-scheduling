/** Every call that reads or changes setup: the camp, its seasons, and each season's rows. */
import { deletePreview, deleteRecord } from "./setup/setup-deletes.ts";
import {
  saveActivityDetails,
  saveWhenItRuns,
  saveWhoLeadsIt
} from "./setup/setup-details.ts";
import { mergeLocations } from "./setup/setup-merge.ts";
import { groupPlacements, placedInWeeks } from "./setup/setup-placed.ts";
import { copiedFromOf, fullSetup } from "./shared/setup-rows.ts";
import { saveRecords, saveRow } from "./setup/setup-saves.ts";
import { addWeeksFromSeasonDates, putWeeksBack } from "./setup/setup-weeks.ts";
import { copySeason, previewCopy } from "./setup/season-copy.ts";
import { campRows, seasonRows, seasonSetupOf } from "./setup/seasons.ts";
import { setupRows } from "./shared/translate.ts";
import type { Family } from "./door.ts";
import type { Here } from "./shared/here.ts";

export function setup(here: Here): Family {
  const { camp, whole } = here;
  return {
    parts: {
      seasonSetup: async (now) =>
        setupRows(
          fullSetup(now, camp),
          camp.isArchived(now.season.id),
          await copiedFromOf(camp, now.season.id)
        )
    },
    answers: {
      "SeasonSetupController.getCamps": () => campRows(camp),
      "SeasonSetupController.getSeasons": () => seasonRows(camp),
      "SeasonSetupController.getSeasonSetupInCamp": async (sent) =>
        whole("seasonSetup", await seasonSetupOf(camp, sent)),
      "SeasonSetupController.saveRecords": (sent) => saveRecords(camp, sent),
      "SeasonSetupController.deletePreview": (sent) =>
        deletePreview(here, sent),
      "SeasonSetupController.deleteRecord": (sent) => deleteRecord(camp, sent),
      "SeasonSetupController.addWeeksFromSeasonDates": (sent) =>
        addWeeksFromSeasonDates(camp, sent),
      "SeasonSetupController.previewCopy": (sent) => previewCopy(camp, sent),
      "SeasonSetupController.copySeason": (sent) => copySeason(camp, sent),
      "SeasonArchive.archive": ({ seasonId }) => camp.archive(seasonId, true),
      "SeasonArchive.bringBack": ({ seasonId }) =>
        camp.archive(seasonId, false),
      "SeasonSetupController.putWeeksBack": (sent) => putWeeksBack(camp, sent),
      "SetupTablesController.saveRow": (sent) => saveRow(camp, sent),
      "SetupTablesController.groupPlacements": (sent) =>
        groupPlacements(here, sent),
      "SetupTablesController.mergeLocations": (sent) =>
        mergeLocations(camp, sent),
      "ActivitiesController.saveActivityDetails": (sent) =>
        saveActivityDetails(camp, sent),
      "ActivitiesController.saveWhenItRuns": (sent) =>
        saveWhenItRuns(camp, sent),
      "ActivitiesController.saveWhoLeadsIt": (sent) =>
        saveWhoLeadsIt(camp, sent),
      "RunsInController.placedInWeeks": (sent) => placedInWeeks(here, sent)
    }
  };
}
