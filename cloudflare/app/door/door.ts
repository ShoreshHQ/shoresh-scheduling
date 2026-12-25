/**
 * The door: what answers today's Apex calls on this page, over the camp this tab holds. A call that
 * isn't here is refused by name (calls.ts), never answered with something made up.
 */
import { OBJECT } from "c/schema";
import type { OpenedWeek } from "../../../screens/records/records.ts";
import type { Door } from "./calls.ts";
import type { CampInTab } from "./camp.ts";
import { refusalFromServer, thrown } from "./errors.ts";
import {
  CAMP,
  daysFrom,
  glimpse,
  notesFrom,
  seasonRow,
  seasonSetup,
  weekInputs
} from "./translate.ts";
import { labelsOf } from "./words.ts";

type Sent = Readonly<Record<string, unknown>>;

/** The week's one schedule, once it is built. */
const DRAFT = "generated-draft";
const draftOf = (week: OpenedWeek): string | null =>
  week.schedule.option === null ? null : DRAFT;

// ScheduleDaySaves.CHANGED_SINCE; and GeneratedSetupChanges.sentence for a change it can't name.
const CHANGED_SINCE =
  "Someone else changed this schedule since you opened it. Open it again to see their changes, then make yours.";
const SETUP_CHANGED =
  "Setup changed since you opened this week. Open it again to see the changes.";
/** What a build may do here: the others keep the week as a version first, which nothing here can. */
const BUILDS = new Set(["Generate", "FillOpen"]);
const LONGEST_NAME = 80;

const textOr = (value: unknown, or: string): string =>
  typeof value === "string" ? value : or;

