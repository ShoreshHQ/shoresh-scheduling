/**
 * Cells changed by hand, locked and unlocked; and an activity added from a cell, or taken off again.
 * What a change makes of a week is the camp's own shared rule (screens/records/edited.ts), and what is
 * locked stays by the core's one lock gate. Here: what a screen sends, and what it is told.
 */
import { sayDay } from "../../../screens/setup/day-words.ts";
import { savedByHand, setupNameIn } from "../../../screens/records/edited.ts";
import type { DoneUnshown, Failure } from "../../../screens/records/failure.ts";
import type { MarkFound } from "../../../screens/records/records.ts";
import { namedApart } from "../../../screens/week/names.ts";
import {
  addActivity,
  removeAdded,
  type Added
} from "./week/added-activities.ts";
import type { Sent } from "./shared/calls.ts";
import type { Family } from "./door.ts";
import { draftToEdit, keptSchedules, type Draft } from "./shared/drafts.ts";
import {
  CHANGED_SINCE,
  changedFromServer,
  type FromServer,
  refusalFromServer,
  refuseTheRest,
  shownAfter,
  thrown,
  UNREADABLE
} from "./shared/errors.ts";
import type { Here, Row, Week } from "./shared/here.ts";
import { openSchedule } from "./published/open-schedule.ts";
import { seenBy } from "./published/restore.ts";
import { rainAfter, rainRow } from "./shared/rain-marks.ts";
import { editOf, editSent, type EditSent } from "./week/runs-sent.ts";
import { scheduleRowOf } from "./shared/version-rows.ts";
import { isWeekOf } from "./shared/whole-week.ts";
import { inSentence } from "./shared/words.ts";

const LOCKS = new Map<unknown, boolean>([
  ["Lock", true],
  ["Unlock", false]
]);

/** Whether a refusal is about a cell the lock gate keeps. */
export const isKeptCell = (says: string): boolean =>
  says === "cellLocked" || says === "cellByHand";

/**
 * "Locked: Bunk 1 (Juniors) · Monday · Period 2", or that a build would change a cell changed by hand
 * (LockedCellWords)
 */
export async function lockedWords(
  { setup }: Pick<Here, "setup">,
  week: Week,
  at: Readonly<Record<string, string | undefined>>
): Promise<string> {
  const day = namedApart(week).schedule.days.find(
    ({ date }) => date === at["day"]
  );
  const group = day?.groups.find(({ id }) => id === at["group"])?.name ?? "";
  const block =
    day?.blocks.find(({ id }) => id === at["timeBlock"])?.name ?? "";
  const cell = `${group} · ${sayDay(await setup(week.week.id), at["day"] ?? "")} · ${block}`;
  return at["says"] === "cellByHand"
    ? `Changed by hand: ${cell}. Reload the page and try again.`
    : `Locked: ${cell}`;
}

/** Why a change by hand wasn't made, as Apex says it. */
async function refusal(
  here: Here,
  week: Week,
  failure: Failure
): Promise<FromServer> {
  if (failure.kind !== "refused") {
    return thrown(failure);
  }
  const { says, field = "" } = failure.problem;
  if (says === "cellLocked") {
    return refusalFromServer(await lockedWords(here, week, failure.problem));
  }
  if (says === "notSetUp") {
    // What Apex names: a special event, an elective set, or (the rest) an activity.
    const term =
      { S: "SpecialEvent", E: "ElectiveSet" }[failure.problem["kind"] ?? ""] ??
      "Activity";
    return refusalFromServer(
      `That ${inSentence(week, term)} was not found. It may have been deleted.`
    );
  }
  if (field.endsWith(".date")) {
    return refusalFromServer(
      "That day is not in this schedule. Reload the page."
    );
  }
  return refusalFromServer(
    field.endsWith(".before[0]")
      ? "That change would cut into the cell next to it. Reload the page and try again."
      : UNREADABLE,
    [says, field].join(" ")
  );
}

/** What a hand edit did, known without reading the week: whether it was made, and at what revision. */
const did = ({
  isMade,
  revision,
  marksFound = []
}: {
  readonly isMade: boolean;
  readonly revision?: string;
  readonly marksFound?: readonly MarkFound[];
}): Row => ({
  conflicts: isMade ? [] : [0],
  marksFound: marksFound.map(({ date, group, timeBlock, mark }) => ({
    dateValue: date,
    groupId: group,
    blockId: timeBlock,
    mark
  })),
  revision: revision ?? null
});

/** The same with the week, as the week editor is told. */
const withWeek = async (
  here: Here,
  scheduleId: string,
  done: Row
): Promise<Row> => ({
  ...done,
  schedule: await openSchedule(here, scheduleId)
});

const readEdit = (edits: unknown): EditSent => {
  const edit = editSent(edits);
  if (edit === null) {
    throw refusalFromServer(UNREADABLE);
  }
  return edit;
};

