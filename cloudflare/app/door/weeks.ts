/** A week built, opened, compared with setup and started over; and Roots. */
import { refusalFromServer, refuseTheRest, thrown } from "./errors.ts";
import {
  daysFrom,
  glimpse,
  notesFrom,
  scheduleRow,
  weekInputs
} from "./translate.ts";
import { draftToEdit, generatedDraft } from "./drafts.ts";
import { draftOf, textOr } from "./here.ts";
import { manualDraftOf, openManualDraft } from "./manual-draft.ts";
import { namedByPublish } from "./published-names.ts";
import { restoreInto } from "./restore.ts";
import {
  changedSince,
  changedSinceStart,
  setupNow,
  startedFrom,
  type SetupThen
} from "./since.ts";
import { KEPT_FIRST, listed, newSchedule } from "./version-rows.ts";
import { inSentence } from "./words.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import type { Sent } from "./calls.ts";
import type { Family } from "./door.ts";
import type { Here, Row } from "./here.ts";

// ScheduleDaySaves.CHANGED_SINCE.
const CHANGED_SINCE =
  "Someone else changed this schedule since you opened it. Open it again to see their changes, then make yours.";
// GeneratedFrames.unreadable.
const UNREADABLE =
  "That change could not be read. Reload the page and try again.";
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

