/**
 * Which of the screens' calls may be done again on a camp that someone else saved first (kept.ts,
 * `whole`). Done again, a call is handed what the screen sent before theirs came, so it is safe only
 * where each thing it changes is held to what the person saw (which then asks them), or is their own
 * addition (the camp's name among them, which is refused once it has one). Any other is refused, and works the next time: above all whatever was worked out earlier,
 * such as a built week's days, what a delete or a merge would take, or an import's review.
 */
const SAFE: ReadonlySet<string> = new Set([
  // Reads.
  "ManualBuildController.getDraft",
  "ManualBuildController.getWeekSources",
  "GeneratedScheduleController.getInputs",
  "RootsController.getTable",
  "SchedulesController.getSavedSchedules",
  "SchedulesController.getVersions",
  "SchedulesController.openSchedule",
  "SeasonSetupController.getCamps",
  "SeasonSetupController.getLabels",
  "SeasonSetupController.getSeasonSetupInCamp",
  "SeasonSetupController.getSeasons",
  // Reads that may ask for a run's seats, and find the camp saved since (kept.ts, `bring`).
  "ChoicesImportController.checkChoices",
  "ElectiveSeatsController.clearPicture",
  "ElectiveSeatsController.openRun",
  "ElectiveSeatsController.runDownload",
  "SeasonSetupController.deletePreview",
  // Held to the values seen.
  "ActivitiesController.saveActivityDetails",
  "ActivitiesController.saveWhenItRuns",
  "ActivitiesController.saveWhoLeadsIt",
  "SeasonSetupController.saveCampLabels",
  "SetupTablesController.saveRow",
  // Held to the week's own revision, or each cell to what it held.
  "GeneratedScheduleController.publish",
  "GeneratedScheduleController.restoreVersion",
  "GeneratedScheduleController.saveSlots",
  "GeneratedScheduleController.setLocks",
  "GeneratedScheduleController.unpublish",
  "ManualBuildController.saveSlots",
  "SpecialScheduleController.saveCells",
  // Their own addition, beside whatever is there.
  "GeneratedScheduleController.saveVersion",
  "ManualBuildController.saveVersion",
  "ManualBuildController.startBlankWeek",
  "ManualBuildController.startFromWeek",
  "SeasonSetupController.saveRecords",
  "WeekAccepts.accept"
]);

export const isSafeAgain = (name: string): boolean => SAFE.has(name);
