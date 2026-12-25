/** Elective seats and linked choices. */
import { refuseTheRest } from "./errors.ts";
import { runView, situation } from "./elective-run.ts";
import { changeSeat } from "./seat-change.ts";
import { rootsSeats } from "./seat-counts.ts";
import { assignSeats } from "./seat-saves.ts";
import { placesOf, saveLinkedChoice } from "./linked-choices.ts";
import { linkedChoicesOf } from "./setup-rows.ts";
import { electiveRows, linkedChoiceRows } from "./translate.ts";
import type { Family } from "./door.ts";
import type { Here } from "./here.ts";

export const electives = (here: Here): Family => ({
  parts: {
    seasonSetup: (setup) => ({
      electives: {
        ...electiveRows(setup),
        linkedChoices: linkedChoiceRows(
          linkedChoicesOf(here.camp, setup.electiveSets)
        )
      }
    }),
    roots: (setup) => rootsSeats(here, setup)
  },
  answers: {
    "ElectiveSeatsController.seatsSetup": ({ seasonId }) =>
      situation(here, seasonId),
    "ElectiveSeatsController.openRun": ({ runId }) => runView(here, runId),
    "ElectiveSeatsController.assignSeats": async ({ request }) =>
      runView(here, await assignSeats(here, request)),
    "ElectiveSeatsController.changeSeat": async ({ request }) =>
      runView(here, await changeSeat(here, request)),
    "LinkedChoicesController.linkedChoicePlaces": ({ electiveSetId }) =>
      placesOf(here, electiveSetId),
    "LinkedChoicesController.saveLinkedChoice": (sent) => {
      refuseTheRest(sent, ["edit"]);
      return saveLinkedChoice(here, sent["edit"]);
    }
  }
});
