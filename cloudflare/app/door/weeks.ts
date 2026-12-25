/** A week built, opened, compared with setup and started over; and Roots. */
import { refusalFromServer, refuseTheRest, thrown } from "./errors.ts";
import {
  daysFrom,
  glimpse,
  notesFrom,
  scheduleRow,
  weekInputs
} from "./translate.ts";
import { draftOf, textOr } from "./here.ts";
import {
  changedSince,
  changedSinceStart,
  setupNow,
  startedBefore,
  startedFrom,
  type SetupThen
} from "./since.ts";
import { inSentence } from "./words.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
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

/** Roots' own part (RootsTable): which weeks are built, and the start of the one shown. */
async function rootsPart({ weeks }: SeasonSetup, schedules: Here["schedules"]) {
  const today = new Date();
  const iso = (ahead: number): string => {
    const at = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + ahead
    );
    return `${String(at.getFullYear())}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
  };
  const underWay = weeks.find(
    ({ startDate, endDate }) => startDate <= iso(0) && iso(0) <= endDate
  );
  const built = (await schedules()).filter(
    ({ status }) => status !== "Version"
  );
  const drafts = built.filter(({ status }) => status === "Draft");
  const shown =
    underWay ??
    weeks.find(({ id }) => drafts.some((one) => one.week === id)) ??
    weeks[0];
  const firstDay = (origin: string): Row | null =>
    glimpse(
      drafts.find((one) => one.week === shown?.id && one.origin === origin)
        ?.days[0]
    );
  return {
    thisWeekId: underWay?.id ?? null,
    shownWeekId: shown?.id ?? null,
    builtWeekIds: weeks
      .filter(({ id }) => built.some((one) => one.week === id))
      .map(({ id }) => id),
    soonWeekIds: weeks
      .filter(
        ({ startDate, endDate }) => startDate <= iso(7) && iso(0) <= endDate
      )
      .map(({ id }) => id),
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

  /** This week's own draft, once there is one. */
  const draftIn = async ({ program, week }: Week): Promise<string | null> => {
    const id = draftOf(program.id, week.id);
    return (await schedules()).some((one) => one.id === id) ? id : null;
  };

  /** A program's other weeks to copy from (ScheduleSourceList): drafts of this kind, and what is saved. */
  const sources = async (
    { programId, weekId }: Sent,
    origin: string
  ): Promise<Row[]> => {
    const { weeks } = await setup();
    const isManual = origin === "Manual";
    return (await schedules())
      .filter(
        (one) =>
          one.program === programId &&
          (one.week !== weekId || (isManual && one.status !== "Draft")) &&
          (one.status !== "Draft" || one.origin === origin)
      )
      .flatMap((one) => {
        const week = weeks.find(({ id }) => id === one.week);
        return week === undefined
          ? []
          : [
              {
                id: one.id,
                weekName: week.name,
                name:
                  one.name ??
                  (isManual ? "Manual Build" : "Generated Schedule"),
                isVersion: one.status === "Version",
                isPublished: one.status === "Published",
                savedAt: null,
                namedByPublish: false
              }
            ];
      });
  };

  /** GeneratedSetupChanges.sentence. */
  const setupChanged = async (week: string, seen: string): Promise<string> => {
    const then = openings.get(seen);
    const names =
      then === undefined
        ? []
        : await changedSince(camp, then, week, { names: true });
    return `${names.join(", ") || "Setup"} changed since you opened this ${inSentence(await setup(), "Week")}. Open it again, then generate.`;
  };

  return {
    parts: {
      seasonSetup: async () => ({
        schedules: (await schedules()).map(scheduleRow)
      }),
      weekInputs: async (week) => {
        const draft = await draftIn(week);
        return weekInputs(
          week,
          draft,
          draft === null ? camp.notPlaced(week.program.id, week.week.id) : []
        );
      },
      roots: (setup) => rootsPart(setup, schedules)
    },
    answers: {
      "RootsController.getTable": async () => whole("roots", await setup()),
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
        const [program, weekId] = [
          textOr(asked["programId"], ""),
          textOr(asked["weekId"], "")
        ];
        const draft = draftOf(program, weekId);
        const notes = notesFrom(asked["engineNotes"]);
        // First, and put back unless the week is kept too: a full tab then has neither.
        const before = startedBefore(camp, draft);
        camp.keep([await startedFrom(camp, draft)]);
        const answer = await keptOr(
          () => {
            camp.keep([before]);
          },
          camp.records.save({
            what: "builtWeek",
            season: season.id,
            program,
            week: weekId,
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
                  ? await setupChanged(weekId, String(asked["revision"]))
                  : CHANGED_SINCE,
              locks: []
            };
          }
          throw thrown(answer.failure);
        }
        const week = await opened(program, weekId);
        const { schedule } = week;
        const { published } = await whole("weekInputs", week);
        return {
          conflict: false,
          scheduleId: draft,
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
      // Nothing here can make a Manual Build draft or an accepted line yet: true, not made up.
      "ManualBuildController.getDraft": () => Promise.resolve(null),
      "WeekApplyController.getWeekSources": (sent) =>
        sources(sent, "Generated"),
      "ManualBuildController.getWeekSources": (sent) => sources(sent, "Manual"),
      "WeekAccepts.accepted": () => Promise.resolve("[]"),
      // Any difference but a name is said, never worked out here (since.ts).
      "SetupMatchController.getSetupChanges": async ({ scheduleId }) => {
        const week = await ofSchedule(scheduleId);
        const off = (kind: "activity" | "group"): string[] =>
          week.weekExceptions.flatMap((one) => one[kind] ?? []);
        const changed = await changedSinceStart(camp, week.week.id, scheduleId);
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
