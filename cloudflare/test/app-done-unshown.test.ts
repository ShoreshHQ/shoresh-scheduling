/**
 * CORE-6.25 at the door (app/door): every call the door answers is named here, by what it does about a
 * save it kept and then couldn't read back. One not named fails. The two lists that read back are asked
 * with every read of the camp failing from the first write on.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { RowChange } from "../../screens/records/setup.ts";
import { campWithTimes } from "../app/camps.ts";
import type { Door } from "../app/door/shared/calls.ts";
import type { CampInTab } from "../app/door/shared/camp.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  hereIn,
  OPEN_SEASON,
  tab,
  withElectivesOpen
} from "./app-doors.ts";
import { answerTo, generated, replyTo } from "./engine.ts";
import { seatsOnThePage, todaysSeats } from "./todays-seats.ts";

const CAMP = withElectivesOpen(campWithTimes("medium"));
const SEASON = CAMP.season.id;
const RUN = "run-a0K5g00000Chug1";
const WEEK = { programId: "p2", weekId: "w2" };
const BUILT = "generated-p2-w2";
const MANUAL = "manual-p2-w2";
const MONDAY = "2026-07-06";

type Any = Readonly<Record<string, unknown>>;
const call = async (name: string, sent: object): Promise<Any> =>
  (await ask(name, sent)) as Any;

let camp: CampInTab;
beforeEach(() => {
  camp = campInThisTab(fileOf(CAMP), tab());
  answerWith(doorOver(camp));
});

/** This camp, every read of it failing once anything more was kept. */
function readsFailingOnceKept(): CampInTab {
  const at = camp.saves();
  const gate =
    <A extends unknown[], R>(read: (...sent: A) => Promise<R>) =>
    (...sent: A): Promise<R> =>
      camp.saves() === at
        ? read(...sent)
        : Promise.reject(new Error("The read failed."));
  const { kept } = camp;
  return {
    ...camp,
    kept: (kind) => {
      if (camp.saves() !== at) {
        throw new Error("The read failed.");
      }
      return kept(kind);
    },
    setup: gate(camp.setup),
    seasons: gate(camp.seasons),
    campWords: gate(camp.campWords),
    weeks: gate(camp.weeks),
    asSetUp: gate(camp.asSetUp),
    askCore: gate(camp.askCore),
    askCoreRaw: gate(camp.askCoreRaw),
    records: { ...camp.records, read: gate(camp.records.read) }
  };
}

const build = async (): Promise<void> => {
  const week = await hereIn(camp).opened("p2", "w2");
  const saved = await camp.records.save({
    ...generated(week, 1),
    season: SEASON
  });
  assert.ok("answer" in saved);
};
const change = (row: object): Promise<unknown> =>
  camp.changeSetup(() => ({ rows: [row as RowChange] }), { of: OPEN_SEASON });
const openRun = (): Promise<Any> =>
  call("ElectiveSeatsController.openRun", { runId: RUN });
const assignment = async (): Promise<object> => {
  await build();
  const today = await todaysSeats();
  const view = (await openRun()) as never;
  const planned = answerTo(
    JSON.stringify({ call: "assignSeats", input: today.inputOf(view) })
  ) as object;
  return { request: JSON.stringify(today.requestOf(view, planned)) };
};
const assigned = async (): Promise<Any> =>
  call("ElectiveSeatsController.assignSeats", await assignment());
const finalizing = async (): Promise<object> => {
  const view = await assigned();
  return { runId: RUN, revision: view["revision"] };
};
const finalized = async (): Promise<void> => {
  await call("ElectiveSeatsController.finalizeRun", await finalizing());
};

const blankWeek = (): Promise<Any> =>
  call("ManualBuildController.startBlankWeek", WEEK);
