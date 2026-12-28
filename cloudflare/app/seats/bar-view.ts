/**
 * The bar of Elective Seats (screens/seats/bar.ts), drawn here (bar-drawn.ts) in the places today's html
 * leaves for it (app/build.ts, CUT). What a press does is still today's screen's: its own functions are
 * called with what its html would have given them.
 */
import type { LightningElement } from "lwc";
import { shortDate, type Terms } from "c/terms";
import type { Moved } from "../../../screens/seats/asking.ts";
import {
  barOf,
  type Bar,
  type By,
  type DownloadRow,
  type RunOn,
  type TakeBack,
  type Version
} from "../../../screens/seats/bar.ts";
import type { Board } from "../../../screens/seats/board.ts";
import type { Run } from "../../../screens/seats/reading.ts";
import { redraw } from "../../page/redraw.ts";
import type { AnsweredView, Chosen } from "../core/chosen.ts";
import { mainParts, middleParts, type Presses } from "./bar-drawn.ts";
import type { Room } from "./heading.ts";

/** What today's screen holds of the run on screen, beside what the types say of it. */
interface Opened {
  readonly run: {
    readonly status: string;
    readonly name: string;
    readonly finalizedAt?: string | null;
    readonly finalizedBy?: string | null;
  };
  readonly assigned?: boolean;
  readonly scheduleChanged?: boolean;
  readonly times?: readonly unknown[];
  readonly seats?: readonly unknown[];
}
/** What a key says of Undo or Redo. */
interface Keys {
  readonly shortcuts: string;
  readonly hint: string;
}
interface Screen extends LightningElement {
  whereShown(): string;
  placeCursor(): void;
}

