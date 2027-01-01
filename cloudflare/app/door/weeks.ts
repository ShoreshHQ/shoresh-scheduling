/** A week built, opened, compared with setup and started over; and Roots. */
import {
  CHANGED_SINCE,
  refusalFromServer,
  refuseTheRest,
  shownAfter,
  thrown,
  UNREADABLE
} from "./shared/errors.ts";
import {
  daysFrom,
  glimpse,
  notesFrom,
  scheduleRow,
  weekInputs
} from "./shared/translate.ts";
import { builtWeeksOf, holdsPlaced } from "./week/placed.ts";
import { refuseBySetup } from "./week/built-by-setup.ts";
import { isKeptCell, lockedWords } from "./hand-edits.ts";
import { draftToEdit, generatedDraft } from "./shared/drafts.ts";
import { draftOf, textOr } from "./shared/here.ts";
import { manualDraftOf, openManualDraft } from "./week/manual-draft.ts";
import { noRoomSaid, restoreInto, seenBy } from "./published/restore.ts";
import { changedSince, setupNow, type SetupThen } from "./week/since.ts";
import { KEPT_FIRST, newSchedule } from "./shared/version-rows.ts";
import { startBlankWeek, startFromWeek } from "./week/manual-start.ts";
import {
  acceptedLines,
  acceptLine,
  noneAccepted
} from "./week/week-accepts.ts";
import { applyToWeek, previewApply } from "./week/week-apply.ts";
import { setupChanges, updateToMatchSetup } from "./week/setup-match.ts";
import { weekSources } from "./week/week-sources.ts";
import { startOver } from "./shared/whole-week.ts";
import { replacedIn } from "../../../screens/setup/special-items.ts";
import { inSentence } from "./shared/words.ts";
import {
  changedSince as changedSinceFailure,
  type Answer
} from "../../../screens/records/failure.ts";
import type { BuiltWeekSave, Saved } from "../../../screens/records/records.ts";
import { seasonOrOpen, type KeptRow } from "./shared/camp.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import type { Sent } from "./shared/calls.ts";
import type { Family } from "./door.ts";
import type { Here, Row } from "./shared/here.ts";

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
  const firstDraft = (origin: string) =>
    drafts.find((one) => one.week === shown?.id && one.origin === origin);
  const firstDay = (origin: string): Row | null =>
    glimpse(firstDraft(origin)?.days[0]);
  const holds = (origin: string): boolean => {
    const draft = firstDraft(origin);
    return draft !== undefined && holdsPlaced(draft.days);
  };
  return {
    thisWeekId: underWay?.id ?? null,
    shownWeekId: shown?.id ?? null,
    // Built: a schedule of the week holds a placed cell (RootsPlaced).
    builtWeekIds: builtWeeksOf(weeks, built),
    soonWeekIds: weeks
      .filter(
        ({ startDate, endDate }) => startDate <= iso(7) && iso(0) <= endDate
      )
      .map(({ id }) => id),
    generated: firstDay("Generated"),
    manual: firstDay("Manual"),
    // Generated Schedule leads the Schedules pile when only it holds a placed cell.
    generatedLeads: holds("Generated") && !holds("Manual")
  };
}

