/**
 * Settings' Getting started on this page (build.ts puts it in place of c/guide's steps): today's own
 * steps, each only once every call it needs is answered here. One with nothing to do here, or not
 * listed yet, isn't shown.
 */
import { guideSteps as todaysSteps, type Step } from "todays/guideSteps";
import { isAnswered } from "../door/shared/calls.ts";
import type { FILES } from "../door/table.ts";

export {
  SAMPLE_CAMP_FILE,
  SAMPLE_CHOICES_FILE,
  SAMPLE_ELECTIVES_FILE
} from "todays/guideSteps";

type Call = (typeof FILES)[keyof typeof FILES][number];

const IMPORT_LAST_YEAR: readonly Call[] = [
  "SeasonSetupController.saveRecords",
  "ImportController.getAnswers",
  "ImportController.getImported",
  "ImportController.getLastYearToReview",
  "ImportController.getOpenFiles",
  "ImportController.saveSetup"
];

/** Each step by its key, and every call its clicks make. */
const NEEDS: Readonly<Record<string, readonly Call[]>> = {
  // Its files are for the step after it.
  sample: IMPORT_LAST_YEAR,
  season: IMPORT_LAST_YEAR,
  week: [
    "GeneratedScheduleController.getInputs",
    "GeneratedScheduleController.saveWeek"
  ],
  electives: [
    "ImportController.getAnswers",
    "ImportController.getSetupToReview",
    "ImportController.saveList",
    "ChoicesImportController.choicesSetup",
    "ChoicesImportController.checkChoices",
    "ChoicesImportController.bringInChoices",
    "ElectiveSeatsController.seatsSetup",
    "ElectiveSeatsController.openRun",
    "ElectiveSeatsController.assignSeats",
    "ElectiveSeatsController.finalizeRun"
  ],
  publish: [
    "GeneratedScheduleController.previewPublish",
    "GeneratedScheduleController.publish"
  ]
};

export const guideSteps = (terms: unknown): Step[] =>
  todaysSteps(terms).filter(({ key }) => NEEDS[key]?.every(isAnswered));
