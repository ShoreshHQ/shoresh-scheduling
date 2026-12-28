/**
 * What the elective files hold, once a run is final: Rosters, Camper Schedules, the Full Report and
 * Campers (to edit and import again), and the rosters on paper. Made from a final run as the door reads it
 * for them (`runDownload`: its seats with the names kept at Finalize, and its bunks' week from the version
 * kept then), so a final run's files never change (ELECT-5.6). Every text cell goes through the
 * spreadsheet-formula guard; a parent's comment is never in a file (ADR 0018 choice 3); a file's name
 * carries the set and the week, never a child's.
 *
 * `readFiles` is what every file shares. `file-kinds.ts` makes one: `rosters.ts`, `camper-schedules.ts`,
 * `full-report.ts` and `campers-file.ts` each say what theirs holds. `filing.ts` sends them. What a
 * place gives are the words other screens share (`FileSays`): the formula guard, days and clocks.
 */
import type { Board } from "./board.ts";
import {
  bunkName,
  type Camper,
  type Run,
  type RunView,
  type Seat
} from "./reading.ts";
import type { SeatTerm, SeatWords } from "./words.ts";

/** What the files call, beside what the screens do (the camp's own word for each, as `SeatWords` has it). */
export type FileTerm = SeatTerm | "Activity" | "Length";
export interface FileWords {
  readonly s: (term: FileTerm) => string;
  readonly p: (term: FileTerm) => string;
  readonly sIn: (term: FileTerm) => string;
  readonly pIn: (term: FileTerm) => string;
  readonly sFirst: (term: FileTerm) => string;
  readonly pFirst: (term: FileTerm) => string;
}
/** The words a screen has, for the files: it can say every term these ask for. */
export const wordsOfFiles = (words: SeatWords): FileWords =>
  words as unknown as FileWords;

/** A cell: text, or a number. */
export type Cell = string | number;
export interface Sheet {
  readonly name: string;
  readonly rows: readonly (readonly Cell[])[];
  /** Each column's width in characters. */
  readonly widths: readonly number[];
}

/** A choice as the camp kept it. */
export interface SavedChoice {
  /** A linked choice's id. */
  readonly l?: string | null | undefined;
  /** An activity's id, and its name when it was kept. */
  readonly a?: string | null | undefined;
  readonly n?: string | null | undefined;
  /** The day and time block it names; blank for the whole week. */
  readonly d?: string | null | undefined;
  readonly p?: string | null | undefined;
  /** "unordered": one of several in no order. */
  readonly k?: string | null | undefined;
  readonly r?: number | string | null | undefined;
}
/** What was read of the campers' choices, which the files read beside the board. */
export interface FilesChosen {
  /** False when the core gave no answer. */
  readonly known: boolean;
  readonly of: (camperId: string) => {
    readonly outcome: "none" | "some" | "unreadable";
    readonly choices: readonly { readonly choice: SavedChoice }[];
  };
}
export type FilesBoard = Board & { readonly chosen: FilesChosen };

/** What a run's seats were kept as when it was finalized. */
export interface KeptSeat extends Seat {
  /** The offering's name then; the live one before. */
  readonly activityName?: string | null | undefined;
  /** The bunk's name then. */
  readonly groupName?: string | null | undefined;
}
export interface FilesView extends RunView {
  readonly run: {
    readonly id: string;
    readonly name: string;
    readonly finalizedAt: string | null;
    readonly finalizedBy: string | null;
  };
  readonly setName?: string | null | undefined;
  /** Where the choices came from. */
  readonly sourceFile?: string | null | undefined;
  readonly scheduleChanged: boolean;
  readonly seats: readonly KeptSeat[];
  readonly linkedChoices: readonly {
    readonly id: string;
    readonly name: string;
    readonly offeringId: string;
  }[];
  readonly campers: readonly {
    readonly id: string;
    readonly name: string;
    readonly groupId: string | null;
    readonly choices: string | null;
    readonly camperNumber?: string | null | undefined;
  }[];
}
/** What the door answers for the files, `runDownload`. */
export interface Download<View extends FilesView = FilesView> {
  readonly view: View;
  readonly weekName?: string | null | undefined;
  /** The week as the version kept at Finalize has it, a day at a time. */
  readonly days?:
    | readonly {
        readonly day: string;
        readonly blocks?:
          | readonly {
              readonly id: string;
              readonly name: string;
              readonly startTime: string | null;
            }[]
          | undefined;
        readonly bunks?:
          | readonly {
              readonly groupId: string;
              readonly cells?:
                | readonly {
                    readonly blockId: string;
                    readonly name: string;
                    readonly blocks: number;
                    readonly thisSet: boolean;
                  }[]
                | undefined;
            }[]
          | undefined;
      }[]
    | undefined;
}

