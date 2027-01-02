/**
 * The shapes of a whole camp's read and save, as its Cloudflare object keeps it (docs/adr/0036): its
 * seasons' setup, its weeks as built, and every family's rows. Seasons and weeks are held to their own
 * shapes. A family's row is held only to its envelope (a known form, kind, id, one object, a size):
 * what is in it is the page's to check, which does at every write and read.
 */
import { campWord, day, MANY, MOST_DAYS, notes } from "./records.ts";
import { seasonSetup, setupSaved } from "./setup.ts";
import {
  id,
  list,
  ofFormat,
  oneOf,
  orNull,
  record,
  text,
  tooBig,
  typed,
  whole,
  yes,
  type Of,
  type Shape
} from "./shape.ts";

/**
 * The form everything kept is written in: a family's row, a season, a week and the camp's words. A newer
 * one is never guessed at. It goes up with each step (cloudflare/app/door/kept-steps.ts).
 */
export const KEPT_FORMAT = 1 as number;

/** Every kind of row a family keeps: the list of cloudflare/app/door/shared/kept-kinds.ts (a test compares). */
export const KEPT_KINDS = [
  "schedules",
  "scheduleFacts",
  "publishedSpecials",
  "rainMarks",
  "acceptedLines",
  "campNamed",
  "archivedSeasons",
  "copiedFrom",
  "locationTypes",
  "goneHolders",
  "setupMore",
  "learned",
  "learnedEvents",
  "campers",
  "electiveRuns",
  "camperChoices",
  "seats",
  "linkedChoices",
  "imports",
  "importFiles"
] as const;
export type KeptRowKind = (typeof KEPT_KINDS)[number];

/**
 * A run has one of these for every camper, so they are stored together, under the bundle the page names
 * (its run). A row is found by its kind, bundle and id, so the page names the same bundle every time.
 */
export const BUNDLED_KINDS: readonly KeptRowKind[] = ["camperChoices", "seats"];

/**
 * The most one row, one season's setup or one week may come to. Cloudflare says it stores 8 MB in one
 * (its limits page, read 2027-01-01; it said 2 MB before), and this is under either.
 */
export const MOST_STORED = 1_500_000;

/**
 * The most one save of the camp may come to, which the page looks at before it sends one and the Worker
 * holds to as it arrives. A 600-camper, 8-week camp with everything assigned and final is about 10 MB in
 * one save (cloudflare/bench/kept-camp.ts). Under the 32 MiB one call to the camp's object takes.
 */
export const MOST_SAVE_BYTES = 16 * 1024 * 1024;

export const bytesIn = (value: unknown): number =>
  new TextEncoder().encode(JSON.stringify(value)).length;

function small<T>(shape: Shape<T>): Shape<T> {
  return (value, at) => {
    const read = shape(value, at);
    return bytesIn(read) > MOST_STORED ? tooBig(at) : read;
  };
}

/** One object, taken as it is. */
const object: Shape<Record<string, unknown>> = (value, at) =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : // Refused as any other value that can't be read.
      (id(null, at), {});

const envelope = record({
  kind: oneOf(...KEPT_KINDS),
  id,
  bundle: orNull(id),
  /** The row whole, as it is now; null once it is deleted. */
  row: orNull(object)
});
const inForm = ofFormat(KEPT_FORMAT, "savedByNewerVersion", envelope);

const keptRow = small((value, at) => {
  const read = inForm(value, at);
  if (BUNDLED_KINDS.includes(read.kind) === (read.bundle === null)) {
    id(null, `${at}.bundle`);
  }
  if (read.row !== null && read.row["id"] !== read.id) {
    id(null, `${at}.row.id`);
  }
  if (read.row !== null && read.bundle !== null) {
    if (read.row["run"] !== read.bundle) {
      id(null, `${at}.row.run`);
    }
  }
  return { format: KEPT_FORMAT, ...read };
});
export type KeptCampRow = Of<typeof keptRow>;

export const keptSeason = record({ setup: seasonSetup, revision: text(100) });
export type KeptCampSeason = Of<typeof keptSeason>;

export const keptWeek = record({
  season: id,
  program: id,
  week: id,
  rev: whole(0, 1_000_000_000),
  option: orNull(whole(1, 9999)),
  notes: orNull(notes),
  days: list(day, MOST_DAYS)
});
export type KeptCampWeek = Of<typeof keptWeek>;

/** What a season's setup save answered, so the page knows that save when it is sent again. */
const setupSave = record({
  season: id,
  from: typed,
  print: text(100),
  answer: setupSaved
});