export function weeks(here: Here): Family {
  const { camp, setup, opened, schedules, ofSchedule, whole } = here;
  /** Setup as it was at each opening of a week, by what the opening said back (`seen`). */
  const openings = new Map<string, SetupThen>();

  /** GeneratedSetupChanges.sentence. */
  const setupChanged = async (week: string, seen: string): Promise<string> => {
    const then = openings.get(seen);
    const names =
      then === undefined ? [] : await changedSince(camp, then, week);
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
    return newSchedule(draft, {
      name: KEPT_FIRST[action],
      reason: "AutoSaved"
    });
  };

  /** Once a week is built, only someone else's change to the week itself stops a save (WeekTickets). */
  const seenOnDraft = async (draft: string, seen: unknown): Promise<string> =>
    (await schedules()).some(({ id }) => id === draft)
      ? seenBy(await ofSchedule(draft), seen)
      : String(seen);

  const startedOver = async (
    ...sent: [BuiltWeekSave, readonly KeptRow[]]
  ): Promise<Answer<Saved>> => {
    const { week, specialDates } = await opened(sent[0].program, sent[0].week);
    const replaced = new Set(
      replacedIn(week, specialDates).map(({ date }) => date)
    );
    const seen = await startOver(camp, ...sent, replaced);
    return seen === null
      ? changedSinceFailure("weekChangedSince", {})
      : { answer: { seen, marksFound: [], nothingWritten: false } };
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
        whole("roots", await setup(seasonOrOpen(seasonId))),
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
        const beside = [...(kept?.rows ?? []), noneAccepted(draft)];
        const change = {
          what: "builtWeek" as const,
          season: season.id,
          program,
          week: weekId,
          seen: await seenOnDraft(draft, asked["revision"]),
          option: Number(asked["option"]),
          days: daysFrom(asked["days"]),
          notes
        };
        const answer =
          asked["action"] === "StartOver"
            ? await startedOver(change, beside)
            : await camp.records.save(change, beside, (now, itsSetup) => {
                refuseBySetup(now, itsSetup, {
                  days: change.days,
                  onlyOpen: asked["action"] === "FillOpen"
                });
              });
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
          if (
            answer.failure.kind === "refused" &&
            isKeptCell(answer.failure.problem.says)
          ) {
            // A build that would move a locked cell says so as a change by hand does; one changed by
            // hand, only a page from before builds kept those sends.
            throw refusalFromServer(
              await lockedWords(
                { setup },
                await opened(program, weekId),
                answer.failure.problem
              )
            );
          }
          throw thrown(answer.failure);
        }
        const written = {
          scheduleId: draft,
          revision: answer.answer.seen,
          versionId: kept?.id ?? null
        };
        return shownAfter(written, async () => {
          const week = await opened(program, weekId);
          const { schedule } = week;
          const { published } = await whole("weekInputs", week);
          return {
            conflict: false,
            ...written,
            locks: schedule.days.flatMap((day) =>
              day.locks.flatMap((row, g) =>
                row.split(",").flatMap((lock, b) =>
                  lock !== ""
                    ? [
                        {
                          dateValue: day.date,
                          groupId: day.groups[g]?.id,
                          blockId: day.blocks[b]?.id,
                          mark: lock
                        }
                      ]
                    : []
                )
              )
            ),
            published,
            engineNotes: notes === null ? null : JSON.stringify(notes)
          };
        });
      },
      "GeneratedUndoController.undoBuild": async ({
        scheduleId,
        versionId,
        seenRevisions
      }) =>
        noRoomSaid(
          await restoreInto(
            here,
            await draftToEdit(here, scheduleId, "Generated"),
            { versionId, seen: seenRevisions },
            KEPT_FIRST.undo
          )
        ),
      "ManualBuildController.getDraft": ({ programId, weekId }) => {
        const draft = manualDraftOf(here, programId, weekId);
        return draft === undefined
          ? Promise.resolve(null)
          : openManualDraft(here, draft);
      },
      "WeekApplyController.getWeekSources": (sent) =>
        weekSources(here, sent, "Generated"),
      "ManualBuildController.getWeekSources": (sent) =>
        weekSources(here, sent, "Manual"),
      "ManualBuildController.startBlankWeek": (sent) =>
        startBlankWeek(here, sent),
      "ManualBuildController.startFromWeek": (sent) =>
        startFromWeek(here, sent),
      "WeekApplyController.previewApply": (sent) => previewApply(here, sent),
      "WeekApplyController.applyToWeek": (sent) => applyToWeek(here, sent),
      "WeekAccepts.accepted": (sent) =>
        Promise.resolve(acceptedLines(here, sent)),
      "WeekAccepts.accept": (sent) => acceptLine(here, sent),
      "SetupMatchController.getSetupChanges": (sent) =>
        setupChanges(here, sent),
      "SetupMatchController.updateToMatchSetup": (sent) =>
        updateToMatchSetup(here, sent)
    }
  };
}
