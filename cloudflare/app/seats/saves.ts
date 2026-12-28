/**
 * Assign Seats, Finalize and starting a new version (screens/seats/saves.ts) in the place of
 * `lwc/electiveSeats/saves.js` (app/build.ts): the same members, for today's bar to call. The camp here
 * saves all of a run at once, so nothing is followed in the background.
 */
import assignSeats from "@salesforce/apex/ElectiveSeatsController.assignSeats";
import finalizeRun from "@salesforce/apex/ElectiveSeatsController.finalizeRun";
import startNewVersion from "@salesforce/apex/ElectiveSeatsController.startNewVersion";
import type { LightningElement } from "lwc";
import { doneButUnshown, saveFailed } from "c/errors";
import { savingNow } from "c/savingNow";
import { article, type Terms } from "c/terms";
import type { Moved } from "../../../screens/seats/asking.ts";
import type { OpenRun } from "../../../screens/seats/open-run.ts";
import { readRun } from "../../../screens/seats/reading.ts";
import { seatSaves } from "../../../screens/seats/saves.ts";
import type { RunInfo } from "../../../screens/seats/start-at.ts";
import { chosenOf } from "../core/chosen.ts";
import { placeSeats } from "../core/place.ts";
import { buildBoard } from "./board.ts";
import type { OpenedView } from "./which-run.ts";

/** The bar's main button. */
export const PRIMARY = '[data-id="primary"]';

/** Which run is open (which-run.ts). */
interface Screen extends LightningElement {
  readonly open: OpenRun<RunInfo, OpenedView>;
}
export const Saves = (Base: new () => Screen) =>
  class extends Base {
    // The component's own.
    declare readonly t: Terms;
    declare readonly stateLabel: string;
    declare busy: boolean;
    declare error: string | null;
    declare errorAction: "assign" | null;
    declare status: string;
    declare focusAfter: string | readonly string[] | null;
    declare moved: Readonly<Record<string, readonly Moved[]>>;
    declare versionsChanged: (run: RunInfo) => void;

    /** Where the cursor goes once the save under way ends. */
    #after: string | readonly string[] = PRIMARY;
    readonly #saves = seatSaves(
      this.open,
      {
        seats: placeSeats,
        assign: (request) => assignSeats({ request: JSON.stringify(request) }),
        finalize: finalizeRun,
        newVersion: (runId) => startNewVersion({ runId }),
        saved: (view) => chosenOf(readRun(view)).asked
      },
      {
        words: () => ({
          ...this.t,
          aIn: (term) => article(this.t.sIn(term))
        }),
        failed: saveFailed,
        unshown: doneButUnshown,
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
        ended: (isHere) => {
          if (isHere) {
            this.focusAfter = this.#after;
          }
          this.busy = false;
        }
      }
    );

    assign(focusAfter: string | readonly string[] = PRIMARY): Promise<void> {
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
      after: string | readonly string[] = PRIMARY
    ): Promise<void> {
      if (!this.busy) {
        this.#after = after;
        await save();
      }
    }
  };