const words = {
  campWords: list(campWord, MANY),
  saves: list(setupSave, MANY)
};

/** What changed of the camp itself. The words and setup saves are few, and sent whole. */
const campChange = ofFormat(
  KEPT_FORMAT,
  "savedByNewerVersion",
  record({
    ...words,
    /** Added or changed, each whole. */
    seasons: list(small(keptSeason), 1000),
    schedules: list(small(keptWeek), MANY),
    /** A season taken away takes its weeks. */
    goneSeasons: list(id, 1000),
    goneSchedules: list(record({ season: id, program: id, week: id }), MANY)
  })
);

/**
 * Where the next piece of a camp too big for one reply starts: after this stored row, while the camp is
 * still at this revision (src/storage/kept-camp.ts).
 */
const nextPiece = record({
  revision: whole(0, Number.MAX_SAFE_INTEGER),
  after: record({
    kind: text(100),
    name: text(100),
    part: whole(0, MANY)
  })
});
export type NextPiece = Of<typeof nextPiece>;

/** What a page that has read the camp holds: with nothing newer, the answer is `{ "same": true }`. */
const heldByPage = record({
  revision: whole(0, Number.MAX_SAFE_INTEGER),
  putBack: orNull(text(100))
});
/** One run's seats and choices, while the camp is still at this revision. */
const oneRun = record({
  revision: whole(0, Number.MAX_SAFE_INTEGER),
  name: id
});
export const campToRead = record({
  what: oneOf("camp"),
  /**
   * The runs' seats and choices are left out, and named (`WholeCamp.apart`), to be asked for a run at a
   * time. A page made before this asks for the whole, and is given it.
   */
  apart: (value, at) => value !== undefined && yes(value, at),
  /**
   * A camp in pieces says how much of it each holds (`WholeCamp.has`). A page made before this refuses
   * what it didn't ask for, and isn't sent it.
   */
  counted: (value, at) => value !== undefined && yes(value, at),
  /** This run's alone. */
  run: (value, at) => (value === undefined ? null : oneRun(value, at)),
  held: (value, at) => (value === undefined ? null : heldByPage(value, at)),
  next: (value, at) => (value === undefined ? null : nextPiece(value, at))
});
export type CampToRead = Of<typeof campToRead>;

export const campSave = record({
  /** The camp's revision this was made from. */
  from: whole(0, Number.MAX_SAFE_INTEGER),
  /** This save's own id: the same one sent again is answered again, and done once. */
  saveId: id,
  /** Null when only rows changed. */
  camp: orNull(campChange),
  rows: list(keptRow, MANY)
});
export type CampSave = Of<typeof campSave>;

/**
 * One part of a camp file being opened, which replaces all the camp keeps. A camp of several summers is
 * more than one request may be, so it is sent as `of` parts, each the shape of a save and all with the
 * same `from` and `saveId`. Nothing changes until the last, and then all of it does.
 */
export const campOpen = record({
  /** From 0. */
  part: whole(0, 999),
  of: whole(1, 1000),
  save: campSave
});
export type CampOpen = Of<typeof campOpen>;

export interface WholeCamp {
  readonly revision: number;
  /**
   * A mark made anew each time the camp is put back to an earlier time, and absent until it first is. A
   * page that opened with another must be reloaded: what it counts by may come round again.
   */
  readonly putBack?: string;
  /** Null until anything of the camp itself was saved. */
  readonly camp: {
    /** The form of the words; a season or a week says its own, when it isn't 1. */
    readonly format: number;
    readonly campWords: Of<(typeof words)["campWords"]>;
    readonly saves: Of<(typeof words)["saves"]>;
    readonly seasons: readonly KeptCampSeason[];
    readonly schedules: readonly KeptCampWeek[];
  } | null;
  /** Every family's rows, in the order first kept. In a piece, that piece's. */
  readonly rows: readonly KeptCampRow[];
  /**
   * Both only when the camp is too big for one reply, and is given in pieces: where each row of this
   * piece comes among all of them, and, but for the last, where the next piece starts. The camp itself
   * comes with the first.
   */
  readonly places?: readonly number[];
  readonly next?: NextPiece;
  /**
   * Of a camp in pieces, how much of the families' rows is in this piece and, said with the first, in
   * all of them: by the characters stored, so a page can show how far it has come. Only when asked
   * (`counted`).
   */
  readonly has?: number;
  readonly of?: number;
  /** When it was asked for so: every run whose seats and choices there are, which are not in `rows`. */
  readonly apart?: readonly string[];
}
