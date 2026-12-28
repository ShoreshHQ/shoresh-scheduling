/**
 * The seats screen's board (screens/seats/board.ts) in the place of `lwc/electiveSeats/board.js`
 * (app/build.ts), for its files, its panels and its bar as for what draws it (board-view.ts). It puts
 * together what the board is told: the core's answers, which came with the run, and the words today's
 * files hold. `chosen`: those answers, which the panels and files read beside it.
 */
import { dayLabel } from "c/scheduleViews";
import { article, type Terms } from "c/terms";
import {
  awayWords,
  gapProblems,
  namedGiven,
  UNREAD
} from "todays/electiveSeats/chosenWords";
import { strayLocks } from "../../../screens/seats/asking.ts";
import { boardOf, type Board } from "../../../screens/seats/board.ts";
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

interface Told extends Board {
  readonly chosen: ReturnType<typeof chosenOf>;
}
export function buildBoard(run: Run<AnsweredView>, t: Terms): Told {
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
      stray: strayLocks(run),
      unread: UNREAD
    },
    { ...t, aIn: (term) => article(t.sIn(term)) },
    dayName
  );
  return { ...board, chosen };
}

export const problemSections = ({
  sections
}: Pick<Board, "sections">): Board["sections"] => sections;
export const needsLook = (board: Pick<Board, "needsLook">): boolean =>
  board.needsLook;