/** Swim by hand, the first group's Monday at the first time block. */
const swim = (after = "A:a0", before = ""): object => ({
  day: MONDAY,
  groupId: "g00",
  firstBlockId: "b0",
  blockIds: ["b0"],
  before: [before],
  after: [after]
});
const buildScreen = async (): Promise<Any> => {
  await build();
  return call("GeneratedScheduleController.getInputs", WEEK);
};
const item = async (term: "SpecialDay" | "SpecialEvent"): Promise<string> =>
  String(
    (
      await call("SetupTablesController.saveRow", {
        record: {
          sobjectType: `${term}__c`,
          Season__c: "season",
          Name: "Sports Day"
        }
      })
    )["id"]
  );
const frame = (itemId: string, revision: unknown, how: object): Promise<Any> =>
  call("SpecialScheduleController.changeFrame", {
    itemId,
    revision,
    change: how
  });
const MORNING = { name: "", startTime: "09:00", endTime: "09:45" };

/** What a case does first; it answers what is then sent, with the reads failing. */
type Setup = () => Promise<object>;

/** Written, read back, and said as done when that read fails: its screen takes that answer. */
const SAYS_DONE: Readonly<Record<string, Setup>> = {
  "ElectiveSeatsController.assignSeats": assignment,
  "ElectiveSeatsController.changeSeat": async () => {
    const view = await assigned();
    const [seat] = view["seats"] as Record<string, string>[];
    assert.ok(seat);
    return {
      request: JSON.stringify({
        runId: RUN,
        revision: view["revision"],
        camperId: seat["camperId"],
        day: seat["day"],
        blockId: seat["blockId"],
        locked: true
      })
    };
  },
  "ElectiveSeatsController.finalizeRun": finalizing,
  "ElectiveSeatsController.startNewVersion": async () => {
    await finalized();
    return { runId: RUN };
  },
  "ElectiveSeatsController.clearElectives": async () => {
    await finalized();
    const { stamp } = await call("ElectiveSeatsController.clearPicture", {
      seasonId: SEASON
    });
    return {
      request: JSON.stringify({ seasonId: SEASON, weekId: null, stamp })
    };
  }
};

