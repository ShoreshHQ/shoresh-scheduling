/**
 * Cells changed by hand as an AI asks (Apex AgentCells, AgentClearCells). The connector works the edit out
 * with the week editor's own modules, and sends the runs the screen would send; here they go to the
 * screen's own save, which has every rule and refusal.
 */
import { draftToEdit, keptSchedules } from "../door/drafts.ts";
import type { Row } from "../door/here.ts";
import { NAME_LIMIT, newSchedule } from "../door/version-rows.ts";
import type { Change, Done } from "./answer.ts";
import { keepingToo, textIn, type Body, type Opened } from "./opened.ts";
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

const rowsIn = (value: unknown): readonly Row[] =>
  Array.isArray(value) ? (value as Row[]) : [];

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
  return rowsIn(saved["conflicts"]).length > 0
    ? null
    : { seen: saved["revision"], marksFound: saved["marksFound"] };
}

/** A version kept in the same step as the edit, and what the answer says of it. */
interface KeptFirst {
  readonly on: Opened;
  readonly version: string;
  readonly name: string;
}

async function edited(
  on: Opened,
  body: Body,
  keptFirst?: (week: WeekAsked, change: string) => Promise<KeptFirst>
): Promise<Done> {
  const week = await weekAsked(on, body);
  const change = textIn(body, "change");
  const runs = rowsIn(body["runs"]);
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
  const kept = await keptFirst?.(week, change);
  const saved = await saveEdit(kept?.on ?? on, week, seen, { runs });
  if (saved === null) {
    throw changedSince(
      `Changed by someone else since you read the week: ${change}. Nothing was changed.`
    );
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
        ...(rowsIn(saved.marksFound).length > 0 && {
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

/** The week as it was, named for what is cleared and shortened to fit (WEEK-6.14), kept with the clear. */
async function beforeClear(
  on: Opened,
  week: WeekAsked,
  change: string
): Promise<KeptFirst> {
  const { here } = on;
  const full = `Before Clear ${clearedIn(week, change)}`;
  const name =
    full.length > NAME_LIMIT ? `${full.slice(0, NAME_LIMIT - 3)}...` : full;
  const now = await draftToEdit(here, week.draft, "Manual");
  const { id, rows } = newSchedule(now, { name, reason: "AutoSaved" });
  return {
    version: id,
    name,
    on: keepingToo(on, () => {
      // Another cell changed meanwhile: the version would not be the week as it was.
      const kept = keptSchedules(here).find((one) => one.id === week.draft);
      if (String(kept?.revision) !== now.week.seen) {
        throw changedSince();
      }
      return rows;
    })
  };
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
