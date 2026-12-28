/**
 * What stands under the bar of Elective Seats: each elective at each time with how many are there, or each
 * camper with where they are; or, in their place, why there are none yet. In words, ready to be drawn.
 */
import type { Board, Cell } from "./board.ts";
import type { SeatsState } from "./open-run.ts";
import type { SeatWords } from "./words.ts";

/** An elective at a time. */
export interface CellShown {
  /** The board's cell it opens. */
  readonly key: string;
  readonly spoken: string;
  /** Null where it isn't offered then: nothing opens. */
  readonly seats: {
    /** "13", or "Dropped" */
    readonly count: string;
    /** What follows it, smaller: "of 15", "had 4 of 6"; "" for no limit. */
    readonly of: string;
    /** One for each seat, filled for each camper; none where there are too many to tell apart. */
    readonly dots: readonly boolean[];
    readonly isDropped: boolean;
  } | null;
  /** Needs a look, and why; "" when the cell already says why. Null: it doesn't. */
  readonly look: string | null;
}
interface ElectiveShown {
  readonly id: string;
  readonly name: string;
  readonly subs: readonly string[];
  readonly cells: readonly CellShown[];
}
/** A camper at a time. */
export interface PlaceShown {
  readonly key: string;
  /** With no seat at a time that is theirs: read out, and on hover. */
  readonly noSeat: { readonly spoken: string; readonly title: string } | null;
  /** "" where the time isn't theirs. */
  readonly elective: string;
  /** " · 2nd" */
  readonly rank: string;
  readonly isLocked: boolean;
}
export interface GroupShown {
  readonly key: string;
  readonly name: string;
  readonly count: number;
  /** Its name and count as one: "Bunk 1, 2 campers", never "Bunk 12". */
  readonly spoken: string;
  /** The campers in no bunk. */
  readonly isNone: boolean;
  readonly campers: readonly {
    readonly id: string;
    readonly name: string;
    readonly cells: readonly PlaceShown[];
  }[];
}
/** The electives down the side, or the campers. */
export type By = "offering" | "camper";
/** In the board's place. */
export interface None {
  readonly is: "words";
  readonly why: "no-sets" | "no-run" | "no-times";
  readonly words: string;
}
export interface BoardShown {
  readonly is: "board";
  /** Locks that no longer fit: shown, never dropped (ELECT-6.4). */
  readonly stray: readonly {
    readonly seatId: string;
    readonly words: string;
    /** "Unlock Ada" */
    readonly unlock: string;
  }[];
  readonly rows:
    | {
        readonly by: "offering";
        readonly times: readonly {
          readonly key: string;
          readonly label: string;
          /** Which groups the time is for, on a line under it; "" when it says itself. */
          readonly groups: string;
        }[];
        readonly electives: readonly ElectiveShown[];
      }
    | {
        readonly by: "camper";
        readonly times: Board["camperTimes"];
        readonly groups: readonly GroupShown[];
      };
}
export type Shown = None | BoardShown;

/** More seats than this are only counted. */
const MOST_DOTS = 40;

function dotsOf({ count, seats }: Cell): boolean[] {
  const total = Math.max(count, seats ?? 0);
  return total > MOST_DOTS
    ? []
    : Array.from({ length: total }, (_, i) => i < count);
}

function lookOf(cell: Cell, words: SeatWords): string | null {
  if (cell.dropped !== null) {
    return "";
  }
  if (cell.over) {
    return `Over its ${words.pIn("Seats")}`;
  }
  return cell.below ? "Below its minimum" : null;
}

function cellShown(cell: Cell, words: SeatWords): CellShown {
  const { key, offering, column, count, seats, dropped } = cell;
  const at = `${offering.name}, ${column.words}`;
  if (!cell.offered) {
    return { key, spoken: `${at}: not offered`, seats: null, look: null };
  }
  const look = lookOf(cell, words);
  if (dropped !== null) {
    const had = `had ${String(dropped.had)} of ${String(dropped.needed)}`;
    return {
      key,
      spoken: `${at}: dropped, ${had}`,
      seats: { count: "Dropped", of: had, dots: [], isDropped: true },
      look
    };
  }
  const of = seats === null ? "" : `of ${String(seats)}`;
  const said = of === "" ? String(count) : `${String(count)} ${of}`;
  return {
    key,
    spoken: `${at}: ${said}${look === null ? "" : `, ${look.toLowerCase()}`}`,
    seats: { count: String(count), of, dots: dotsOf(cell), isDropped: false },
    look
  };
}

const byOffering = (board: Board, words: SeatWords) => ({
  by: "offering" as const,
  times: board.columns.map(({ key, label, groups, heading }) => ({
    key,
    label: heading ?? label,
    groups
  })),
  electives: board.offeringRows.map(({ offering, subs, cells }) => ({
    id: offering.id,
    name: offering.name,
    subs,
    cells: cells.map((cell) => cellShown(cell, words))
  }))
});

const byCamper = (board: Board, words: SeatWords) => ({
  by: "camper" as const,
  times: board.camperTimes,
  groups: board.camperSections.map(({ key, name, count, noBunk, rows }) => {
    const campers = count === 1 ? words.sIn("Camper") : words.pIn("Camper");
    return {
      key,
      name,
      count,
      spoken: `${name}, ${String(count)} ${campers}${noBunk ? ", needs a look" : ""}`,
      isNone: noBunk,
      campers: rows.map(({ camper, cells }) => ({
        id: camper.id,
        name: camper.name,
        cells: cells.map((cell) => ({
          key: cell.key,
          noSeat: cell.unplaced
            ? {
                spoken: `${camper.name}: no ${words.sIn("Seats")}`,
                title: `No ${words.sIn("Seats")} yet`
              }
            : null,
          elective: cell.name,
          rank: cell.words === "" ? "" : ` · ${cell.words}`,
          isLocked: cell.locked
        }))
      }))
    };
  })
});

/** What a run's board shows. `isDraft`: only a draft's locks can still be let go. */
export const boardShown = (
  board: Board,
  { by, isDraft }: { readonly by: By; readonly isDraft: boolean },
  words: SeatWords
): BoardShown => ({
  is: "board",
  stray: isDraft
    ? board.problems.stray.map(({ camper, seat }) => ({
        seatId: seat.id,
        words: `${camper.name}'s lock no longer applies.`,
        unlock: `Unlock ${camper.name}`
      }))
    : [],
  rows: by === "offering" ? byOffering(board, words) : byCamper(board, words)
});

/**
 * Why there is no board, or null when nothing is in its way. `hasNoTimes`: the run's schedule has none of
 * the set's electives, and nobody has a seat.
 */
export function whyNone(
  state: SeatsState<unknown, unknown>,
  hasNoTimes: boolean
): None | null {
  if (state.is !== "open") {
    return null;
  }
  const { noSets, run, at, sets, weeks, schedules } = state;
  if (noSets !== null) {
    return { is: "words", why: "no-sets", words: noSets };
  }
  if (run.is === "none") {
    return { is: "words", why: "no-run", words: run.words };
  }
  if (!hasNoTimes) {
    return null;
  }
  const named = (from: typeof sets, id: string | null): string | undefined =>
    from.find((one) => one.id === id)?.name;
  const set = named(sets, at.setId) ?? "";
  const week = named(weeks, at.weekId) ?? "";
  const schedule = named(schedules, at.scheduleId) ?? "schedule";
  return {
    is: "words",
    why: "no-times",
    words: `${set} isn't on ${week}'s ${schedule} yet.`
  };
}
