/**
 * What this page keeps of versions and published schedules, and how they are listed: the schedule
 * itself (schedules.ts), and beside it, under its id, when and why it was kept. A family that keeps
 * one asks `newSchedule` for its rows, and keeps them in the same `keep` as all else it changes.
 */
import type { CampInTab, KeptRow } from "./camp.ts";
import { keptSchedules, type Draft } from "./drafts.ts";
import { refusalFromServer } from "./errors.ts";
import type { Row, Week } from "./here.ts";
import { rainRow, type RainDays } from "./rain-marks.ts";
import { FACTS, type Facts } from "./schedule-facts.ts";
import { SCHEDULES, type Schedule } from "./schedules.ts";
import { CARRIED, specialsNow, type Special } from "./week-specials.ts";
import { inSentence } from "./words.ts";

/** ManualVersions' names for a week kept before something replaces it, and GeneratedSaves'. */
export const KEPT_FIRST = {
  restore: "Before Restore",
  undo: "Before Undo",
  Rebuild: "Before Rebuild",
  TryAnother: "Before Try another",
  StartOver: "Before Start over"
} as const;

type Reason = Facts["reason"];

/** A version or published schedule. One another family kept without these facts has none. */
export interface Listed extends Schedule {
  readonly savedAt: string | null;
  readonly reason: Reason;
  readonly publishedAt: string | null;
}

/** SchedulesController.NAME_LIMIT; and ScheduleViews lists no more than this many. */
export const NAME_LIMIT = 80;
const MOST_LISTED = 1000;

/** The name without spaces around it; refused if blank or too long (SchedulesController.checkedName). */
export function checkedName(name: unknown, week: Week): string {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (trimmed === "") {
    throw refusalFromServer(`Give the ${inSentence(week, "Version")} a name.`);
  }
  if (trimmed.length > NAME_LIMIT) {
    throw refusalFromServer(
      `Keep the name to ${String(NAME_LIMIT)} characters or fewer.`
    );
  }
  return trimmed;
}

/** Every version and published schedule there is, newest first. */
export function listed(camp: CampInTab): Listed[] {
  const known = new Map(camp.kept(FACTS).map((one) => [one.id, one]));
  return keptSchedules({ camp })
    .filter(({ status }) => status !== "Draft")
    .map((one) => ({
      savedAt: null,
      reason: null,
      publishedAt: null,
      ...known.get(one.id),
      ...one
    }))
    .reverse();
}

/** One program's in one week, as the lists show them: those with one of these statuses. */
export const listedIn = (
  camp: CampInTab,
  { programId, weekId }: Row,
  statuses: readonly Schedule["status"][]
): Listed[] =>
  listed(camp)
    .filter(
      ({ program, week, status }) =>
        program === programId && week === weekId && statuses.includes(status)
    )
    .slice(0, MOST_LISTED);

export const factsRow = (row: Facts): KeptRow => ({
  kind: FACTS,
  id: row.id,
  row
});
export const scheduleRowOf = (row: Schedule): KeptRow => ({
  kind: SCHEDULES,
  id: row.id,
  row
});

/** One already there, as changed. */
export function changed(one: Listed): KeptRow[] {
  const { savedAt, reason, publishedAt, ...row } = one;
  return [
    scheduleRowOf(row),
    factsRow({ id: row.id, savedAt, reason, publishedAt })
  ];
}

/** A schedule to make another of, its days as they are kept in one. */
type From = Pick<Schedule, "id" | "origin" | "option" | "program" | "week"> & {
  readonly days: readonly Schedule["days"][number][];
  readonly rain: RainDays;
  /** The special days and events it keeps as they are now; null keeps none. */
  readonly specials: Special[] | null;
};
/** The same of a draft: a published one's days are as its screen shows them. */
const fromDraft = (
  { id, origin, option, week, days }: Draft,
  isPublished: boolean
): From => ({
  id,
  origin,
  option,
  program: week.program.id,
  week: week.week.id,
  days: isPublished ? week.schedule.days : days,
  rain: week.rain,
  specials: isPublished ? specialsNow(week) : null
});

/** A draft's or a schedule's days as one of its own: a version, for a reason, or the published schedule. */
export function newSchedule(
  from: Draft | From,
  as: { readonly name: string } & (
    { readonly reason: NonNullable<Reason> } | { readonly publishedAt: string }
  )
): { readonly id: string; readonly rows: KeptRow[] } {
  const isPublished = "publishedAt" in as;
  const its = "program" in from ? from : fromDraft(from, isPublished);
  const made = crypto.randomUUID();
  return {
    id: made,
    rows: [
      scheduleRowOf({
        id: made,
        program: its.program,
        week: its.week,
        status: isPublished ? "Published" : "Version",
        origin: its.origin,
        name: as.name,
        revision: 1,
        option: its.option,
        // The engine's notes are about the draft's own build: a version keeps none.
        notes: null,
        days: [...its.days]
      }),
      factsRow({
        id: made,
        savedAt: isPublished ? as.publishedAt : new Date().toISOString(),
        reason: isPublished ? null : as.reason,
        publishedAt: isPublished ? as.publishedAt : null
      }),
      ...(its.rain.length === 0 ? [] : [rainRow(made, its.rain)]),
      ...(its.specials === null
        ? []
        : [
            {
              kind: CARRIED,
              id: made,
              row: { id: made, specials: its.specials }
            } as const
          ])
    ]
  };
}

/** What it was published with, or elective seats were finalized with. */
export const carriedBy = (camp: CampInTab, published: string): Special[] =>
  camp.kept(CARRIED).find(({ id }) => id === published)?.specials ?? [];

/** A version taken away, with all that is known of it. */
export const withoutSchedule = (gone: string): KeptRow[] => [
  { kind: SCHEDULES, id: gone, row: null },
  { kind: FACTS, id: gone, row: null },
  { kind: CARRIED, id: gone, row: null }
];