/** What a place gives that other screens say too. */
export interface FileSays {
  /** A text cell made safe to open in a spreadsheet program (c/lists `sanitizeCell`). */
  readonly guard: (cell: Cell) => Cell;
  /** A day as a file says it: "Monday". */
  readonly day: (date: string) => string;
  /** "09:00" as "9:00". */
  readonly clock: (hhmm: string) => string;
  /** "Jul 3". */
  readonly shortDate: (value: string) => string;
  /** A time in full: "Tuesday 12:30". */
  readonly timeWords: (time: Run["times"][number]) => string;
  /** What Bring in choices makes of a column heading: how it uses it, or null. */
  readonly headingUse: (heading: string) => string | null;
  /** A sheet name as Excel takes it (c/lists `sheetName`): none of : \\ / ? * [ ], 31 letters at most. */
  readonly sheetName: (name: string) => string;
  /** "Choices couldn't be read". */
  readonly unread: string;
}

/** What every file shares, worked out once for a run. */
export interface FilesRead {
  readonly download: Download;
  readonly view: FilesView;
  readonly run: Run<FilesView>;
  readonly board: FilesBoard;
  readonly words: FileWords;
  readonly says: FileSays;
  readonly setName: string;
  readonly weekName: string;
  /** "Chugim · Week 3 · Final Oct 14" */
  readonly header: string;
  readonly offeringName: (seat: Seat | undefined) => string;
  readonly bunkOf: (camper: Camper, seat: Seat | undefined) => string;
  /** Bunk order, then name: how a counsellor's roster and the camper files list campers. */
  readonly byBunkThenName: (a: Camper, b: Camper) => number;
}

/** Code units, as a spreadsheet sorts text. */
export const compareText = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0;
export const lower = ({ name }: Camper): string => (name || "").toLowerCase();
export const guarded = (
  rows: readonly (readonly Cell[])[],
  { guard }: FileSays
): Cell[][] => rows.map((row) => row.map(guard));

export function readFiles(
  download: Download,
  run: Run<FilesView>,
  board: FilesBoard,
  words: FileWords,
  says: FileSays
): FilesRead {
  const { view } = download;
  const setName = view.setName ?? "";
  const weekName = download.weekName ?? "";
  const when = says.shortDate(view.run.finalizedAt ?? "");
  const offeringName = (seat: Seat | undefined): string => {
    const kept = (seat as KeptSeat | undefined)?.activityName;
    if (kept) {
      return kept;
    }
    return seat === undefined
      ? ""
      : (run.offeringById.get(seat.offeringId)?.name ?? "");
  };
  const noBunk = `No ${words.sIn("Group")}`;
  /** As it was finalized on their seat, else as the run has it; its division where two share the name (DIV-1.5). */
  const bunkOf = (camper: Camper, seat: Seat | undefined): string => {
    const kept = (seat as KeptSeat | undefined)?.groupName;
    if (kept) {
      return bunkName(run, kept, camper.groupId);
    }
    return camper.group
      ? bunkName(run, camper.group.name, camper.groupId)
      : noBunk;
  };
  const order = new Map([...run.groups.keys()].map((id, i) => [id, i]));
  const place = ({ groupId }: Camper): number =>
    groupId !== null && order.has(groupId) ? (order.get(groupId) ?? 0) : 1e6;
  return {
    download,
    view,
    run,
    board,
    words,
    says,
    setName,
    weekName,
    header: [setName, weekName, when ? `Final ${when}` : "Final"]
      .filter(Boolean)
      .join(" · "),
    offeringName,
    bunkOf,
    byBunkThenName: (a, b) =>
      place(a) - place(b) ||
      compareText(lower(a), lower(b)) ||
      compareText(a.id, b.id)
  };
}

/** What a file is about, in its name: "Chugim Week 3 rosters" (the set and the week, no child). */
export const titleOf = (read: FilesRead, what: string): string =>
  `${read.setName} ${read.weekName} ${what}`;
