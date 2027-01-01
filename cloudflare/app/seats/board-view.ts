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
  readonly open: { readonly state: SeatsState<unknown, unknown> };
  reading: boolean;
  loadSituation(): Promise<void>;
  openVersion(version: string): Promise<void>;
  whereShown(): string;
}
/** The same things again: what was made of them is the same too. */
const isSame = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((one, i) => one === b[i]);

/** Being read with nothing to show yet, or not read at all. */
function comingOf(state: SeatsState<unknown, unknown>): {
  readonly isWaiting: boolean;
  readonly isLost: boolean;
} {
  const run = state.is === "open" ? state.run.is : state.is;
  return { isWaiting: run === "reading", isLost: run === "notRead" };
}

const NOTHING_YET: Now = {
  isWaiting: false,
  isLost: false,
  rows: 0,
  holdsCursor: false,
  waiting: "",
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
    declare reading: boolean;
    declare readonly busy: boolean;
    declare readonly editable: boolean;
    declare readonly isCommitted: boolean;
    declare readonly hasNoTimes: boolean;
    declare readonly template: Room;
    declare readonly _setup: {
      readonly season?: object | null;
      readonly electives?: {
        readonly offerings?: readonly Readonly<Record<string, unknown>>[];
      };
    } | null;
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
    /** Asked again by hand: the place waits until it is answered. */
    #isAsking = false;
    /** Once asked by hand, the place can go on holding the cursor. */
    #hasAsked = false;
    readonly #presses: Presses = {
      again: () => {
        const { state } = this.open;
        const asked =
          state.is === "notRead"
            ? this.loadSituation()
            : state.is === "open" && state.run.is === "notRead"
              ? this.openVersion(state.run.id)
              : null;
        if (asked === null) {
          return;
        }
        this.#isAsking = true;
        this.#hasAsked = true;
        this.reading = true;
        const board = this.template.querySelector('[data-id="board"]');
        (
          board?.querySelector('[data-id="work"]') as HTMLElement | null
        )?.focus();
        void asked.finally(() => {
          this.#isAsking = false;
          // Nothing it draws from may have changed since the answer came: this has it drawn again.
          this.reading = true;
          this.reading = comingOf(this.open.state).isWaiting;
        });
      },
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

    /** How many rows the board will have: the set's offerings, or for its campers a screenful. */
    #rowsComing(): number {
      const { state } = this.open;
      if (state.is !== "open" || this.viewMode === "camper") {
        return 40;
      }
      const set = (this._setup?.electives?.offerings ?? []).filter(
        (one) => one["ElectiveSet__c"] === state.at.setId && !one["Proposed__c"]
      );
      return set.length || 5;
    }

    /** Read as the screen is drawn, so that it is drawn again when any of this changes. */
    override render(): unknown {
      const { board, run, viewMode, isCommitted, openAsked } = this;
      const none = whyNone(this.openNow, this.hasNoTimes);
      // Before there is a season, or where the screen says why there is no board, there is nothing to wait for.
      const coming =
        this._setup?.season && none === null
          ? comingOf(this.open.state)
          : { isWaiting: false, isLost: false };
      const isWaiting = coming.isWaiting || (this.#isAsking && none === null);
      const isLost = coming.isLost && !this.#isAsking;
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
        holdsCursor: this.#hasAsked,
        isWaiting,
        isLost,
        waiting: `Loading ${this.t.pIn("Seats")}`,
        rows: this.#rowsComing(),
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
      const { isWaiting, isLost, isReading, canUnlock, isBusy, asked } = now;
      const drawn = [
        now.rows,
        now.holdsCursor,
        isWaiting,
        isLost,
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
