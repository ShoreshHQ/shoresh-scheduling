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
  viewsOf,
  type Bar,
  type By,
  type DownloadRow,
  type RunOn,
  type TakeBack,
  type Version
} from "../../../screens/seats/bar.ts";
import type { Board } from "../../../screens/seats/board.ts";
import type { Run } from "../../../screens/seats/reading.ts";
import { whyNone } from "../../../screens/seats/shown.ts";
import { redraw } from "../../page/redraw.ts";
import type { AnsweredView, Chosen } from "../core/chosen.ts";
import {
  mainParts,
  middleParts,
  type Presses,
  type Views
} from "./bar-drawn.ts";
import { placeCursor, type Room as CursorRoom } from "./cursor.ts";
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
}

export const BarView = (Base: new () => Screen) =>
  class extends Base {
    declare readonly t: Terms;
    declare focusAfter: string | readonly string[] | null;
    declare readonly barFit: { readonly fit: () => void };
    declare readonly view: Opened | null;
    declare readonly reading: boolean;
    declare readonly openNow: Parameters<typeof whyNone>[0];
    declare readonly hasNoTimes: boolean;
    declare readonly run: Run<AnsweredView> | null;
    declare readonly board: (Board & { readonly chosen: Chosen }) | null;
    declare readonly hasCampers: boolean;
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
        hasCampers: this.hasCampers,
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
      // While the run on screen is read, what is already known of it keeps its place on the bar.
      const coming =
        view === null &&
        this.reading &&
        // Not where the screen says why there is no board.
        whyNone(this.openNow, this.hasNoTimes) === null
          ? this.runsHere.find(({ id }) => id === this.runId)
          : undefined;
      if (coming !== undefined) {
        const held = { isDisabled: true, title: "", keys: this.undoKeys };
        const views: Views = {
          ...viewsOf(this.t, this.viewMode),
          isHeld: true
        };
        this.#bar = {
          ...this.#bar,
          views,
          edit:
            coming.status === "Committed" && !this.readOnly
              ? { undo: held, redo: held }
              : null
        };
      }
      return super.render();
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
          // What is new there has its looks a moment later, still before anything is seen.
          // The cursor waits for them too: it is sent to what was drawn here once that has drawn itself.
          // Today's code puts it first (and keeps the request, which it answers); this puts it again only if
          // it was lost, never where something else has taken it.
          const wanted = this.focusAfter;
          void Promise.resolve().then(() => {
            this.barFit.fit();
            if (wanted !== null && wanted !== "") {
              placeCursor(
                this.template as unknown as CursorRoom,
                [wanted].flat()
              );
            }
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
