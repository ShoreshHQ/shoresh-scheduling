/** Today's own seat code, as its screen and its engine have it (lwc/electiveSeats, lwc/electiveEngine): for tests. */
import type { LinkedGiven } from "../app/core/given.ts";
import type { withLinkedGiven } from "../app/core/linked-given.ts";
import { LWC, todaysCode } from "./todays.ts";

export interface SeatIn {
  readonly camperId: string | null;
  readonly day: string | null;
  readonly blockId: string | null;
  readonly offeringId: string | null;
  readonly linkedChoiceId: string | null;
}
export interface AssignRequest {
  readonly runId: string;
  readonly revision: number;
  readonly seats: readonly SeatIn[];
  readonly dropped: readonly object[];
  readonly closedOfferingIds: readonly string[];
}
export interface EngineInput {
  readonly times: readonly { readonly id: string }[];
  readonly attendance?: Readonly<Record<string, readonly string[]>> | null;
}
export interface Placed {
  readonly seats: readonly {
    readonly camperId: string;
    readonly timeId: string;
    readonly activityId: string;
    readonly linkedChoiceId?: string;
  }[];
  readonly dropped: readonly object[];
}
export interface TodaysSeats {
  /** What the screen gives its engine for a run as it was opened, and what it then sends. */
  readonly inputOf: (view: object) => EngineInput;
  readonly requestOf: (view: object, placed: object) => AssignRequest;
  /** Today's whole answer to Assign seats, by its own engine. */
  readonly planSeats: (view: object) => AssignRequest;
  readonly assignSeats: (input: object) => Placed;
  /** What today's engine says became of the linked choices, from the same input. */
  readonly linkedGiven: (input: object) => LinkedGiven;
  /** All the seats screen shows of a run's choices: the board, each camper's panel, each time, the files. */
  readonly shown: (
    view: object,
    terms?: readonly object[],
    naming?: DayNaming | null
  ) => Shown;
  /** One section of what the seats screen's counter says ("split", "others"), in the camp's words. */
  readonly said: (
    view: object,
    section: string,
    terms?: readonly object[]
  ) => readonly (readonly [string, string])[];
}
export interface DayNaming {
  readonly numbered: boolean;
  readonly firstDay: number;
}
export interface Shown {
  readonly problems: Readonly<Record<string, unknown>>;
  readonly offerings: readonly object[];
  readonly campers: readonly {
    readonly rows: readonly {
      readonly cells: readonly { readonly words?: string }[];
    }[];
  }[];
  readonly counter: readonly object[];
  readonly panels: readonly {
    readonly none: boolean;
    readonly unreadable: boolean;
  }[];
  readonly times: readonly ({ readonly unread: string } | null)[];
  readonly report: readonly {
    readonly name: string;
    readonly rows: readonly unknown[][];
  }[];
  /** The campers' file; or why there is none. */
  readonly campersFile: readonly unknown[] | string;
  /** Each linked choice's seats that could go back to it. */
  readonly back: readonly unknown[];
}
/** The seats screen as the app's page has it: what it says of choices comes with the run, from the core. */
export interface SeatsOnThePage extends Pick<
  TodaysSeats,
  "said" | "shown" | "inputOf"
> {
  readonly withLinkedGiven: typeof withLinkedGiven;
  /** Does it in a season that says its days so. */
  readonly naming: <T>(
    days: DayNaming | null,
    does: () => Promise<T>
  ) => Promise<T>;
}

const SAID = `
export const said = (view, section, terms = []) => {
  const words = buildTerms(terms);
  return problemSections(buildBoard(reading.readRun(view), words), words)
    .filter(({ key }) => key === section)
    .flatMap(({ rows }) => rows.map(({ text, aside }) => [text, aside]));
};
`;
const SHOWN = `
import { setDayNaming } from "c/dayNames";
import * as asking from "${LWC}/electiveSeats/asking.js";
import { askedFor } from "${LWC}/electiveSeats/asked.js";
import { electiveAt } from "${LWC}/electiveSeats/time.js";
import { campersSheets, fullReportSheets, readDownload } from "${LWC}/electiveSeats/downloads.js";
import { whyNotBack } from "${LWC}/electiveSeats/takeBack.js";
export const inputOf = (view) => asking.engineInput(reading.readRun(view)).input;
export const shown = (view, terms = [], naming = null) => {
  setDayNaming(naming);
  try {
    const words = buildTerms(terms);
    const run = reading.readRun(view);
    const board = buildBoard(run, words);
    const { linkedUnchecked, ...problems } = board.problems;
    const download = readDownload({ view, weekName: "Week 1" }, words);
    let campersFile;
    try {
      campersFile = campersSheets(download);
    } catch (error) {
      campersFile = error.message;
    }
    const cells = board.offeringRows.flatMap((row) => row.cells);
    return structuredClone({
      problems: { ...problems, linkedUnchecked },
      offerings: board.offeringRows,
      campers: board.camperSections,
      counter: problemSections(board, words),
      panels: run.campers.map(({ id }) => askedFor(run, board.seatAt, id, words)),
      times: cells.map(({ key }) => electiveAt(run, board, key, words)),
      report: fullReportSheets(download),
      campersFile,
      back: (view.linkedChoices ?? []).flatMap((linked) =>
        run.campers.flatMap((camper) =>
          run.timesOf(camper).map((time) =>
            whyNotBack(view, {
              camperId: camper.id,
              day: time.day,
              blockId: time.blockId,
              before: null,
              after: { offeringId: linked.offeringId, linkedChoiceId: linked.id }
            })
          )
        )
      )
    });
  } finally {
    setDayNaming(null);
  }
};
`;
const ENTRY = `
export { assignSeats, linkedGiven } from "c/electiveEngine";
import { buildTerms } from "c/terms";
import { buildBoard, problemSections } from "${LWC}/electiveSeats/board.js";
import * as reading from "${LWC}/electiveSeats/reading.js";
export const requestOf = (view, placed) => asking.assignRequest(reading.readRun(view), placed);
export const planSeats = (view) => asking.planSeats(view);
${SAID}${SHOWN}`;
const ON_THE_PAGE = `
import { buildTerms } from "c/terms";
import { buildBoard, problemSections } from "${LWC}/electiveSeats/board.js";
import * as reading from "${LWC}/electiveSeats/reading.js";
export { withLinkedGiven } from "${LWC}/../../../../cloudflare/app/core/linked-given.ts";
export const naming = async (days, does) => {
  setDayNaming(days);
  try {
    return await does();
  } finally {
    setDayNaming(null);
  }
};
${SAID}${SHOWN}`;

export const todaysSeats = (): Promise<TodaysSeats> =>
  todaysCode(ENTRY) as Promise<TodaysSeats>;
export const seatsOnThePage = (): Promise<SeatsOnThePage> =>
  todaysCode(ON_THE_PAGE, true) as Promise<SeatsOnThePage>;
