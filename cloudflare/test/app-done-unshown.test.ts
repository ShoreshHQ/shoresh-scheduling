/**
 * CORE-6.25 at the door (app/door): every call that keeps something and then reads it back. When that
 * read fails, the call answers done, unshown: never a refusal, and never an answer that reads as not
 * done. Each is asked here with every read of the camp failing from its first write on.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { RowChange } from "../../screens/records/setup.ts";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/camp.ts";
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
import { answerTo, generated } from "./engine.ts";
import { todaysSeats } from "./todays-seats.ts";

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
  return {
    ...camp,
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

/** Asks with the reads failing: it was kept, and the answer says done, unshown. */
async function doneUnshown(name: string, sent: object): Promise<void> {
  const before = camp.saves();
  answerWith(doorOver(readsFailingOnceKept()));
  await assert.rejects(ask(name, sent), (error) => {
    assert.equal(
      (error as { doneUnshown?: boolean }).doneUnshown,
      true,
      `refused: ${JSON.stringify(error)} ${String(error)}`
    );
    return true;
  });
  assert.notEqual(camp.saves(), before, "nothing was kept");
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

describe("CORE-6.25: a save that was kept is never refused for a read after it", () => {
  it("CORE-6.25: Assign Seats", async () => {
    await doneUnshown(
      "ElectiveSeatsController.assignSeats",
      await assignment()
    );
  });
  it("CORE-6.25: a seat changed by hand", async () => {
    const view = await assigned();
    const [seat] = view["seats"] as Record<string, string>[];
    assert.ok(seat);
    await doneUnshown("ElectiveSeatsController.changeSeat", {
      request: JSON.stringify({
        runId: RUN,
        revision: view["revision"],
        camperId: seat["camperId"],
        day: seat["day"],
        blockId: seat["blockId"],
        locked: true
      })
    });
  });
  it("CORE-6.25: Finalize", async () => {
    await doneUnshown(
      "ElectiveSeatsController.finalizeRun",
      await finalizing()
    );
  });
  it("CORE-6.25: a new version", async () => {
    await finalized();
    await doneUnshown("ElectiveSeatsController.startNewVersion", {
      runId: RUN
    });
  });
  it("CORE-6.25: Clear", async () => {
    await finalized();
    const { stamp } = await call("ElectiveSeatsController.clearPicture", {
      seasonId: SEASON
    });
    await doneUnshown("ElectiveSeatsController.clearElectives", {
      request: JSON.stringify({ seasonId: SEASON, weekId: null, stamp })
    });
  });

  it("CORE-6.25: a week built", async () => {
    const inputs = (await call(
      "GeneratedScheduleController.getInputs",
      WEEK
    )) as Record<string, unknown>;
    await doneUnshown("GeneratedScheduleController.saveWeek", {
      request: {
        ...WEEK,
        scheduleId: null,
        revision: inputs["revision"],
        action: "Generate",
        option: 1,
        days: inputs["days"],
        engineNotes: null
      }
    });
  });
  it("CORE-6.25: cells changed by hand on Generated Schedule", async () => {
    const { revision, days } = await buildScreen();
    const [day] = days as {
      items: { kind: string; id: string | null; name: string }[];
      rows: string[];
    }[];
    const first = day?.items[Number(day.rows[0]?.split(",")[0]) - 1];
    const before = first ? `${first.kind}:${first.id ?? first.name}` : "";
    const after = before === "A:a0" ? "A:a1" : "A:a0";
    await doneUnshown("GeneratedScheduleController.saveSlots", {
      request: {
        scheduleId: BUILT,
        revision,
        edits: [{ runs: [{ ...swim(after, before), locksBefore: [""] }] }],
        engineNotes: null
      }
    });
  });
  it("CORE-6.25: cells changed by hand on Manual Build", async () => {
    await blankWeek();
    await doneUnshown("ManualBuildController.saveSlots", {
      scheduleId: MANUAL,
      edits: [{ runs: [swim()] }]
    });
  });
  it("CORE-6.25: a lock", async () => {
    const { revision } = await buildScreen();
    await doneUnshown("GeneratedScheduleController.setLocks", {
      scheduleId: BUILT,
      changes: [{ action: "Lock", dateValue: MONDAY, groupId: "g00" }],
      revision
    });
  });
  it("CORE-6.25: an activity added from a cell of Generated Schedule", async () => {
    await buildScreen();
    await doneUnshown("GeneratedScheduleController.addActivity", {
      scheduleId: BUILT,
      name: "Zoo trip"
    });
  });
  it("CORE-6.25: an activity added from a cell of Manual Build", async () => {
    await blankWeek();
    await doneUnshown("ManualBuildController.addActivity", {
      scheduleId: MANUAL,
      name: "Zoo trip"
    });
  });

  it("CORE-6.25: a blank week started", async () => {
    await doneUnshown("ManualBuildController.startBlankWeek", WEEK);
  });
  it("CORE-6.25: a week started from another", async () => {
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
    await doneUnshown("ManualBuildController.startFromWeek", {
      programId: "p2",
      weekId: "w3",
      sourceId: MANUAL
    });
  });
  it("CORE-6.25: a version restored on Manual Build", async () => {
    await blankWeek();
    const versionId = await ask("ManualBuildController.saveVersion", {
      scheduleId: MANUAL,
      name: "Before"
    });
    const { schedule } = await call("ManualBuildController.getDraft", WEEK);
    await doneUnshown("ManualBuildController.restoreVersion", {
      scheduleId: MANUAL,
      versionId,
      seenRevisions: (schedule as Any)["revisions"]
    });
  });
  it("CORE-6.25: Update to match setup", async () => {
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
    await doneUnshown("SetupMatchController.updateToMatchSetup", {
      scheduleId: MANUAL,
      ask: {
        keys: (changes as { key: string }[]).map(({ key }) => key),
        seenRevisions: revisions,
        versionKept: false
      }
    });
  });

  it("CORE-6.25: a special schedule's time blocks and columns", async () => {
    const itemId = await item("SpecialEvent");
    await doneUnshown("SpecialScheduleController.changeFrame", {
      itemId,
      revision: null,
      change: { action: "addBlock", ...MORNING }
    });
  });
  it("CORE-6.25: a special schedule's cells", async () => {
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
    await doneUnshown("SpecialScheduleController.saveCells", {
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
    });
  });
  it("CORE-6.25: an activity added to a special schedule", async () => {
    const itemId = await item("SpecialEvent");
    await doneUnshown("SpecialScheduleController.addActivity", {
      itemId,
      name: "Zoo trip"
    });
  });
  it("CORE-6.25: a special schedule imported", async () => {
    const itemId = await item("SpecialEvent");
    await doneUnshown("SpecialScheduleController.importPlan", {
      itemId,
      revision: null,
      imported: {
        blocks: [MORNING],
        columns: [{ name: "1st Grade", cells: ["Swim"] }]
      }
    });
  });

  it("CORE-6.25: a setup row whose weeks follow", async () => {
    await call("SetupTablesController.saveRow", {
      record: {
        sobjectType: "RecurringActivity__c",
        Id: "rec1",
        Friday__c: false,
        Thursday__c: true
      },
      seen: { Friday__c: true, Thursday__c: false }
    });
    await doneUnshown("SetupTablesController.saveRow", {
      record: { sobjectType: "Program__c", Id: "p2", Friday__c: false },
      seen: { Friday__c: true }
    });
  });
  it("CORE-6.25: the camp's words", async () => {
    await doneUnshown("SeasonSetupController.saveCampLabels", {
      campId: "camp",
      labels: [
        {
          term: "Group",
          singular: "Cabin",
          plural: "Cabins",
          seen: "Bunk / Bunks"
        }
      ]
    });
  });
});
