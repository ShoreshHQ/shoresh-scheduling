/** Today's own seat code, as its screen and its engine have it (lwc/electiveSeats, lwc/electiveEngine): for tests. */
import path from "node:path";
import type { LinkedGiven } from "../app/core/given.ts";
import type { Placed as CoresPlaced } from "../../screens/seats/asking.ts";
import type { RunView } from "../../screens/seats/reading.ts";
import type { withLinkedGiven } from "../app/core/linked-given.ts";
import { CORES_CHOICES, LWC, ON_THE_PAGE, todaysCode } from "./todays.ts";

const REPO = path.resolve(import.meta.dirname, "../..");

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
  readonly problems: Readonly<Record<string, readonly unknown[]>> & {
    readonly stray: readonly { readonly seat: { readonly id: string } }[];
    readonly noSeats: readonly { readonly id: string }[];
  };
  readonly needsLook: boolean;
  readonly offerings: readonly {
    readonly offering: { readonly id: string };
    readonly subs: readonly string[];
    readonly cells: readonly {
      readonly seats: number | null;
      readonly key: string;
      readonly offered: boolean;
      readonly count: number;
    }[];
  }[];
  readonly campers: readonly {
    readonly name: string;
    readonly noBunk: boolean;
    readonly rows: readonly {
      readonly cells: readonly { readonly words?: string }[];
    }[];
  }[];
  readonly counter: readonly {
    readonly key: string;
    readonly head: string;
    readonly rows: readonly { readonly text: string; readonly aside: string }[];
  }[];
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
/** A made-up run as the door answers it but for `limit`, which is the core's, and how its camp says things. */
export interface DrawnRun {
  readonly view: RunView;
  readonly words: readonly object[];
  readonly naming: DayNaming | null;
}
/** The seats screen as the app's page has it: what it says of choices comes with the run, from the core, and its board is typed. */
export interface SeatsOnThePage extends Pick<
  TodaysSeats,
  "said" | "shown" | "inputOf"
> {
  /** All of Assign Seats, as today's files ask and send it, the seats placed by `answerTo`. */
  readonly asks: (
    view: object,
    answerTo: (input: object) => unknown
  ) => {
    readonly input: { readonly saved: object };
    readonly stray: readonly object[];
    readonly linked: object;
    readonly placed: CoresPlaced;
    readonly request: object;
    readonly moved: readonly object[];
  };
  readonly withLinkedGiven: typeof withLinkedGiven;
  readonly runViewOfSeed: (seed: number) => DrawnRun;
  /** Does it in a season that says its days so. */
  readonly naming: <T>(
    days: DayNaming | null,
    does: () => Promise<T>
  ) => Promise<T>;
}

