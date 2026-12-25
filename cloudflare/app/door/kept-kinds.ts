/**
 * Every kind of row a family keeps in the tab (kept.ts), each with its shape. A row is held to its
 * shape when it is kept, not first when it is read after a reload, and a kind that isn't here can't be
 * kept. A new kind is a line here; its shape stays in its family's own file.
 */
import type { Shape } from "../../../screens/records/shape.ts";
import { importFiles } from "./import-files.ts";
import { imported } from "./import-log.ts";
import { answer, event } from "./learned-book.ts";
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
import { started } from "./since.ts";

export const KINDS = {
  /** What a schedule is, whichever family made it. */
  schedules: schedule,
  /** When and why one was saved, and when it was published. */
  scheduleFacts: facts,
  /** Setup as it was when a schedule was started or built. */
  startedFrom: started,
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
  /** Each import, with what it made and changed. */
  imports: imported,
  /** The files of the last import, while it has questions open. */
  importFiles
} as const satisfies Readonly<Record<string, Shape<{ readonly id: string }>>>;

export type KeptKind = keyof typeof KINDS;
export type KeptAs<K extends KeptKind> = ReturnType<(typeof KINDS)[K]>;

export const shapeOf = (
  kind: string
): Shape<{ readonly id: string }> | undefined =>
  Object.hasOwn(KINDS, kind) ? KINDS[kind as KeptKind] : undefined;
