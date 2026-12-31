/**
 * Assign Seats, Finalize and starting a new version (screens/seats/saves.ts) in the place of
 * `lwc/electiveSeats/saves.js` (app/build.ts): the same members, for today's bar to call. The camp here
 * saves all of a run at once, so nothing is followed in the background.
 */
import assignSeats from "@salesforce/apex/ElectiveSeatsController.assignSeats";
import changeSeat from "@salesforce/apex/ElectiveSeatsController.changeSeat";
import finalizeRun from "@salesforce/apex/ElectiveSeatsController.finalizeRun";
import openRun from "@salesforce/apex/ElectiveSeatsController.openRun";
import startNewVersion from "@salesforce/apex/ElectiveSeatsController.startNewVersion";
import type { LightningElement } from "lwc";
import { doneButUnshown, outcomeKnown, saveFailed } from "c/errors";
import { savingNow } from "c/savingNow";
import { article, type Terms } from "c/terms";
import type { Moved } from "../../../screens/seats/asking.ts";
import type { SeatAt } from "../../../screens/seats/by-hand.ts";
import type { OpenRun } from "../../../screens/seats/open-run.ts";
import { readRun } from "../../../screens/seats/reading.ts";
import { seatSaves, type HandChange } from "../../../screens/seats/saves.ts";
import type { RunInfo } from "../../../screens/seats/start-at.ts";
import { chosenOf, isStillLinked } from "../core/chosen.ts";
import { placeSeats } from "../core/place.ts";
import { buildBoard } from "./board.ts";
import type { OpenedView } from "./which-run.ts";

/** The bar's main button. */
export const PRIMARY = '[data-id="primary"]';
/** The open elective's time. */
export const TIME = '[data-id="time"]';
const EDIT_MENU = '[data-id="edit-menu"]';
/** Where the cursor goes: the first of these on screen; null: it stays. */
type Cursor = string | readonly string[] | null;

const backTo = (from: string | null): readonly string[] => [
  ...(from === null ? [] : [from]),
  TIME,
  PRIMARY
];

/** Which run is open (which-run.ts). */
interface Screen extends LightningElement {
  readonly open: OpenRun<RunInfo, OpenedView>;
}
export const Saves = (Base: new () => Screen) =>
  class extends Base {
    // The component's own.
    declare readonly t: Terms;
    declare readonly stateLabel: string;
    declare readonly canChange: boolean;
    declare readonly canWork: boolean;
    declare readonly openCell: string | null;
    declare busy: boolean;
    declare error: string | null;
    declare errorAction: "assign" | null;
    declare status: string;
    declare focusAfter: Cursor;
    declare moved: Readonly<Record<string, readonly Moved[]>>;
    declare versionsChanged: (run: RunInfo) => void;

    /** Where the cursor goes once the save under way ends, done or not. */
    #after: { readonly done: Cursor; readonly not: Cursor } = {
      done: PRIMARY,
      not: PRIMARY
    };
    readonly #saves = seatSaves(
      this.open,
      {
        seats: placeSeats,
        assign: (request) => assignSeats({ request: JSON.stringify(request) }),
        finalize: finalizeRun,
        newVersion: (runId) => startNewVersion({ runId }),
        change: (request) => changeSeat({ request: JSON.stringify(request) }),
        run: (runId) => openRun({ runId }),
        saved: (view) => chosenOf(readRun(view)).asked,
        isStillLinked
      },
      {
        words: () => ({
          ...this.t,
          aIn: (term) => article(this.t.sIn(term))
        }),
        failed: saveFailed,
        unshown: doneButUnshown,
        known: outcomeKnown,
        counted: (view) => buildBoard(readRun(view), this.t).counter,
        stateLabel: () => this.stateLabel,
        sends: (save, { work, done, failed }) =>
          savingNow(this, save, { work, done: () => done, failed }),
        started: () => {
          this.busy = true;
          this.error = null;
        },
        says: (status) => {
          this.status = status;
        },
        moved: (runId, moved) => {
          this.moved = { ...this.moved, [runId]: moved };
        },
        problem: ({ words, yields, offersAssign }) => {
          if (!yields || !this.error) {
            this.error = words;
            this.errorAction = offersAssign ? "assign" : null;
          }
        },
        finalized: (run) => {
          this.versionsChanged(run);
        },
        ended: (isHere, isDone) => {
          if (isHere) {
            this.focusAfter = isDone ? this.#after.done : this.#after.not;
          }
          this.busy = false;
        }
      }
    );

    assign(focusAfter: Cursor = PRIMARY): Promise<void> {
      return this.#one(this.#saves.assign, focusAfter);
    }
    finalize(): Promise<void> {
      return this.#one(this.#saves.finalize);
    }
    newVersion(): Promise<void> {
      return this.#one(this.#saves.newVersion);
    }
    async #one(
      save: () => Promise<void>,
      done: Cursor = PRIMARY,
      not: Cursor = done
    ): Promise<void> {
      if (!this.busy) {
        this.#after = { done, not };
        await save();
      }
    }

    /** One seat by hand. Refused, the cursor goes back to the control that asked (`from`), when it is still there. */
    async change(
      { camperId, day, blockId, ...to }: SeatAt & HandChange,
      said: string,
      label: string,
      after: Cursor = TIME,
      from: string | null = null
    ): Promise<void> {
      if (this.canChange) {
        const at = { camperId, day, blockId };
        await this.#one(
          () => this.#saves.change({ at, to, said, label }),
          after,
          backTo(from)
        );
      }
    }
    get cannotUndo(): boolean {
      return !this.canWork || this.#saves.undoes === null;
    }
    get cannotRedo(): boolean {
      return !this.canWork || this.#saves.redoes === null;
    }
    get undoTitle(): string {
      return this.cannotUndo ? "Undo" : `Undo: ${String(this.#saves.undoes)}`;
    }
    get redoTitle(): string {
      return this.cannotRedo ? "Redo" : `Redo: ${String(this.#saves.redoes)}`;
    }
    handleUndo(): void {
      if (!this.cannotUndo) {
        void this.takeBack("undo", EDIT_MENU);
      }
    }
    handleRedo(): void {
      if (!this.cannotRedo) {
        void this.takeBack("redo", EDIT_MENU);
      }
    }
    /** `from`: where the cursor was; null for a key. */
    takeBack(which: "undo" | "redo", from: string | null): Promise<void> {
      return this.#one(
        this.#saves[which],
        this.openCell === null ? from : TIME,
        backTo(from)
      );
    }
  };
