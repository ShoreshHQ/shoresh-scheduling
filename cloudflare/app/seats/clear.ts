/**
 * End-of-season Clear (screens/seats/clear.ts), drawn here (clear-drawn.ts), in the place of
 * `lwc/electiveSeats/clearing.js` (app/build.ts): the same members, for today's page to open and measure.
 * The camp here clears all of it at once, so nothing is followed in the background.
 */
import clearElectives from "@salesforce/apex/ElectiveSeatsController.clearElectives";
import clearPicture from "@salesforce/apex/ElectiveSeatsController.clearPicture";
import type { LightningElement } from "lwc";
import { doneButUnshown, failed, saveFailed } from "c/errors";
import { savingNow } from "c/savingNow";
import { article, shortDate, type Terms } from "c/terms";
import {
  clearShown,
  seatClear,
  type ClearPanel,
  type ClearShown
} from "../../../screens/seats/clear.ts";
import type { OpenRun } from "../../../screens/seats/open-run.ts";
import type { RunInfo } from "../../../screens/seats/start-at.ts";
import type { SeatWords } from "../../../screens/seats/words.ts";
import { redraw } from "../../page/redraw.ts";
import { barParts, bodyParts, type Presses } from "./clear-drawn.ts";
import type { Room } from "./heading.ts";
import { PRIMARY } from "./saves.ts";
import type { OpenedView, Season } from "./which-run.ts";

const HEADING = "[data-heading]";

interface Screen extends LightningElement {
  readonly open: OpenRun<RunInfo, OpenedView>;
  whereShown(): string;
}
export const Clearing = (Base: new () => Screen) =>
  class extends Base {
    // The component's own.
    declare readonly t: Terms;
    declare readonly _setup: Season | null | undefined;
    declare readonly barFit: { readonly fit: () => void };
    declare readonly template: Room & {
      readonly activeElement: Element | null;
    };
    declare view: OpenedView | null;
    declare busy: boolean;
    declare error: string | null;
    declare status: string;
    declare focusAfter: string | readonly string[] | null;
    declare clearing: boolean;
    /** What the panel holds. */
    declare clearData: ClearPanel | null;
    /** What opened it: the cursor goes back there. */
    declare clearFrom: string | null;
    declare sayAlso: (words: string) => void;

    #cursor: Element | null = null;
    #shown: ClearShown | null = null;
    #isBusy = false;
    /** What was last drawn, and where. */
    #drawn: { readonly bar: Element; readonly is: string } | null = null;
    readonly #clear = seatClear(
      this.open,
      {
        picture: (seasonId) => clearPicture({ seasonId }),
        clear: (request) => clearElectives({ request: JSON.stringify(request) })
      },
      {
        words: () => this.#words,
        season: () => {
          const season = this._setup?.season;
          return season ? { id: season.Id, name: season.Name } : null;
        },
        notDrawn: (error) => failed("Couldn't draw the season.", error),
        failed: (notDone, error, whether) =>
          saveFailed(notDone, error, { sent: true, whether }),
        unshown: doneButUnshown,
        sends: (clear, { work, done, failed: why }) =>
          savingNow(this, clear, { work, done: () => done, failed: why }),
        changed: (panel) => {
          this.clearing = panel !== null;
          this.clearData = panel;
        },
        started: () => {
          this.busy = true;
        },
        says: (status) => {
          this.status = status;
        },
        cleared: (isHere) => {
          this.#cursor = this.template.activeElement;
          if (isHere) {
            // Not taken off as for another run: the panel closes by itself.
            this.view = null;
          }
        },
        problem: ({ words, isElsewhere }) => {
          if (isElsewhere) {
            this.sayAlso(words);
          } else {
            this.error = words;
          }
        },
        ended: ({ isDone, wasOpen }) => {
          // The cursor may have been on something that went with the seats.
          const isLost = this.#cursor && !this.template.activeElement;
          this.#cursor = null;
          if (isDone && (wasOpen || isLost)) {
            this.focusAfter = HEADING;
          } else if (!isDone && wasOpen) {
            this.focusAfter = [
              '[data-id="clear-go"]',
              '[data-id="clear-cancel"]'
            ];
          }
          this.busy = false;
        }
      }
    );
    /**
     * The season couldn't be read. Picking another scope takes the words of it away and reads nothing, so
     * this holds Try Again there until the season is asked for again.
     */
    #isLost = false;
    readonly #presses: Presses = {
      again: () => {
        this.#isLost = false;
        // The cursor goes with the button that was pressed.
        this.focusAfter = '[data-id="clear-heading"]';
        void this.#clear.readAgain();
      },
      scope: this.#clear.pick,
      cancel: () => {
        this.handleClearCancel();
      },
      clear: () => {
        void this.#clear.clear();
      }
    };

    get #words(): SeatWords {
      return { ...this.t, aIn: (term) => article(this.t.sIn(term)) };
    }

    /** Read as the screen is drawn, so that it is drawn again when any of this changes. */
    override render(): unknown {
      const { clearData: panel, busy } = this;
      this.#shown = panel && clearShown(panel, this.#words, shortDate);
      this.#isBusy = busy;
      return super.render();
    }
    /** Before the cursor goes to anything on it. */
    override whereShown(): string {
      const bar = this.template.querySelector('[data-id="clear-rail"]');
      const body = this.template.querySelector('[data-id="clear"]');
      const [shown, isBusy] = [this.#shown, this.#isBusy];
      if (shown?.table !== null) {
        this.#isLost = false;
      } else if (shown.problem !== null) {
        this.#isLost = true;
      }
      if (shown === null || bar === null || body === null) {
        this.#drawn = null;
        return super.whereShown();
      }
      const is = JSON.stringify([shown, isBusy, this.#isLost]);
      if (this.#drawn?.bar !== bar || this.#drawn.is !== is) {
        redraw(bar, barParts(shown, isBusy, this.#presses));
        redraw(
          body,
          bodyParts(shown, this.#presses, {
            waiting: `Loading ${this.t.pIn("Seats")}`,
            isLost: this.#isLost
          })
        );
        // What is new there has its looks a moment later, still before anything is seen.
        void Promise.resolve().then(() => {
          this.barFit.fit();
        });
      }
      this.#drawn = { bar, is };
      return super.whereShown();
    }

    async openClear(from: string | null): Promise<void> {
      if (!this.busy) {
        this.clearFrom = from;
        this.focusAfter = '[data-id="clear-heading"]';
        await this.#clear.open();
      }
    }
    /** What of it the bar shows, for how much room it needs. */
    get clearWords(): readonly string[] {
      return this.clearData === null
        ? []
        : [
            "Clear",
            ...clearShown(this.clearData, this.#words, shortDate).scopes.map(
              ({ label }) => label
            )
          ];
    }
    handleClearKey(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        event.preventDefault();
        this.handleClearCancel();
      }
    }
    handleClearCancel(): void {
      this.#clear.leave();
      // The heading, while the others are held: the Clear is still being sent.
      this.focusAfter = [this.clearFrom, PRIMARY, HEADING].filter(
        (one) => one !== null && one !== ""
      ) as readonly string[];
    }
  };
