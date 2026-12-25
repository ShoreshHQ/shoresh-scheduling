/** Elective seats and linked choices. */
import { refuseTheRest } from "./errors.ts";
import { runView, situation } from "./elective-run.ts";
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
    // Nothing here can give seats yet.
    roots: () => ({ seats: [], shortSeats: [] })
  },
  answers: {
    "ElectiveSeatsController.seatsSetup": ({ seasonId }) =>
      situation(here, seasonId),
    "ElectiveSeatsController.openRun": ({ runId }) => runView(here, runId),
    "LinkedChoicesController.linkedChoicePlaces": ({ electiveSetId }) =>
      placesOf(here, electiveSetId),
    "LinkedChoicesController.saveLinkedChoice": (sent) => {
      refuseTheRest(sent, ["edit"]);
      return saveLinkedChoice(here, sent["edit"]);
    }
  }
});