/** The same exports, from the seats screen's files with these in the place of its own. */
const entry = (instead: Readonly<Record<string, string>>): string => {
  const at = (file: string): string => {
    const ours = instead[file];
    return JSON.stringify(
      ours === undefined ? `${LWC}/electiveSeats/${file}.js` : `${REPO}/${ours}`
    );
  };
  return `
import { setDayNaming } from "c/dayNames";
import { buildTerms } from "c/terms";
import * as asking from ${at("asking")};
import { askedFor } from ${at("asked")};
import { buildBoard, needsLook, problemSections } from ${at("board")};
import { campersSheets, fullReportSheets, readDownload, rosterPages } from ${at("downloads")};
import * as reading from ${at("reading")};
${
  instead["reading"] === undefined
    ? `import { whyNotBack } from ${at("takeBack")};`
    : `import * as byHand from "${REPO}/screens/seats/by-hand.ts";
import { isStillLinked } from "${REPO}/cloudflare/app/core/chosen.ts";
const whyNotBack = (view, { before, after, ...at }) => {
  const run = reading.readRun(view);
  const seat = (one) => ({ offeringId: null, linkedChoiceId: null, locked: false, byHand: false, ...one });
  return byHand.whyNotBack(run, at, { from: seat(before), to: seat(after) }, (one) => isStillLinked(run, one));
};`
}
import { askedAt, electiveAt } from ${at("time")};
export { runViewOfSeed } from "${REPO}/rulebook/differential/boardCamps.js";
export { assignSeats, linkedGiven } from "c/electiveEngine";
export { withLinkedGiven } from "${REPO}/cloudflare/app/core/linked-given.ts";
export const naming = async (days, does) => {
  setDayNaming(days);
  try {
    return await does();
  } finally {
    setDayNaming(null);
  }
};
export const requestOf = (view, placed) => asking.assignRequest(reading.readRun(view), placed);
export const planSeats = (view) => asking.planSeats(view);
export const asks = (view, answerTo) => {
  const run = reading.readRun(view);
  const { input, stray } = asking.engineInput(run);
  const placed = answerTo(input);
  const request = asking.assignRequest(run, placed);
  return { input, stray, linked: asking.linkedQuestion(run), placed, request, moved: asking.movedOf(run, request) };
};
export const inputOf = (view) => asking.engineInput(reading.readRun(view)).input;
export const said = (view, section, terms = []) => {
  const words = buildTerms(terms);
  return problemSections(buildBoard(reading.readRun(view), words), words)
    .filter(({ key }) => key === section)
    .flatMap(({ rows }) => rows.map(({ text, aside }) => [text, aside]));
};
/** What a cell of the board gives the screen; what isn't so may be false or left out. */
const cellShown = ({ key, column, offering, offered, count, seats, dropped, over, below, roster }) => ({
  key, column, offering, count, seats, roster,
  offered: !!offered, over: !!over, below: !!below, dropped: dropped || null
});
const camperCellShown = ({ key, attends, unplaced, name, words, locked }) => ({
  key, attends: !!attends, unplaced: !!unplaced, name: name || "", words: words || "", locked: !!locked
});
const problemsShown = (board) => {
  const p = board.problems;
  return {
    unplaced: p.unplaced,
    dropped: p.dropped.map(({ offering, column, dropped }) => ({ offering, column, ...dropped })),
    belowMinimum: p.belowMinimum.map(({ offering, column, count }) => ({ offering, column, count })),
    overSeats: p.overSeats.map(({ offering, column, count, seats }) => ({ offering, column, count, seats })),
    stray: p.stray,
    noSeats: p.noSeats,
    noOfferings: p.noOfferings,
    linked: p.linked.map(({ key, ids, name, text }) => ({ key, ids, name, text })),
    split: p.split.map((one) => ({
      camper: one.camper, linkedChoiceId: one.linkedChoiceId, name: one.name, reason: one.reason,
      words: one.text, when: (board.columnByKey.get(one.timeKey) || {}).words || ""
    })),
    uncovered: p.uncovered.map((one) => ({
      camper: one.camper, linkedChoiceId: one.linkedChoiceId, words: one.text
    })),
    unreadable: p.unreadable,
    unmatched: p.unmatched
  };
};
export const shown = (view, terms = [], naming = null) => {
  setDayNaming(naming);
  try {
    const words = buildTerms(terms);
    const run = reading.readRun(view);
    const board = buildBoard(run, words);
    const download = readDownload({ view, weekName: "Week 1" }, words);
    let campersFile;
    try {
      campersFile = campersSheets(download);
    } catch (error) {
      campersFile = error.message;
    }
    const cells = board.offeringRows.flatMap((row) => row.cells);
    const times = cells.map(({ key }) => electiveAt(run, board, key, words));
    return structuredClone({
      run: {
        campers: run.campers,
        times: run.campers.map((one) => run.timesOf(one).map(({ key }) => key)),
        apart: run.campers.map(({ id }) => reading.toldApart(run, words).get(id) || "")
      },
      problems: problemsShown(board),
      needsLook: !!needsLook(board),
      columns: board.columns,
      camperTimes: board.camperTimes,
      placed: board.counter,
      seatAt: [...board.seatAt],
      offerings: board.offeringRows.map(({ offering, subs, cells }) => ({
        // Today's keeps each with a key, for its html.
        offering, subs: subs.map((sub) => sub.text ?? sub), cells: cells.map(cellShown)
      })),
      campers: board.camperSections.map((section) => ({
        ...section,
        rows: section.rows.map((row) => ({ ...row, cells: row.cells.map(camperCellShown) }))
      })),
      counter: problemSections(board, words).map(({ key, head, rows }) => ({
        key, head, rows: rows.map(({ key, text, aside, target }) => ({ key, text, aside, target }))
      })),
      panels: run.campers.map(({ id }) => askedFor(run, board.seatAt, id, words)),
      times,
      panelsThen: times.flatMap((at) =>
        at === null ? [] : run.campers.slice(0, 2).map(({ id }) => askedAt(run, board, id, at, words))
      ),
      rosters: rosterPages(download),
      report: fullReportSheets(download),
      campersFile,
      back: [{ id: null }, ...(view.linkedChoices ?? [])].flatMap((linked) =>
        view.offerings.flatMap((offering) =>
          run.campers.slice(0, 3).flatMap((camper) =>
            run.timesOf(camper).map((time) =>
              whyNotBack(view, {
                camperId: camper.id,
                day: time.day,
                blockId: time.blockId,
                before: null,
                after: { offeringId: offering.id, linkedChoiceId: linked.id }
              })
            )
          )
        )
      )
    });
  } finally {
    setDayNaming(null);
  }
};
`;
};

export const todaysSeats = (): Promise<TodaysSeats> =>
  todaysCode(entry({})) as Promise<TodaysSeats>;
/** The page as it was before its board was typed: today's board, given the core's reading of the choices. */
export const seatsBeforeTyped = (): Promise<SeatsOnThePage> =>
  todaysCode(entry(CORES_CHOICES), CORES_CHOICES) as Promise<SeatsOnThePage>;
export const seatsOnThePage = (): Promise<SeatsOnThePage> =>
  todaysCode(entry(ON_THE_PAGE), ON_THE_PAGE) as Promise<SeatsOnThePage>;