/** Unshown: its screen can't take that answer yet, so the failed read is still passed on. Only shrinks. */
const CANT_YET: Readonly<Record<string, readonly [string, Setup]>> = {
  "GeneratedScheduleController.saveWeek": [
    "generatedSchedule tells a refused build as not saved.",
    async () => {
      const inputs = (await call(
        "GeneratedScheduleController.getInputs",
        WEEK
      )) as Record<string, unknown>;
      return {
        request: {
          ...WEEK,
          scheduleId: null,
          revision: inputs["revision"],
          action: "Generate",
          option: 1,
          days: inputs["days"],
          engineNotes: null
        }
      };
    }
  ],
  "GeneratedScheduleController.saveSlots": [
    "generatedSchedule's save queue would send the change again.",
    async () => {
      const { revision, days } = await buildScreen();
      const [day] = days as {
        items: { kind: string; id: string | null; name: string }[];
        rows: string[];
      }[];
      const first = day?.items[Number(day.rows[0]?.split(",")[0]) - 1];
      const before = first ? `${first.kind}:${first.id ?? first.name}` : "";
      const after = before === "A:a0" ? "A:a1" : "A:a0";
      return {
        request: {
          scheduleId: BUILT,
          revision,
          edits: [{ runs: [{ ...swim(after, before), locksBefore: [""] }] }],
          engineNotes: null
        }
      };
    }
  ],
  "ManualBuildController.saveSlots": [
    "generatedSchedule's save queue would send the change again.",
    async () => {
      await blankWeek();
      return {
        scheduleId: MANUAL,
        edits: [{ runs: [swim()] }]
      };
    }
  ],
  "GeneratedScheduleController.setLocks": [
    "generatedSchedule tells it as not locked.",
    async () => {
      const { revision } = await buildScreen();
      return {
        scheduleId: BUILT,
        changes: [{ action: "Lock", dateValue: MONDAY, groupId: "g00" }],
        revision
      };
    }
  ],
  "GeneratedScheduleController.addActivity": [
    "generatedSchedule tells it as not added.",
    async () => {
      await buildScreen();
      return {
        scheduleId: BUILT,
        name: "Zoo trip"
      };
    }
  ],
  "ManualBuildController.addActivity": [
    "generatedSchedule tells it as not added.",
    async () => {
      await blankWeek();
      return {
        scheduleId: MANUAL,
        name: "Zoo trip"
      };
    }
  ],
  "ManualBuildController.startBlankWeek": [
    "Manual Build's start tells it as not started.",
    () => Promise.resolve(WEEK)
  ],
  "ManualBuildController.startFromWeek": [
    "Manual Build's start tells it as not started.",
    async () => {
      await blankWeek();
      const { weeks } = await camp.setup(SEASON);
      await change({
        do: "add",
        kind: "weeks",
        row: {
          ...weeks.find(({ id }) => id === "w2"),
          id: "w3",
          name: "Week 2",
          startDate: "2026-07-13",
          endDate: "2026-07-17",
          sortOrder: 2
        }
      });
      return {
        programId: "p2",
        weekId: "w3",
        sourceId: MANUAL
      };
    }
  ],
  "ManualBuildController.restoreVersion": [
    "generatedSchedule tells it as not restored.",
    async () => {
      await blankWeek();
      const versionId = await ask("ManualBuildController.saveVersion", {
        scheduleId: MANUAL,
        name: "Before"
      });
      const { schedule } = await call("ManualBuildController.getDraft", WEEK);
      return {
        scheduleId: MANUAL,
        versionId,
        seenRevisions: (schedule as Any)["revisions"]
      };
    }
  ],
  "SetupMatchController.updateToMatchSetup": [
    "generatedSchedule tells it as not updated.",
    async () => {
      await blankWeek();
      await call("ManualBuildController.saveSlots", {
        scheduleId: MANUAL,
        edits: [{ runs: [swim()] }]
      });
      await change({
        do: "add",
        kind: "weekExceptions",
        row: {
          id: "we-closed",
          week: "w2",
          activity: "a0",
          location: null,
          group: null,
          fixedActivity: null,
          recurringActivity: null
        }
      });
      const { changes, revisions } = await call(
        "SetupMatchController.getSetupChanges",
        { scheduleId: MANUAL }
      );
      return {
        scheduleId: MANUAL,
        ask: {
          keys: (changes as { key: string }[]).map(({ key }) => key),
          seenRevisions: revisions,
          versionKept: false
        }
      };
    }
  ],
  "SpecialScheduleController.changeFrame": [
    "specialSchedule tells it as not saved.",
    async () => {
      const itemId = await item("SpecialEvent");
      return {
        itemId,
        revision: null,
        change: { action: "addBlock", ...MORNING }
      };
    }
  ],
  "SpecialScheduleController.saveCells": [
    "specialSchedule would send the cells again.",
    async () => {
      const itemId = await item("SpecialDay");
      const { revision } = await call("SpecialScheduleController.openPlan", {
        itemId
      });
      const plan = await frame(itemId, revision, {
        action: "addBlock",
        ...MORNING
      });
      const [day] = (plan["schedule"] as Any)["days"] as {
        blocks: { id: string }[];
        groups: { id: string }[];
      }[];
      return {
        itemId,
        edits: [
          {
            runs: [
              {
                groupId: day?.groups[0]?.id,
                blockIds: [day?.blocks[0]?.id],
                before: [""],
                after: ["A:a0"]
              }
            ]
          }
        ]
      };
    }
  ],
  "SpecialScheduleController.addActivity": [
    "specialSchedule tells it as not added.",
    async () => {
      const itemId = await item("SpecialEvent");
      return {
        itemId,
        name: "Zoo trip"
      };
    }
  ],
  "SpecialScheduleController.importPlan": [
    "specialSchedule tells it as not imported.",
    async () => {
      const itemId = await item("SpecialEvent");
      return {
        itemId,
        revision: null,
        imported: {
          blocks: [MORNING],
          columns: [{ name: "1st Grade", cells: ["Swim"] }]
        }
      };
    }
  ],
  "SetupTablesController.saveRow": [
    "campSetup tells it as not saved and keeps it to send.",
    async () => {
      await call("SetupTablesController.saveRow", {
        record: {
          sobjectType: "RecurringActivity__c",
          Id: "rec1",
          Friday__c: false,
          Thursday__c: true
        },
        seen: { Friday__c: true, Thursday__c: false }
      });
      return {
        record: { sobjectType: "Program__c", Id: "p2", Friday__c: false },
        seen: { Friday__c: true }
      };
    }
  ],
  "SeasonSetupController.saveCampLabels": [
    "campLabels tells it as not saved.",
    () =>
      Promise.resolve({
        campId: "camp",
        labels: [
          {
            term: "Group",
            singular: "Cabin",
            plural: "Cabins",
            seen: "Bunk / Bunks"
          }
        ]
      })
  ],
  "GeneratedScheduleController.publish": [
    "generatedSchedule tells it as not published.",
    async () => {
      await build();
      const { revisions } = await call(
        "GeneratedScheduleController.previewPublish",
        {
          scheduleId: BUILT
        }
      );
      return {
        scheduleId: BUILT,
        seenRevisions: revisions,
        seenPublishedId: null
      };
    }
  ],
  "ManualBuildController.publish": [
    "generatedSchedule tells it as not published.",
    async () => {
      await blankWeek();
      await call("ManualBuildController.saveSlots", {
        scheduleId: MANUAL,
        edits: [{ runs: [swim()] }]
      });
      const { revisions } = await call("ManualBuildController.previewPublish", {
        scheduleId: MANUAL
      });
      return {
        scheduleId: MANUAL,
        seenRevisions: revisions,
        seenPublishedId: null
      };
    }
  ]
};

