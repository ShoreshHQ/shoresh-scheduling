/**
 * Cells changed by hand as an AI asks (Apex AgentCells, AgentClearCells). The connector works the edit out
 * with the week editor's own modules, and sends the runs the screen would send; here they go to the
 * screen's own save, which has every rule and refusal.
 */
import { rowsSent, type Row } from "../door/shared/here.ts";
import { SCHEDULES } from "../door/shared/schedules.ts";
import type { Change, Done } from "./answer.ts";
import { textIn, type Body, type Opened } from "./opened.ts";
import { changedSince, Refused } from "./refused.ts";
import { leftForUndo } from "./undo-held.ts";
import {
  refuseUnlessAsSeen,
  ticketIn,
  WEEK_FIELDS,
  weekAsked,
  type WeekAsked
} from "./week.ts";

const UNREADABLE =
  "That change could not be read. Download Shoresh's connector again from Settings in Shoresh.";

/** One edit to the screen's own save, whole or not at all; null: a cell isn't as it was seen. */
export async function saveEdit(
  { call }: Opened,
  { isManual, draft }: WeekAsked,
  seen: string,
  edit: Row
): Promise<{ readonly seen: unknown; readonly marksFound: unknown } | null> {
  const edits = [edit];
  const saved = isManual
    ? await call("ManualBuildController.saveSlots", {
        scheduleId: draft,
        edits
      })
    : await call("GeneratedScheduleController.saveSlots", {
        request: { scheduleId: draft, revision: seen, edits, engineNotes: null }
      });
  return rowsSent(saved["conflicts"]).length > 0
    ? null
    : { seen: saved["revision"], marksFound: saved["marksFound"] };
}

/** A version the edit's week was kept as first, as its answer and its Undo say. */
interface KeptFirst {
  readonly version: string;
  readonly name: string;
}

async function edited(
  on: Opened,
  body: Body,
  keepFirst?: (week: WeekAsked, change: string) => Promise<KeptFirst>
): Promise<Done> {
  const week = await weekAsked(on, body);
  const change = textIn(body, "change");
  const runs = rowsSent(body["runs"]);
  // Only an Undo says which locks to leave: a change that did would pass the lock gate as one (LOCK-4.13).
  if (
    change === "" ||
    runs.length === 0 ||
    runs.some((run) => (run["locksAfter"] ?? null) !== null)
  ) {
    throw new Refused(UNREADABLE);
  }
  const seen = week.isManual ? "" : ticketIn(body, "revision");
  if (!week.isManual) {
    await refuseUnlessAsSeen(on, week, seen);
  }
  const theirs = `Changed by someone else since you read the week: ${change}. Nothing was changed.`;
  const kept = await keepFirst?.(week, change);
  const before = on.here.camp.saves();
  const saved = await saveEdit(on, week, seen, { runs });
  // Every cell is already as a clear would leave it: someone else cleared them.
  if (
    saved === null ||
    (kept !== undefined && on.here.camp.saves() === before)
  ) {
    throw changedSince(theirs);
  }
  const said = textIn(body, "said");
  return {
    message: [
      `${change}.`,
      ...(said === "" ? [] : [said]),
      ...(kept === undefined
        ? []
        : [`The week as it was is kept in Versions as "${kept.name}".`])
    ].join(" "),
    undo: leftForUndo(
      "edit",
      { schedule: week.draft, label: change, seen: saved.seen },
      {
        ...(rowsSent(saved.marksFound).length > 0 && {
          marks_found: saved.marksFound
        }),
        ...(kept !== undefined && {
          version: kept.version,
          version_name: kept.name
        })
      }
    )
  };
}

/** change_schedule_cell and move_cell: the same save, as on the screen. */
export const editCells: Change = {
  fields: [...WEEK_FIELDS, "change", "said", "runs", "revision"],
  run: edited
};

const CLEARED = "Cleared ";

/** What was cleared; Generated Schedule has no Clear, as on the screen. */
function clearedIn({ isManual }: WeekAsked, change: string): string {
  if (!change.startsWith(CLEARED)) {
    throw new Refused(UNREADABLE);
  }
  if (!isManual) {
    throw new Refused(
      "Clear Day and Clear Week are on Manual Build only. Nothing was changed."
    );
  }
  return change.slice(CLEARED.length);
}

/** The week as it was, named for what is cleared, as the screen's Clear keeps it (WEEK-6.14). */
async function beforeClear(
  { here: { camp }, call }: Opened,
  week: WeekAsked,
  change: string
): Promise<KeptFirst> {
  const version = (await call("RainyDayController.keepManualWeek", {
    scheduleId: week.draft,
    name: `Before Clear ${clearedIn(week, change)}`
  })) as unknown;
  const kept = camp.kept(SCHEDULES).find(({ id }) => id === version);
  if (kept?.name === undefined || kept.name === null) {
    throw new Error("The week wasn't kept first.");
  }
  return { version: kept.id, name: kept.name };
}

/** The screen's own preview, a sentence each, as the connector worked it out. */
function sentencesIn(lines: unknown): string {
  const said = Array.isArray(lines)
    ? lines.map((line: unknown) =>
        typeof line === "string" ? line.trim() : ""
      )
    : [];
  if (said.length === 0 || said.includes("")) {
    throw new Refused(UNREADABLE);
  }
  return said
    .map((line) => (line.endsWith(".") ? line : `${line}.`))
    .join("\n");
}

/** clear_day and clear_week (API-1.143). */
export const clearCells: Change = {
  fields: [...editCells.fields, "preview"],
  asks: async (on, body) => {
    const week = await weekAsked(on, body);
    const what = clearedIn(week, textIn(body, "change"));
    const { name } = week.week;
    return {
      question: `This clears ${what === name ? what : `${what} in ${name}`} (${week.program.name}, ${week.screen}):\n${sentencesIn(body["preview"])}`,
      state: (await on.here.ofSchedule(week.draft)).seen
    };
  },
  run: (on, body) =>
    edited(on, body, (week, change) => beforeClear(on, week, change))
};
