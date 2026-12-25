/** A week built, opened, compared with setup and started over; and Roots. */
import { refusalFromServer, refuseTheRest, thrown } from "./errors.ts";
import {
  daysFrom,
  glimpse,
  notesFrom,
  scheduleRow,
  weekInputs
} from "./translate.ts";
import { DRAFT, draftOf } from "./here.ts";
import {
  changedSince,
  changedSinceStart,
  setupNow,
  startedBefore,
  startedFrom,
  type SetupThen
} from "./since.ts";
import { inSentence } from "./words.ts";
import type { Sent } from "./calls.ts";
import type { Family } from "./door.ts";
import type { Here, Row, Week } from "./here.ts";

// ScheduleDaySaves.CHANGED_SINCE.
const CHANGED_SINCE =
  "Someone else changed this schedule since you opened it. Open it again to see their changes, then make yours.";
/** What a build may do here: the others keep the week as a version first, which nothing here can. */
const BUILDS = new Set(["Generate", "FillOpen"]);
/** All a build sends: with its days, the time blocks and groups they were started with. */
const REQUEST = [
  "programId",
  "weekId",
  "scheduleId",
  "revision",
  "action",
  "option",
  "days",
  "engineNotes"
];

/** Roots' own part: which weeks are built, and the start of this one. */
async function rootsPart(week: Week, schedules: Here["schedules"]) {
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
  const drafts = (await schedules()).filter(
    (one) => one.week === id && one.status === "Draft"
  );
  const firstDay = (origin: string): Row | null =>
    glimpse(drafts.find((one) => one.origin === origin)?.days[0]);
  return {
    thisWeekId: underWay ? id : null,
    shownWeekId: id,
    builtWeekIds: [
      ...new Set(
        (await schedules())
          .filter(({ status }) => status !== "Version")
          .map((one) => one.week)
      )
    ],
    soonWeekIds: underWay || coming ? [id] : [],
    generated: firstDay("Generated"),
    manual: firstDay("Manual")
  };
}

/** Undoes what went before a save that then wasn't kept, whichever way it wasn't. */
async function keptOr<T extends object>(
  undo: () => void,
  save: Promise<T>
): Promise<T> {
  try {
    const answer = await save;
    if ("failure" in answer) {
      undo();
    }
    return answer;
  } catch (error) {
    undo();
    throw error;
  }
}

export function weeks(here: Here): Family {
  const { camp, setup, opened, schedules, ofSchedule, whole } = here;
  /** Setup as it was at each opening of a week, by what the opening said back (`seen`). */
  const openings = new Map<string, SetupThen>();

  /** GeneratedSetupChanges.sentence. */
  const setupChanged = async (seen: string): Promise<string> => {
    const then = openings.get(seen);
    const names =
      then === undefined ? [] : await changedSince(camp, then, { names: true });
    return `${names.join(", ") || "Setup"} changed since you opened this ${inSentence(await setup(), "Week")}. Open it again, then generate.`;
  };

  return {
    parts: {
      seasonSetup: async () => ({
        schedules: (await schedules()).map(scheduleRow)
      }),
      weekInputs: (week) => weekInputs(week, draftOf(week)),
      roots: (week) => rootsPart(week, schedules)
    },
    answers: {
      "RootsController.getTable": async () => whole("roots", await opened()),
      "GeneratedScheduleController.getInputs": async ({
        programId,
        weekId
      }) => {
        const week = await opened(programId, weekId);
        openings.set(week.seen, await setupNow(camp));
        return whole("weekInputs", week);
      },
      "GeneratedScheduleController.saveWeek": async (sent: Sent) => {
        refuseTheRest(sent, ["request"]);
        const asked = sent["request"] as Sent;
        refuseTheRest(asked, REQUEST);
        if (!BUILDS.has(String(asked["action"]))) {
          throw refusalFromServer(
            "This copy can't keep versions yet, so it doesn't replace a built week."
          );
        }
        const { season } = await setup();
        const notes = notesFrom(asked["engineNotes"]);
        // First, and put back unless the week is kept too: a full tab then has neither.
        const before = startedBefore(camp, DRAFT);
        camp.keep([await startedFrom(camp, DRAFT)]);
        const answer = await keptOr(
          () => {
            camp.keep([before]);
          },
          camp.records.save({
            what: "builtWeek",
            season: season.id,
            program: String(asked["programId"]),
            week: String(asked["weekId"]),
            seen: String(asked["revision"]),
            option: Number(asked["option"]),
            days: daysFrom(asked["days"]),
            notes
          })
        );
        if ("failure" in answer) {
          if (answer.failure.kind === "changedSince") {
            return {
              conflict: true,
              message:
                answer.failure.problem.says === "setupChangedSince"
                  ? await setupChanged(String(asked["revision"]))
                  : CHANGED_SINCE,
              locks: []
            };
          }
          throw thrown(answer.failure);
        }
        const week = await opened();
        const { schedule } = week;
        const { published } = await whole("weekInputs", week);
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
          published,
          engineNotes: notes === null ? null : JSON.stringify(notes)
        };
      },
      // Nothing here can make a Manual Build draft, another week or an accepted line yet: true, not made up.
      "ManualBuildController.getDraft": () => Promise.resolve(null),
      "WeekApplyController.getWeekSources": () => Promise.resolve([]),
      "ManualBuildController.getWeekSources": () => Promise.resolve([]),
      "WeekAccepts.accepted": () => Promise.resolve("[]"),
      // Any difference but a name is said, never worked out here (since.ts).
      "SetupMatchController.getSetupChanges": async ({ scheduleId }) => {
        const week = await ofSchedule(scheduleId);
        const off = (kind: "activity" | "group"): string[] =>
          week.weekExceptions.flatMap((one) => one[kind] ?? []);
        const changed = await changedSinceStart(camp, scheduleId);
        return {
          changes: [],
          dots: [],
          revisions: week.seen,
          closedActivityIds: off("activity"),
          awayGroupIds: off("group"),
          problem:
            changed.length === 0
              ? null
              : `Shoresh can't compare this ${inSentence(week, "Week")} with setup here yet. Changed since it was made: ${changed.join(", ")}.`
        };
      }
    }
  };
}