export function doorOver(camp: CampInTab): Door {
  const setup = async (): ReturnType<CampInTab["setup"]> => {
    try {
      return await camp.setup();
    } catch {
      throw thrown({ kind: "noAnswer" });
    }
  };

  /** A week by its program and week, or this camp's own when none are named. */
  const opened = async (
    program?: unknown,
    week?: unknown
  ): Promise<OpenedWeek> => {
    const here = await setup();
    const read = await camp.records.read({
      what: "week",
      season: here.season.id,
      program: textOr(program, here.program.id),
      week: textOr(week, here.week.id)
    });
    if ("failure" in read) {
      throw thrown(read.failure);
    }
    return read.answer;
  };

  const ofSchedule = async (scheduleId: unknown): Promise<OpenedWeek> => {
    const week = await opened();
    if (draftOf(week) !== scheduleId) {
      throw refusalFromServer("That schedule wasn't found. Reload the page.");
    }
    return week;
  };

  return {
    // The trial has no terms to accept (Greg's to settle): the page opens.
    "TermsGate.state": () =>
      Promise.resolve({ version: "", accepted: true, mayAccept: false }),
    "SeasonSetupController.getCamps": async () => [
      { Id: CAMP, Name: (await setup()).season.name }
    ],
    "SeasonSetupController.getSeasons": async () => [seasonRow(await setup())],
    "SeasonSetupController.getLabels": async () => labelsOf(await setup()),
    "SeasonSetupController.getSeasonSetupInCamp": async () => {
      const week = await opened();
      return seasonSetup(week, draftOf(week), labelsOf(week));
    },

    "RootsController.getTable": async () => {
      const week = await opened();
      const built = draftOf(week) !== null;
      const today = new Date();
      const iso = (ahead: number): string => {
        const at = new Date(
          today.getFullYear(),
          today.getMonth(),
          today.getDate() + ahead
        );
        return `${String(at.getFullYear())}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
      };
      const { id, startDate, endDate } = week.week;
      const underWay = startDate <= iso(0) && iso(0) <= endDate;
      const coming = iso(0) < startDate && startDate <= iso(7);
      return {
        thisWeekId: underWay ? id : null,
        shownWeekId: id,
        builtWeekIds: built ? [id] : [],
        soonWeekIds: underWay || coming ? [id] : [],
        generated: built ? glimpse(week.schedule.days[0]) : null,
        manual: null,
        seats: [],
        shortSeats: [],
        latestVersion: null,
        noted: []
      };
    },

    "SetupTablesController.saveRow": async ({ record, seen }: Sent) => {
      const wanted = (record ?? {}) as Sent;
      const was = (seen ?? {}) as Sent;
      const { sobjectType, Id: id, ...fields } = wanted;
      const only = Object.keys(fields);
      if (
        sobjectType !== OBJECT["Group"] ||
        typeof id !== "string" ||
        only.length !== 1 ||
        only[0] !== "Name"
      ) {
        console.error("Not saved here yet:", sobjectType, only);
        throw refusalFromServer("This copy can only change a group's name.");
      }
      const group = (await setup()).groups.find((one) => one.id === id);
      if (group === undefined) {
        throw refusalFromServer("That was removed. Reload the page.");
      }
      const name = textOr(fields["Name"], "").trim();
      if (name === "") {
        throw refusalFromServer(
          "Something required is blank. Fill it in and save again."
        );
      }
      if (name.length > LONGEST_NAME) {
        throw refusalFromServer(
          "Something typed is too long. Shorten it and save again."
        );
      }
      // Compare and set, as RowSaves does: someone else's name is never written over unseen.
      if (was["Name"] !== group.name && name !== group.name) {
        return {
          id: null,
          changed: ["Name"],
          theirs: { Id: id, Name: group.name }
        };
      }
      try {
        camp.renameGroup(id, name);
      } catch {
        throw refusalFromServer(
          "This browser didn't keep it. A private window may keep nothing."
        );
      }
      return { id, changed: [] };
    },

    "GeneratedScheduleController.getInputs": async ({ programId, weekId }) => {
      const week = await opened(programId, weekId);
      return weekInputs(week, draftOf(week));
    },
    "GeneratedScheduleController.saveWeek": async ({ request }: Sent) => {
      const asked = request as Sent;
      if (!BUILDS.has(String(asked["action"]))) {
        throw refusalFromServer(
          "This copy can't keep versions yet, so it doesn't replace a built week."
        );
      }
      const { season } = await setup();
      const notes = notesFrom(asked["engineNotes"]);
      const answer = await camp.records.save({
        what: "builtWeek",
        season: season.id,
        program: String(asked["programId"]),
        week: String(asked["weekId"]),
        seen: String(asked["revision"]),
        option: Number(asked["option"]),
        days: daysFrom(asked["days"]),
        notes
      });
      if ("failure" in answer) {
        if (answer.failure.kind === "changedSince") {
          return {
            conflict: true,
            message:
              answer.failure.problem.says === "setupChangedSince"
                ? SETUP_CHANGED
                : CHANGED_SINCE,
            locks: []
          };
        }
        throw thrown(answer.failure);
      }
      const { schedule } = await opened();
      return {
        conflict: false,
        scheduleId: DRAFT,
        revision: answer.answer.seen,
        versionId: null,
        locks: schedule.days.flatMap((day) =>
          day.locks.flatMap((row, g) =>
            row.split(",").flatMap((lock, b) =>
              lock === "1"
                ? [
                    {
                      dateValue: day.date,
                      groupId: day.groups[g]?.id,
                      blockId: day.blocks[b]?.id
                    }
                  ]
                : []
            )
          )
        ),
        published: null,
        engineNotes: notes === null ? null : JSON.stringify(notes)
      };
    },

    // Nothing here can make a version, a Manual Build draft, another week or an accepted line, so
    // there are none: true, not made up. And no package is installed.
    "SchedulesController.getVersions": () => Promise.resolve([]),
    "SchedulesController.getSavedSchedules": () => Promise.resolve([]),
    "ManualBuildController.getDraft": () => Promise.resolve(null),
    "WeekApplyController.getWeekSources": () => Promise.resolve([]),
    "ManualBuildController.getWeekSources": () => Promise.resolve([]),
    "AppVersion.installedVersion": () => Promise.resolve(null),
    // A support code's detail isn't kept: the console has it (c/errors says so).
    "ErrorCodes.keepFromScreen": () => Promise.resolve(false),
    "SeasonSetupController.campWordsBlockedReason": () =>
      Promise.resolve("This copy can't change the camp's words yet."),
    "WeekAccepts.accepted": () => Promise.resolve("[]"),
    /**
     * Only a group's name can change here, and a week says names as they are now, so a week can't
     * differ from setup. The rest of the comparison (SetupMatch, about 2,000 lines) isn't here.
     */
    "SetupMatchController.getSetupChanges": async ({ scheduleId }) => {
      const week = await ofSchedule(scheduleId);
      const off = (kind: "activity" | "group"): string[] =>
        week.weekExceptions.flatMap((one) => one[kind] ?? []);
      return {
        changes: [],
        dots: [],
        revisions: week.seen,
        closedActivityIds: off("activity"),
        awayGroupIds: off("group"),
        problem: null
      };
    }
  };
}