/** Keeps nothing (by reading each one, not asked here). */
const READS_ONLY = [
  "AppVersion.installedVersion",
  "ChoicesImportController.checkChoices",
  "ChoicesImportController.choicesSetup",
  "ElectiveSeatsController.clearPicture",
  "ElectiveSeatsController.openRun",
  "ElectiveSeatsController.runDownload",
  "ElectiveSeatsController.seatsSetup",
  "GeneratedScheduleController.getInputs",
  "GeneratedScheduleController.previewPublish",
  "ImportController.getAnswers",
  "ImportController.getImported",
  "ImportController.getLastYearToReview",
  "ImportController.getOpenFiles",
  "ImportController.getSetupToReview",
  "LearnedController.getLearned",
  "LearnedController.getLearnedHistory",
  "LinkedChoicesController.linkedChoicePlaces",
  "ManualBuildController.getDraft",
  "ManualBuildController.getWeekSources",
  "ManualBuildController.previewPublish",
  "RootsController.getTable",
  "RunsInController.placedInWeeks",
  "SchedulesController.getSavedSchedules",
  "SchedulesController.getVersions",
  "SchedulesController.openSchedule",
  "SeasonSetupController.campWordsBlockedReason",
  "SeasonSetupController.deletePreview",
  "SeasonSetupController.getCamps",
  "SeasonSetupController.getLabels",
  "SeasonSetupController.getSeasonSetupInCamp",
  "SeasonSetupController.getSeasons",
  "SeasonSetupController.previewCopy",
  "SetupMatchController.getSetupChanges",
  "SetupTablesController.groupPlacements",
  "SpecialScheduleController.openPlan",
  "TermsGate.state",
  "WeekAccepts.accepted",
  "WeekApplyController.getWeekSources",
  "WeekApplyController.previewApply"
];

