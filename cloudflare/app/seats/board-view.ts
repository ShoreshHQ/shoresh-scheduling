/**
 * The seats screen's board, drawn here (board-drawn.ts) in the place of `lwc/electiveSeats/boardView.js`
 * (app/build.ts). What a press does is still today's screen's.
 */
import type { LightningElement } from "lwc";
import { article, type Terms } from "c/terms";
import { askedFor } from "todays/electiveSeats/asked";
import type { Board } from "../../../screens/seats/board.ts";
import type { SeatsState } from "../../../screens/seats/open-run.ts";
import type { Run } from "../../../screens/seats/reading.ts";
import {
  boardShown,
  whyNone,
  type By,
  type Shown
} from "../../../screens/seats/shown.ts";
import { redraw } from "../../page/redraw.ts";
import type { AnsweredView } from "../core/chosen.ts";
import { boardParts, type Now, type Presses } from "./board-drawn.ts";
import { BarView } from "./bar-view.ts";
import type { Room } from "./heading.ts";

/** Which run is open (which-run.ts). */
interface Screen extends LightningElement {
  readonly openNow: SeatsState<unknown, unknown>;
  whereShown(): string;
}
/** The same things again: what was made of them is the same too. */
const isSame = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((one, i) => one === b[i]);

const NOTHING_YET: Now = {
  isReading: false,
  canUnlock: false,
  isBusy: false,
  asked: null
};

const Drawn = (Base: new () => Screen) =>
  class extends Base {
    declare readonly t: Terms;
    declare readonly run: Run<AnsweredView> | null;
    declare readonly board: Board | null;
    declare readonly viewMode: By;
    declare readonly openAsked: string | null;
    declare readonly reading: boolean;
    declare readonly busy: boolean;
    declare readonly editable: boolean;
    declare readonly isCommitted: boolean;
    declare readonly hasNoTimes: boolean;
    declare readonly template: Room;
    declare openTime: (cell: string) => void;
    declare toggleAsked: (camperId: string) => void;
    declare closeAsked: (camperId: string, isBack: boolean) => void;
    declare unlockStray: (seatId: string) => Promise<void>;

    #shown: Shown | null = null;
    #asked: Now["asked"] = null;
    /** What those were made of; the camp's other words make another board. */
    #of: readonly unknown[] = [];
    #now: Now = NOTHING_YET;
    #isByCamper = false;
    /** What was last drawn, and where. */
    #drawn: readonly unknown[] = [];
    readonly #presses: Presses = {
      cell: (key) => {
        this.openTime(key);
      },
      name: (camperId) => {
        this.toggleAsked(camperId);
      },
      closed: (camperId, isBack) => {
        this.closeAsked(camperId, isBack);
      },
      unlock: (seatId) => {
        void this.unlockStray(seatId);
      }
    };

    /** Read as the screen is drawn, so that it is drawn again when any of this changes. */
    override render(): unknown {
      const { board, run, viewMode, isCommitted, openAsked } = this;
      const none = whyNone(this.openNow, this.hasNoTimes);
      const of = [none?.words, board, viewMode, isCommitted, openAsked];
      if (!isSame(of, this.#of)) {
        this.#of = of;
        this.#shown =
          none ??
          (board &&
            boardShown(
              board,
              { by: viewMode, isDraft: isCommitted },
              { ...this.t, aIn: (term) => article(this.t.sIn(term)) }
            ));
        this.#asked =
          openAsked !== null && board !== null && run !== null
            ? {
                camperId: openAsked,
                is: askedFor(run, board.seatAt, openAsked, this.t)
              }
            : null;
      }
      this.#isByCamper = viewMode === "camper";
      this.#now = {
        isReading: this.reading,
        canUnlock: this.editable,
        isBusy: this.busy,
        asked: this.#asked
      };
      return super.render();
    }
    /** Drawn with the pickers, before the cursor goes to anything on it. */
    override whereShown(): string {
      const at = this.template.querySelector('[data-id="board"]');
      const [shown, now, isByCamper] = [
        this.#shown,
        this.#now,
        this.#isByCamper
      ];
      const { isReading, canUnlock, isBusy, asked } = now;
      const drawn = [
        at,
        shown,
        isByCamper,
        isReading,
        canUnlock,
        isBusy,
        asked
      ];
      if (at !== null && !isSame(drawn, this.#drawn)) {
        at.style.display = "contents";
        redraw(at, boardParts(shown, isByCamper, now, this.#presses));
      }
      this.#drawn = drawn;
      return super.whereShown();
    }
  };

/** The board and the bar, which today's html drew together. */
export const BoardView = (Base: new () => Screen) => BarView(Drawn(Base));
