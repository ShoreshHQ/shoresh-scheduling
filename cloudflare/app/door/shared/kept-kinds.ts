/**
 * Every kind of row a family keeps in the tab (kept.ts), each with its shape. A row is held to its
 * shape when it is kept, not first when it is read after a reload, and a kind that isn't here can't be
 * kept. A new kind is a line here; its shape stays in its family's own file.
 */
import type { Shape } from "../../../../screens/records/shape.ts";
import { importFiles } from "../import/import-files.ts";
import { imported } from "../import/import-log.ts";
import { answer, event } from "../learned/learned-book.ts";
import { accepted } from "./accepted-lines.ts";
import { rainMarks } from "./rain-marks.ts";
import {
  camper,
  camperChoices,
  electiveRun,
  linkedChoice,
  seat
} from "./elective-rows.ts";
import type { KeptRow } from "./kept.ts";
import { facts } from "./schedule-facts.ts";
import { schedule } from "./schedules.ts";
import {
  archivedSeason,
  campNamed,
  copiedFrom,
  goneHolder,
  locationType,
  more
} from "./setup-rows.ts";
import { carriedSpecials } from "./week-specials.ts";

export const KINDS = {
  /** What a schedule is, whichever family made it. */
  schedules: schedule,
  /** When and why one was saved, and when it was published. */
  scheduleFacts: facts,
  /** The special days and events one was published with. */
  publishedSpecials: carriedSpecials,
  /** What a rainy day left on a schedule's days. */
  rainMarks,
  /** What a person said is fine in a schedule, under its id. */
  acceptedLines: accepted,
  campNamed,
  archivedSeasons: archivedSeason,
  copiedFrom,
  locationTypes: locationType,
  goneHolders: goneHolder,
  /** What else is known of a location, an activity or a person. */
  setupMore: more,
  /** What the camp remembers, and what happened to it. */
  learned: answer,
  learnedEvents: event,
  /** The season's campers, and what each chose in one set's week (a run). */
  campers: camper,
  electiveRuns: electiveRun,
  camperChoices,
  /** Who sits where in a run. */
  seats: seat,
  linkedChoices: linkedChoice,
  /** Each import, with what it made and changed. */
  imports: imported,
  /** The files of the last import, while it has questions open. */
  importFiles
} as const satisfies Readonly<Record<string, Shape<{ readonly id: string }>>>;

export type KeptKind = keyof typeof KINDS;
export type KeptAs<K extends KeptKind> = ReturnType<(typeof KINDS)[K]>;

/** Kept with its run, and brought a run at a time (kept.ts, `bring`). */
export const IN_RUNS = ["camperChoices", "seats"] as const;
export type KindInRuns = (typeof IN_RUNS)[number];
export const isInRuns = (kind: KeptKind): boolean =>
  IN_RUNS.some((one) => one === kind);

export const shapeOf = (
  kind: string
): Shape<{ readonly id: string }> | undefined =>
  Object.hasOwn(KINDS, kind) ? KINDS[kind as KeptKind] : undefined;

/**
 * What a row is nothing without: it goes when any row it names here does. Why one that is still used
 * can't be deleted yet is asked before (setup-deletes.ts).
 */
const GOES_WITH: Readonly<Partial<Record<KeptKind, readonly string[]>>> = {
  campers: ["season"],
  electiveRuns: ["season", "week", "electiveSet"],
  camperChoices: ["run", "camper", "group"],
  seats: ["run", "camper"],
  linkedChoices: ["electiveSet", "offering"]
};

/** The rows that go with these ids, and those that go with them in turn, each deleted. */
export function goingWith(
  ids: readonly string[],
  rows: readonly KeptRow[]
): KeptRow[] {
  const gone = new Set(ids);
  if (gone.size === 0) {
    return [];
  }
  const going = new Set<KeptRow>();
  let before: number;
  do {
    before = going.size;
    for (const one of rows) {
      const row = one.row as Readonly<Record<string, unknown>> | null;
      if (
        row !== null &&
        GOES_WITH[one.kind]?.some((field) => gone.has(row[field] as string))
      ) {
        going.add(one);
        gone.add(one.id);
      }
    }
  } while (going.size > before);
  return [...going].map((one) => ({ ...one, row: null }));
}
