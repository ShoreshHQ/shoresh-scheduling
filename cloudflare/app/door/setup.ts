/** A season's setup: every call that reads it or changes a row of it. Seasons themselves come next. */
import { deletePreview, deleteRecord } from "./setup-deletes.ts";
import {
  saveActivityDetails,
  saveWhenItRuns,
  saveWhoLeadsIt
} from "./setup-details.ts";
import { mergeLocations } from "./setup-merge.ts";
import { groupPlacements, placedInWeeks } from "./setup-placed.ts";
import { fullSetup } from "./setup-rows.ts";
import { saveRecords, saveRow } from "./setup-saves.ts";
import { addWeeksFromSeasonDates, putWeeksBack } from "./setup-weeks.ts";
import { CAMP, seasonRow, setupRows } from "./translate.ts";
import type { Family } from "./door.ts";
import type { Here } from "./here.ts";

export function setup(here: Here): Family {
  const { camp, whole } = here;
  return {
    parts: { seasonSetup: (now) => setupRows(fullSetup(now, camp)) },
    answers: {
      "SeasonSetupController.getCamps": async () => [
        { Id: CAMP, Name: (await camp.setup()).season.name }
      ],
      "SeasonSetupController.getSeasons": async () => [
        seasonRow(await camp.setup())
      ],
      "SeasonSetupController.getSeasonSetupInCamp": async () =>
        whole("seasonSetup", await camp.setup()),
      "SeasonSetupController.saveRecords": (sent) => saveRecords(camp, sent),
      "SeasonSetupController.deletePreview": (sent) =>
        deletePreview(here, sent),
      "SeasonSetupController.deleteRecord": (sent) => deleteRecord(camp, sent),
      "SeasonSetupController.addWeeksFromSeasonDates": () =>
        addWeeksFromSeasonDates(camp),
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
