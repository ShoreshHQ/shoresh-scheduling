/** Elective seats and linked choices. */
import { refuseTheRest, shownAfter } from "./shared/errors.ts";
import { clearElectives, clearPicture } from "./elective-clear.ts";
import { runDownload } from "./elective-download.ts";
import { finalizeRun, startNewVersion } from "./elective-finish.ts";
import { runView, situation } from "./elective-run.ts";
import { changeSeat } from "./seat-change.ts";
import { assignSeats } from "./seat-saves.ts";
import { placesOf, saveLinkedChoice } from "./linked-choices.ts";
import { linkedChoicesOf } from "./shared/setup-rows.ts";
import { electiveRows, linkedChoiceRows } from "./shared/translate.ts";
import type { Family } from "./door.ts";
import type { Here } from "./shared/here.ts";

export const electives = (here: Here): Family => ({
  parts: {
    seasonSetup: (setup) => ({
      electives: {
        ...electiveRows(setup),
        linkedChoices: linkedChoiceRows(
          linkedChoicesOf(here.camp, setup.electiveSets)
        )
      }
    })
  },
  answers: {
    "ElectiveSeatsController.seatsSetup": ({ seasonId }) =>
      situation(here, seasonId),
    "ElectiveSeatsController.openRun": ({ runId }) => runView(here, runId),
    "ElectiveSeatsController.assignSeats": async ({ request }) =>
      shownAfter(await assignSeats(here, request), (id) => runView(here, id)),
    "ElectiveSeatsController.changeSeat": async ({ request }) =>
      shownAfter(await changeSeat(here, request), (id) => runView(here, id)),
    "ElectiveSeatsController.finalizeRun": async ({ runId, revision }) =>
      shownAfter(await finalizeRun(here, String(runId), revision), (id) =>
        runView(here, id)
      ),
    "ElectiveSeatsController.startNewVersion": async ({ runId }) =>
      shownAfter(await startNewVersion(here, runId), (id) => runView(here, id)),
    "ElectiveSeatsController.runDownload": ({ runId }) =>
      runDownload(here, runId),
    "ElectiveSeatsController.clearPicture": ({ seasonId }) =>
      clearPicture(here, seasonId),
    "ElectiveSeatsController.clearElectives": ({ request }) =>
      clearElectives(here, request),
    "LinkedChoicesController.linkedChoicePlaces": ({ electiveSetId }) =>
      placesOf(here, electiveSetId),
    "LinkedChoicesController.saveLinkedChoice": (sent) => {
      refuseTheRest(sent, ["edit"]);
      return saveLinkedChoice(here, sent["edit"]);
    }
  }
});