/** Today, or so many days on, where this browser is. */
function iso(ahead: number): string {
  const today = new Date();
  const at = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() + ahead
  );
  return `${String(at.getFullYear())}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
}

const underWayIn = (
  weeks: SeasonSetup["weeks"]
): SeasonSetup["weeks"][number] | undefined =>
  weeks.find(
    ({ startDate, endDate }) => startDate <= iso(0) && iso(0) <= endDate
  );

/** The week Roots shows: the one under way, else the first with a draft, else the first. */
export const shownWeekOf = (
  weeks: SeasonSetup["weeks"],
  schedules: Awaited<ReturnType<Here["schedules"]>>
): SeasonSetup["weeks"][number] | undefined =>
  underWayIn(weeks) ??
  weeks.find(({ id }) =>
    schedules.some(({ status, week }) => status === "Draft" && week === id)
  ) ??
  weeks[0];

/** Roots' own part (RootsTable): which weeks are built, and the start of the one shown. */
async function rootsPart({ weeks }: SeasonSetup, schedules: Here["schedules"]) {
  const underWay = underWayIn(weeks);
  const built = (await schedules()).filter(
    ({ status }) => status !== "Version"
  );
  const drafts = built.filter(({ status }) => status === "Draft");
  const shown = shownWeekOf(weeks, built);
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

export function weeks(here: Here): Family {
  const { camp, setup, opened, schedules, ofSchedule, whole } = here;
  /** Setup as it was at each opening of a week, by what the opening said back (`seen`). */
  const openings = new Map<string, SetupThen>();

  /** A program's other weeks to copy from (ScheduleSourceList): drafts of this kind, and what is saved. */
  const sources = async (
    { programId, weekId }: Sent,
    origin: string
  ): Promise<Row[]> => {
    const { weeks } = await setup(programId);
    const isManual = origin === "Manual";
    const drafts = (await schedules()).filter(
      (one) =>
        one.status === "Draft" && one.origin === origin && one.week !== weekId
    );
    const saved = listed(camp).filter((one) => isManual || one.week !== weekId);
    // By week, then as Schedule__c.Status__c lists them, newest first.
    const inOrder = [
      ...drafts.map((one) => ({ ...one, savedAt: null, publishedAt: null })),
      ...saved.filter(({ status }) => status === "Published"),
      ...saved.filter(({ status }) => status === "Version")
    ].filter((one) => one.program === programId);
    return weeks.flatMap((week) =>
      inOrder
        .filter((one) => one.week === week.id)
        .map((one) => ({
          id: one.id,
          weekName: week.name,
          name: one.name ?? (isManual ? "Manual Build" : "Generated Schedule"),
          isVersion: one.status === "Version",
          isPublished: one.status === "Published",
          savedAt: one.savedAt,
          namedByPublish: namedByPublish(one)
        }))
    );
  };

  /** GeneratedSetupChanges.sentence. */
  const setupChanged = async (week: string, seen: string): Promise<string> => {
    const then = openings.get(seen);
    const names =
      then === undefined
        ? []
        : await changedSince(camp, then, week, { names: true });
    return `${names.join(", ") || "Setup"} changed since you opened this ${inSentence({ campWords: await camp.campWords() }, "Week")}. Open it again, then generate.`;
  };

  /** What replaces the whole week keeps it first, as a version (GeneratedSaves.VERSION_FIRST). */
  const keptFirst = async (asked: Sent) => {
    const action = asked["action"];
    if (action === "Generate" || action === "FillOpen") {
      return null;
    }
    if (
      action !== "Rebuild" &&
      action !== "TryAnother" &&
      action !== "StartOver"
    ) {
      throw refusalFromServer(UNREADABLE);
    }
    const draft = await draftToEdit(here, asked["scheduleId"], "Generated");
    return newSchedule(camp, draft, {
      name: KEPT_FIRST[action],
      reason: "AutoSaved"
    });
  };

  return {
    parts: {
      seasonSetup: async ({ programs }) => ({
        schedules: (await schedules())
          .filter(({ program }) => programs.some(({ id }) => id === program))
          .map(scheduleRow)
      }),
      weekInputs: async (week) => {
        const draft = (await generatedDraft(here, week))?.id ?? null;
        return weekInputs(
          week,
          draft,
          draft === null ? camp.notPlaced(week.program.id, week.week.id) : []
        );
      },
      roots: (setup) => rootsPart(setup, schedules)
    },
    answers: {
      "RootsController.getTable": async ({ seasonId }) =>
        whole("roots", await setup(seasonId)),
      "GeneratedScheduleController.getInputs": async ({
        programId,
        weekId
      }) => {
        const week = await opened(programId, weekId);
        openings.set(week.seen, await setupNow(camp, week.week.id));
        return whole("weekInputs", week);
      },
      "GeneratedScheduleController.saveWeek": async (sent: Sent) => {
        refuseTheRest(sent, ["request"]);
        const asked = sent["request"] as Sent;
        refuseTheRest(asked, REQUEST);
        const { season } = await setup(asked["weekId"]);
        const [program, weekId] = [
          textOr(asked["programId"], ""),
          textOr(asked["weekId"], "")
        ];
        const draft = draftOf(program, weekId);
        const notes = notesFrom(asked["engineNotes"]);
        const kept = await keptFirst(asked);
        const answer = await camp.records.save(
          {
            what: "builtWeek",
            season: season.id,
            program,
            week: weekId,
            seen: String(asked["revision"]),
            option: Number(asked["option"]),
            days: daysFrom(asked["days"]),
            notes
          },
          [...(kept?.rows ?? []), await startedFrom(camp, draft, weekId)]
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
          versionId: kept?.id ?? null,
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
      "GeneratedUndoController.undoBuild": async ({
        scheduleId,
        versionId,
        seenRevisions
      }) =>
        restoreInto(
          here,
          await draftToEdit(here, scheduleId, "Generated"),
          { versionId, seen: seenRevisions },
          KEPT_FIRST.undo
        ),
      "ManualBuildController.getDraft": ({ programId, weekId }) => {
        const draft = manualDraftOf(here, programId, weekId);
        return draft === undefined
          ? Promise.resolve(null)
          : openManualDraft(here, draft);
      },
      "WeekApplyController.getWeekSources": (sent) =>
        sources(sent, "Generated"),
      "ManualBuildController.getWeekSources": (sent) => sources(sent, "Manual"),
      // Nothing here can make an accepted line yet: true, not made up.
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