export const BarView = (Base: new () => Screen) =>
  class extends Base {
    declare readonly t: Terms;
    declare focusAfter: string | readonly string[] | null;
    declare readonly barFit: { readonly fit: () => void };
    declare readonly view: Opened | null;
    declare readonly run: Run<AnsweredView> | null;
    declare readonly board: (Board & { readonly chosen: Chosen }) | null;
    declare readonly viewMode: By;
    declare readonly readOnly: boolean;
    declare readonly busy: boolean;
    declare readonly saveProgress: {
      readonly done: number;
      readonly total: number;
    } | null;
    declare readonly moved: Readonly<Record<string, readonly Moved[]>>;
    declare readonly runId: string | null;
    declare readonly runsHere: readonly Version[];
    declare readonly showsPickers: boolean;
    declare readonly cannotUndo: boolean;
    declare readonly cannotRedo: boolean;
    declare readonly undoTitle: string;
    declare readonly redoTitle: string;
    declare readonly undoKeys: Keys;
    declare readonly redoKeys: Keys;
    declare readonly downloadRows: readonly DownloadRow[];
    declare readonly template: Room;
    declare showView: (by: By) => void;
    declare openTime: (cell: string, camperId: string) => void;
    declare handleBuildMenu: (event: { detail: { value: string } }) => void;
    declare handleProblem: (event: {
      currentTarget: { dataset: { key: string } };
    }) => void;
    declare handleUndo: () => void;
    declare handleRedo: () => void;
    declare handlePrimary: () => Promise<void>;
    declare handleFinalizeMenu: (event: {
      detail: { value: string };
    }) => Promise<void>;

    #bar: Bar | null = null;
    /** Whether the bar was drawn anew since the cursor was last placed. */
    #redrew = false;
    /** Where the cursor was last sent from here. */
    #cursor: {
      readonly selectors: readonly string[];
      readonly at: number;
    } | null = null;
    /** What was last drawn, and where. */
    #drawn: { readonly at: readonly unknown[]; readonly is: string } | null =
      null;
    readonly #presses: Presses = {
      view: (by) => {
        this.showView(by);
      },
      build: (value) => {
        this.handleBuildMenu({ detail: { value } });
      },
      placed: (camperId, opens) => {
        this.openTime(opens, camperId);
      },
      why: (key) => {
        this.handleProblem({ currentTarget: { dataset: { key } } });
      },
      takeBack: (which) => {
        if (which === "undo") {
          this.handleUndo();
        } else {
          this.handleRedo();
        }
      },
      assign: () => {
        void this.handlePrimary();
      },
      main: (value) => {
        void this.handleFinalizeMenu({ detail: { value } });
      }
    };

    /** Read as the screen is drawn, so that it is drawn again when any of this changes. */
    override render(): unknown {
      const { view, board, run } = this;
      const take = (cannot: boolean, title: string, keys: Keys): TakeBack => ({
        cannot,
        title,
        keys
      });
      const on: RunOn | null =
        view === null
          ? null
          : {
              status: view.run.status,
              name: view.run.name,
              finalizedAt: view.run.finalizedAt ?? null,
              finalizedBy: view.run.finalizedBy ?? null,
              isAssigned: view.assigned === true,
              isChanged: view.scheduleChanged === true,
              times: (view.times ?? []).length,
              seats: (view.seats ?? []).length
            };
      this.#bar = barOf({
        words: this.t,
        dateWords: shortDate,
        isReadOnly: this.readOnly,
        isBusy: this.busy,
        saving: this.saveProgress,
        by: this.viewMode,
        run: on,
        board,
        of: run,
        rankAt: (camperId, timeKey, activityId) =>
          board?.chosen.rankAt(camperId, timeKey, activityId) ?? null,
        moved: this.moved,
        asksWhere: this.showsPickers,
        versions: this.runsHere,
        versionId: this.runId,
        undo: take(this.cannotUndo, this.undoTitle, this.undoKeys),
        redo: take(this.cannotRedo, this.redoTitle, this.redoKeys),
        downloads: this.downloadRows
      });
      return super.render();
    }
    /**
     * The cursor goes to what was drawn here only once its parts have drawn themselves (a menu's own
     * button is off until then, and takes no cursor), and again if the bar is drawn anew a moment after it
     * went there, when it was the bar's own button that went (Assign's, which the menu takes the place of).
     */
    placeCursor(): void {
      const wanted = this.focusAfter;
      if (wanted === null || wanted === "") {
        super.placeCursor();
        return;
      }
      this.#cursor = { selectors: [wanted].flat(), at: Date.now() };
      if (this.#redrew) {
        this.#redrew = false;
        this.focusAfter = null;
        this.#putCursor(this.#cursor.selectors, true);
        return;
      }
      super.placeCursor();
    }
    /** After a moment, on the first of `selectors` that is there and takes it; again while nothing has it. */
    #putCursor(selectors: readonly string[], first: boolean, left = 10): void {
      void Promise.resolve().then(() => {
        const room = this.template as unknown as Room & {
          activeElement: Element | null;
        };
        // Someone has put it somewhere else since: it stays there.
        if (!first && room.activeElement !== null) {
          return;
        }
        const target = selectors
          .map((selector) => room.querySelector(selector))
          .find(
            (one) =>
              one !== null &&
              !(one as { disabled?: boolean }).disabled &&
              typeof one.focus === "function"
          );
        target?.focus();
        if (room.activeElement === null && left > 0) {
          setTimeout(() => {
            this.#putCursor(selectors, false, left - 1);
          }, 30);
        }
      });
    }
    /** Drawn with the pickers, before the cursor goes to anything on it. */
    override whereShown(): string {
      const bar = this.#bar;
      const middle = this.template.querySelector('[data-id="bar"]');
      const main = this.template.querySelector('[data-id="main"]');
      if (bar !== null && middle !== null && main !== null) {
        const at = [middle, main];
        const is = JSON.stringify(bar);
        const was = this.#drawn;
        if (was?.is !== is || was.at.some((one, i) => one !== at[i])) {
          this.#drawn = { at, is };
          middle.style.display = "contents";
          redraw(middle, middleParts(bar, this.#presses));
          redraw(main, mainParts(bar.main, this.#presses));
          this.#redrew = true;
          // The button it was on may be the one just replaced.
          if (this.#cursor !== null && Date.now() - this.#cursor.at < 3000) {
            this.#putCursor(this.#cursor.selectors, false);
          }
          // What is new there has its looks a moment later, still before anything is seen.
          void Promise.resolve().then(() => {
            this.barFit.fit();
          });
        }
      }
      // What is on the bar decides how much room it needs (c/barFit).
      const parts = [bar?.views, bar?.build, bar?.edit].map(
        (one) => one !== null && one !== undefined
      );
      return `${super.whereShown()}${parts.join()}`;
    }
  };
