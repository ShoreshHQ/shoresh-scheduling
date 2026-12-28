/**
 * The seats screen's board (screens/seats/board.ts) in the place of `lwc/electiveSeats/board.js`
 * (app/build.ts), in the shape today's screen draws and its files are made from. It puts together what
 * the board is told: the core's answers, which came with the run, and the words today's files hold. It
 * goes when the board is drawn by the typed page.
 */
import { dayLabel } from "c/scheduleViews";
import { article, type Terms } from "c/terms";
import { locksOf } from "todays/electiveSeats/asking";
import {
  awayWords,
  gapProblems,
  namedGiven,
  UNREAD
} from "todays/electiveSeats/chosenWords";
import {
  boardOf,
  type Board,
  type Cell
} from "../../../screens/seats/board.ts";
import type { ElectiveTime, Run } from "../../../screens/seats/reading.ts";
import * as words from "../../../screens/seats/words.ts";
import { chosenOf, type AnsweredView } from "../core/chosen.ts";
import { givenOf } from "../core/given.ts";

export const { ordinal } = words;
const dayName: words.SaysDay = (date) => {
  const { label, short } = dayLabel(date);
  return { long: label, short };
};
export const timeLabel = (time: ElectiveTime): string =>
  words.timeLabel(time, dayName);
export const timeWords = (time: ElectiveTime): string =>
  words.timeWords(time, dayName);

// A roster's dots: one per seat, up to this many; beyond, the count alone says it.
const MAX_DOTS = 40;
const dotsOf = ({ offered, dropped, count, seats }: Cell): object[] => {
  const total = Math.max(count, seats ?? 0);
  return !offered || dropped || total > MAX_DOTS
    ? []
    : Array.from({ length: total }, (_, i) => ({
        key: `d${String(i)}`,
        className: i < count ? "dot dot_on" : "dot"
      }));
};
const drawn = (cell: Cell): object => ({
  ...cell,
  text: cell.offered ? "" : "Not offered",
  of:
    cell.offered && cell.dropped === null && cell.seats !== null
      ? `of ${String(cell.seats)}`
      : "",
  look: cell.over || cell.below || cell.dropped !== null,
  dots: dotsOf(cell)
});

interface Drawn extends Omit<Board, "offeringRows" | "problems"> {
  readonly offeringRows: readonly object[];
  readonly problems: object;
  readonly chosen: ReturnType<typeof chosenOf>;
}
export function buildBoard(run: Run<AnsweredView>, t: Terms): Drawn {
  const chosen = chosenOf(run);
  const given = namedGiven(run, chosen.linked, givenOf(run));
  const board = boardOf(
    run,
    {
      known: chosen.known,
      rankAt: chosen.rankAt,
      isUnreadable: (camperId) => chosen.of(camperId).outcome === "unreadable",
      unmatched: run.campers.flatMap(({ id }) =>
        chosen
          .of(id)
          .choices.filter(({ away }) => away)
          .map((one) => ({ camperId: id, text: awayWords(one, t) }))
      ),
      uncovered: chosen.uncovered,
      linked: [...gapProblems(run, chosen), ...given.problems],
      split: given.split,
      unchecked: given.unchecked,
      stray: locksOf(run).stray,
      unread: UNREAD
    },
    { ...t, aIn: (term) => article(t.sIn(term)) },
    dayName
  );
  return {
    ...board,
    // The report reads what these had and needed beside the elective.
    problems: {
      ...board.problems,
      dropped: board.problems.dropped.map((one) => ({
        ...one,
        ...one.dropped
      })),
      belowMinimum: board.problems.belowMinimum.map((one) => ({
        ...one,
        minimum: one.offering.minimum
      }))
    },
    offeringRows: board.offeringRows.map((row) => ({
      ...row,
      key: row.offering.id,
      name: row.offering.name,
      subs: row.subs.map((text, i) => ({ key: `s${String(i)}`, text })),
      cells: row.cells.map(drawn)
    })),
    chosen
  };
}

export const problemSections = ({
  sections
}: Pick<Board, "sections">): Board["sections"] => sections;
export const needsLook = (board: Pick<Board, "needsLook">): boolean =>
  board.needsLook;
/** The files say these as the counter does. */
export const splitWords = ({ text }: { readonly text: string }): string => text;
export const uncoveredWords = splitWords;
