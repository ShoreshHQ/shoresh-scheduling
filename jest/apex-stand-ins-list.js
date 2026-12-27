// The Apex methods whose imports a test gets a plain stand-in for, without saying so in each test
// file (jest/apex-stand-ins.js registers them; jest/__tests__/apexStandIns.test.js checks each name is
// a real @AuraEnabled method). A suite that wants its own answers still writes its own
// jest.mock for the method, which wins. Keep each class's methods in alphabetical order.
module.exports = {
  ActivitiesController: [
    "saveActivityDetails",
    "saveWhenItRuns",
    "saveWhoLeadsIt"
  ],
  AddedActivityController: ["removeFromGenerated", "removeFromManualBuild"],
  ChoicesImportController: ["bringInChoices", "checkChoices", "choicesSetup"],
  ElectiveSeatsController: [
    "assignSeats",
    "changeSeat",
    "clearElectives",
    "clearPicture",
    "finalizeRun",
    "openRun",
    "runDownload",
    "seatsSetup",
    "startNewVersion"
  ],
  ErrorCodes: ["keepFromScreen"],
  GeneratedScheduleController: [
    "addActivity",
    "deleteVersion",
    "getInputs",
    "previewPublish",
    "publish",
    "restoreVersion",
    "restoreVersionAsNew",
    "saveSlots",
    "saveVersion",
    "saveWeek",
    "setLocks",
    "unpublish"
  ],
  GeneratedUndoController: ["undoBuild"],
  ImportController: [
    "getAnswers",
    "getImported",
    "getLastYearToReview",
    "getOpenFiles",
    "getSetupToReview",
    "saveList",
    "saveSetup",
    "saveWorkbook",
    "undoImport"
  ],
  LearnedController: [
    "changeLearned",
    "changeLearnedIn",
    "forgetLearned",
    "forgetLearnedPattern",
    "getLearned",
    "getLearnedHistory",
    "restoreLearned",
    "undoChangeLearned"
  ],
  LinkedChoicesController: ["linkedChoicePlaces", "saveLinkedChoice"],
  ManualBuildController: [
    "addActivity",
    "deleteVersion",
    "getDraft",
    "getWeekSources",
    "previewPublish",
    "publish",
    "restoreVersion",
    "saveSlots",
    "saveVersion",
    "startBlankWeek",
    "startFromWeek",
    "unpublish"
  ],
  RainyDayController: ["keepGeneratedWeek", "keepManualWeek"],
  RootsController: ["getTable"],
  RunsInController: ["placedInWeeks"],
  SchedulesController: [
    "getSavedSchedules",
    "getVersions",
    "openSchedule",
    "renameSchedule"
  ],
  SeasonArchive: ["archive", "bringBack"],
  SeasonSetupController: [
    "addWeeksFromSeasonDates",
    "campWordsBlockedReason",
    "copySeason",
    "deletePreview",
    "deleteRecord",
    "getCamps",
    "getLabels",
    "getSeasonSetupInCamp",
    "getSeasons",
    "previewCopy",
    "putWeeksBack",
    "saveCampLabels",
    "saveRecords"
  ],
  SetupGuessesController: ["confirmGuess"],
  SetupMatchController: ["getSetupChanges", "updateToMatchSetup"],
  SetupTablesController: ["groupPlacements", "mergeLocations", "saveRow"],
  SpecialPlacingController: [
    "putOnDay",
    "setUpItem",
    "setUpNamed",
    "takeOffDay"
  ],
  SpecialScheduleController: [
    "addActivity",
    "changeFrame",
    "importPlan",
    "openPlan",
    "saveCells"
  ],
  TermsGate: ["accept", "state"],
  WeekAccepts: ["accept", "accepted"],
  WeekApplyController: ["applyToWeek", "getWeekSources", "previewApply"]
};