async function saveGenerated(
  here: Here,
  sent: Sent
): Promise<Row | DoneUnshown> {
  refuseTheRest(sent, ["request"]);
  const asked = (sent["request"] ?? {}) as Sent;
  // The engine's notes: the records take out the reasons of the cells an edit changes themselves.
  refuseTheRest(asked, ["scheduleId", "edits", "revision", "engineNotes"]);
  const { runs, rain } = readEdit(asked["edits"]);
  const { id, week } = await draftToEdit(
    here,
    asked["scheduleId"],
    "Generated"
  );
  const seen = seenBy(week, asked["revision"]);
  const { days } = week.schedule;
  const marks = rainAfter(rain, week.rain, days);
  const beside = marks === null ? [] : [rainRow(id, marks)];
  if (runs.length === 0 && marks !== null) {
    // A rainy day with nothing to switch, only marks to leave.
    const which = {
      season: week.season.id,
      program: week.program.id,
      week: week.week.id
    };
    const kept = await here.camp.records.replace(which, (now) =>
      isWeekOf(seen, now) ? { week: now, beside } : null
    );
    // Not kept: nothing was done, so a failed read is not said as done.
    return kept === null
      ? withWeek(here, id, did({ isMade: false, revision: seen }))
      : shownAfter(undefined, () =>
          withWeek(here, id, did({ isMade: true, revision: kept }))
        );
  }
  const edit = editOf(runs, { ...week, seen }, { days, hasLocks: true });
  const answer =
    "failure" in edit
      ? edit
      : await here.camp.records.save(edit.answer, beside);
  if (!("failure" in answer)) {
    const { seen: next, marksFound } = answer.answer;
    return shownAfter(undefined, () =>
      withWeek(here, id, did({ isMade: true, revision: next, marksFound }))
    );
  }
  const { failure } = answer;
  if (failure.kind === "changedSince") {
    return withWeek(here, id, did({ isMade: false, revision: seen }));
  }
  throw await refusal(here, week, failure);
}

/** Manual Build's draft is a schedule kept here, with no locks to stand in the way (LOCK-4.8). */
async function saveManual(here: Here, sent: Sent): Promise<Row | DoneUnshown> {
  refuseTheRest(sent, ["scheduleId", "edits"]);
  const { runs, rain } = readEdit(sent["edits"]);
  const { id, week } = await draftToEdit(here, sent["scheduleId"], "Manual");
  // Read and kept with nothing waited for between them, so no other save comes in the middle.
  const now = keptSchedules(here).find((one) => one.id === id);
  if (now === undefined) {
    throw changedFromServer();
  }
  const marks = rainAfter(rain, week.rain, now.days);
  const edit = editOf(runs, week, { days: now.days, hasLocks: false });
  const made =
    // A rainy day with nothing to switch, only marks to leave.
    runs.length === 0 && marks !== null
      ? { days: now.days }
      : "failure" in edit
        ? edit
        : savedByHand(
            {
              days: now.days,
              // Any but none: a manual week is there to change from its start.
              option: 1,
              notes: null,
              setup: "",
              revision: String(now.revision),
              setupName: setupNameIn(week, week.specialEvents)
            },
            edit.answer
          );
  if ("failure" in made) {
    if (made.failure.kind === "changedSince") {
      return withWeek(here, id, did({ isMade: false }));
    }
    throw await refusal(here, week, made.failure);
  }
  if (made.days !== now.days || marks !== null) {
    here.camp.keep([
      scheduleRowOf({
        ...now,
        days: made.days.map((day) => ({ ...day, locks: [] })),
        revision: now.revision + 1
      }),
      ...(marks === null ? [] : [rainRow(id, marks)])
    ]);
  }
  return shownAfter(undefined, () => withWeek(here, id, did({ isMade: true })));
}

/** One Lock or Unlock, of a cell, a day, a group's week or a group's day: a screen sends one at a time. */
async function setLocks(here: Here, sent: Sent): Promise<Row | DoneUnshown> {
  refuseTheRest(sent, ["scheduleId", "changes", "revision"]);
  const [change, ...more] = (sent["changes"] ?? []) as Sent[];
  const lock = LOCKS.get(change?.["action"]);
  if (change === undefined || lock === undefined || more.length > 0) {
    throw refusalFromServer(UNREADABLE);
  }
  refuseTheRest(change, ["action", "dateValue", "groupId", "blockId"]);
  const { id, week }: Draft = await draftToEdit(
    here,
    sent["scheduleId"],
    "Generated"
  );
  const named = (field: string): string | null => {
    const value = change[field];
    return typeof value === "string" && value !== "" ? value : null;
  };
  const answer = await here.camp.records.save({
    what: "locks",
    season: week.season.id,
    program: week.program.id,
    week: week.week.id,
    seen: seenBy(week, sent["revision"]),
    lock,
    date: named("dateValue"),
    group: named("groupId"),
    timeBlock: named("blockId")
  });
  if ("failure" in answer) {
    if (answer.failure.kind === "changedSince") {
      return { conflict: true, message: CHANGED_SINCE };
    }
    throw await refusal(here, week, answer.failure);
  }
  const done = { conflict: false, revision: answer.answer.seen };
  return shownAfter(undefined, () => withWeek(here, id, done));
}

export const handEdits = (here: Here): Family => {
  const added: Added = new Map();
  return {
    answers: {
      "GeneratedScheduleController.saveSlots": (sent) =>
        saveGenerated(here, sent),
      "ManualBuildController.saveSlots": (sent) => saveManual(here, sent),
      "GeneratedScheduleController.setLocks": (sent) => setLocks(here, sent),
      "GeneratedScheduleController.addActivity": (sent) =>
        addActivity(here, "Generated", sent, added),
      "ManualBuildController.addActivity": (sent) =>
        addActivity(here, "Manual", sent, added),
      "AddedActivityController.removeFromGenerated": (sent) =>
        removeAdded(here, "Generated", sent, added),
      "AddedActivityController.removeFromManualBuild": (sent) =>
        removeAdded(here, "Manual", sent, added)
    }
  };
};
