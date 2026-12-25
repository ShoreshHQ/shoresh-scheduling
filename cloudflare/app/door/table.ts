/**
 * Every Apex call today's screens make, and the one file here that answers it, or will. One not yet
 * answered by its file is refused, plainly (calls.ts).
 *
 * To answer a call, add it to its file; nothing here changes. test/app-door.test.ts fails when a
 * screen makes a call that isn't here, or a file answers one that isn't its own.
 */
export const FILES = {
  setup: [
    "ActivitiesController.saveActivityDetails",
    "ActivitiesController.saveWhenItRuns",
    "ActivitiesController.saveWhoLeadsIt",
    "RunsInController.placedInWeeks",
    "SeasonArchive.archive",
    "SeasonArchive.bringBack",
    "SeasonSetupController.addWeeksFromSeasonDates",
    "SeasonSetupController.copySeason",
    "SeasonSetupController.deletePreview",
    "SeasonSetupController.deleteRecord",
    "SeasonSetupController.getCamps",
    "SeasonSetupController.getSeasonSetupInCamp",
    "SeasonSetupController.getSeasons",
    "SeasonSetupController.previewCopy",
    "SeasonSetupController.putWeeksBack",
    "SeasonSetupController.saveRecords",
    "SetupTablesController.groupPlacements",
    "SetupTablesController.mergeLocations",
    "SetupTablesController.saveRow"
  ],
  weeks: [
    "GeneratedScheduleController.getInputs",
    "GeneratedScheduleController.saveWeek",
    "GeneratedUndoController.undoBuild",
    "ManualBuildController.getDraft",
    "ManualBuildController.getWeekSources",
    "ManualBuildController.startBlankWeek",
    "ManualBuildController.startFromWeek",
    "RainyDayController.keepGeneratedWeek",
    "RainyDayController.keepManualWeek",
    "RootsController.getTable",
    "SetupMatchController.getSetupChanges",
    "SetupMatchController.updateToMatchSetup",
    "WeekAccepts.accept",
    "WeekAccepts.accepted",
    "WeekApplyController.applyToWeek",
    "WeekApplyController.getWeekSources",
    "WeekApplyController.previewApply"
  ],
  "hand-edits": [
    "AddedActivityController.removeFromGenerated",
    "AddedActivityController.removeFromManualBuild",
    "GeneratedScheduleController.addActivity",
    "GeneratedScheduleController.saveSlots",
    "GeneratedScheduleController.setLocks",
    "ManualBuildController.addActivity",
    "ManualBuildController.saveSlots"
  ],
  versions: [
    "GeneratedScheduleController.deleteVersion",
    "GeneratedScheduleController.previewPublish",
    "GeneratedScheduleController.publish",
    "GeneratedScheduleController.restoreVersion",
    "GeneratedScheduleController.restoreVersionAsNew",
    "GeneratedScheduleController.saveVersion",
    "GeneratedScheduleController.unpublish",
    "ManualBuildController.deleteVersion",
    "ManualBuildController.previewPublish",
    "ManualBuildController.publish",
    "ManualBuildController.restoreVersion",
    "ManualBuildController.saveVersion",
    "ManualBuildController.unpublish",
    "SchedulesController.getSavedSchedules",
    "SchedulesController.getVersions",
    "SchedulesController.openSchedule",
    "SchedulesController.renameSchedule"
  ],
  "special-days": [
    "SpecialPlacingController.putOnDay",
    "SpecialPlacingController.setUpItem",
    "SpecialPlacingController.setUpNamed",
    "SpecialPlacingController.takeOffDay",
    "SpecialScheduleController.addActivity",
    "SpecialScheduleController.changeFrame",
    "SpecialScheduleController.importPlan",
    "SpecialScheduleController.openPlan",
    "SpecialScheduleController.saveCells"
  ],
  imports: [
    "ChoicesImportController.bringInChoices",
    "ChoicesImportController.checkChoices",
    "ChoicesImportController.choicesSetup",
    "ImportController.getAnswers",
    "ImportController.getImported",
    "ImportController.getLastYearToReview",
    "ImportController.getOpenFiles",
    "ImportController.getSetupToReview",
    "ImportController.saveList",
    "ImportController.saveSetup",
    "ImportController.saveWorkbook",
    "ImportController.undoImport"
  ],
  electives: [
    "ElectiveSeatsController.assignSeats",
    "ElectiveSeatsController.changeSeat",
    "ElectiveSeatsController.clearElectives",
    "ElectiveSeatsController.clearPicture",
    "ElectiveSeatsController.finalizeRun",
    "ElectiveSeatsController.openRun",
    "ElectiveSeatsController.runDownload",
    "ElectiveSeatsController.seatsSetup",
    "ElectiveSeatsController.startNewVersion",
    "LinkedChoicesController.linkedChoicePlaces",
    "LinkedChoicesController.saveLinkedChoice"
  ],
  learned: [
    "LearnedController.changeLearned",
    "LearnedController.changeLearnedIn",
    "LearnedController.forgetLearned",
    "LearnedController.forgetLearnedPattern",
    "LearnedController.getLearned",
    "LearnedController.getLearnedHistory",
    "LearnedController.restoreLearned",
    "LearnedController.undoChangeLearned",
    "SetupGuessesController.confirmGuess"
  ],
  settings: [
    "AppVersion.installedVersion",
    "ErrorCodes.keepFromScreen",
    "SeasonSetupController.campWordsBlockedReason",
    "SeasonSetupController.getLabels",
    "SeasonSetupController.saveCampLabels",
    "TermsGate.accept",
    "TermsGate.state"
  ]
} as const;
