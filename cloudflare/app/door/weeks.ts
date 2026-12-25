/** A week built, opened, compared with setup and started over; and Roots. */
import { refusalFromServer, thrown } from "./errors.ts";
import { daysFrom, glimpse, notesFrom, weekInputs } from "./translate.ts";
import { DRAFT, draftOf } from "./here.ts";
import type { Door, Sent } from "./calls.ts";
import type { Here } from "./here.ts";

// ScheduleDaySaves.CHANGED_SINCE; and GeneratedSetupChanges.sentence for a change it can't name.
const CHANGED_SINCE =
  "Someone else changed this schedule since you opened it. Open it again to see their changes, then make yours.";
const SETUP_CHANGED =
  "Setup changed since you opened this week. Open it again to see the changes.";
/** What a build may do here: the others keep the week as a version first, which nothing here can. */
const BUILDS = new Set(["Generate", "FillOpen"]);
export const weeks = ({ camp, setup, opened, ofSchedule }: Here): Door => ({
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
  // Nothing here can make a Manual Build draft, another week or an accepted line yet: true, not made up.
  "ManualBuildController.getDraft": () => Promise.resolve(null),
  "WeekApplyController.getWeekSources": () => Promise.resolve([]),
  "ManualBuildController.getWeekSources": () => Promise.resolve([]),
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
});