/** Keeps, and reads nothing back that can fail (by reading each one, not asked here). */
const NOT_READ_BACK = [
  "ActivitiesController.saveActivityDetails",
  "ActivitiesController.saveWhenItRuns",
  "ActivitiesController.saveWhoLeadsIt",
  "AddedActivityController.removeFromGenerated",
  "AddedActivityController.removeFromManualBuild",
  "ChoicesImportController.bringInChoices",
  "ErrorCodes.keepFromScreen",
  "GeneratedScheduleController.deleteVersion",
  "GeneratedScheduleController.restoreVersion",
  "GeneratedScheduleController.restoreVersionAsNew",
  "GeneratedScheduleController.saveVersion",
  "GeneratedScheduleController.unpublish",
  "GeneratedUndoController.undoBuild",
  "ImportController.saveList",
  "ImportController.saveSetup",
  "ImportController.saveWorkbook",
  "ImportController.undoImport",
  "LearnedController.changeLearned",
  "LearnedController.changeLearnedIn",
  "LearnedController.forgetLearned",
  "LearnedController.forgetLearnedPattern",
  "LearnedController.restoreLearned",
  "LearnedController.undoChangeLearned",
  "LinkedChoicesController.saveLinkedChoice",
  "ManualBuildController.deleteVersion",
  "ManualBuildController.saveVersion",
  "ManualBuildController.unpublish",
  "RainyDayController.keepGeneratedWeek",
  "RainyDayController.keepManualWeek",
  "SchedulesController.renameSchedule",
  "SeasonArchive.archive",
  "SeasonArchive.bringBack",
  "SeasonSetupController.addWeeksFromSeasonDates",
  "SeasonSetupController.copySeason",
  "SeasonSetupController.deleteRecord",
  "SeasonSetupController.putWeeksBack",
  "SeasonSetupController.saveRecords",
  "SetupGuessesController.confirmGuess",
  "SetupTablesController.mergeLocations",
  "SpecialPlacingController.putOnDay",
  "SpecialPlacingController.setUpItem",
  "SpecialPlacingController.setUpNamed",
  "SpecialPlacingController.takeOffDay",
  "WeekAccepts.accept",
  "WeekApplyController.applyToWeek"
];

/** Asks with the reads failing, and answers how the call failed: it was kept by then. */
async function failed(
  name: string,
  setup: Setup,
  asPage: (door: Door) => Door = (door) => door
): Promise<unknown> {
  const sent = await setup();
  const before = camp.saves();
  answerWith(asPage(doorOver(readsFailingOnceKept())));
  const error: unknown = await ask(name, sent).then(
    () => assert.fail("it answered"),
    (why: unknown) => why
  );
  assert.notEqual(camp.saves(), before, "nothing was kept");
  return error;
}
const isSaidDone = (error: unknown): boolean =>
  (error as { doneUnshown?: boolean }).doneUnshown === true;

describe("CORE-6.25: every call of the door, by what it does when it can't read back its save", () => {
  it("CORE-6.25: each is named in one list, and only once", () => {
    assert.deepEqual(
      [
        ...Object.keys(SAYS_DONE),
        ...Object.keys(CANT_YET),
        ...READS_ONLY,
        ...NOT_READ_BACK
      ].sort(),
      Object.keys(doorOver(camp)).sort()
    );
  });
  for (const [name, setup] of Object.entries(SAYS_DONE)) {
    it(`CORE-6.25: said as done: ${name}`, async () => {
      const error = await failed(name, setup);
      assert.ok(isSaidDone(error), `refused: ${String(error)}`);
    });
  }
  // The page asks through one more door (app/page/open-app.ts), which adds to each run it is answered.
  for (const [name, setup] of Object.entries(SAYS_DONE)) {
    it(`CORE-6.25: said as done on the page: ${name}`, async () => {
      const { withLinkedGiven } = await seatsOnThePage();
      const error = await failed(name, setup, (door) =>
        withLinkedGiven(door, (request) => Promise.resolve(replyTo(request)))
      );
      assert.ok(isSaidDone(error), `refused: ${String(error)}`);
    });
  }
  it("CORE-6.25: the two lists of calls that don't say done are as long as named", () => {
    assert.equal(Object.keys(CANT_YET).length, 18);
    assert.equal(NOT_READ_BACK.length, 45);
  });
  for (const [name, [why, setup]] of Object.entries(CANT_YET)) {
    it(`CORE-6.25: unshown, ${name}: ${why}`, async () => {
      const error = await failed(name, setup);
      assert.ok(!isSaidDone(error), "its screen can't take this answer yet");
    });
  }
});
