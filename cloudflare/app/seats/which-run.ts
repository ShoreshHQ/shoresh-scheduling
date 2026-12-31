/**
 * Which run Elective Seats has open (screens/seats/open-run.ts) in the place of
 * `lwc/electiveSeats/whichRun.js` (app/build.ts): the same members, for today's screen to draw and save
 * through. A field is drawn again only when the component itself declares it, so each change is put in
 * those. The screen's name and its pickers are drawn from here (heading.ts), saves.ts saves what is open, and
 * clear.ts clears it; the rest goes with the pop-out and the camper's panel (docs/conversion/screens-shape.md, slice 14).
 */
import openRunAt from "@salesforce/apex/ElectiveSeatsController.openRun";
import type { LightningElement } from "lwc";
import seatsSetup from "@salesforce/apex/ElectiveSeatsController.seatsSetup";
import { scheduleOptions } from "c/electiveEngine";
import { reasonOf } from "c/errors";
import { article, type Terms } from "c/terms";
import {
  openRun,
  type Picked,
  type Problem
} from "../../../screens/seats/open-run.ts";
import type { SeatWords } from "../../../screens/seats/words.ts";
import type {
  Named,
  RunInfo,
  SeatsSetup,
  SentTo
} from "../../../screens/seats/start-at.ts";
import { headingOf, type Heading } from "../../../screens/seats/heading.ts";
import type { AnsweredView } from "../core/chosen.ts";
import { HeadingDrawn, type Room } from "./heading.ts";

export const COMMITTED = "Committed";

interface Row {
  readonly Id: string;
  readonly Name: string;
}
/** A run as the door here answers it. */
export type OpenedView = AnsweredView & {
  readonly run: RunInfo & { readonly name: string };
  readonly revision: number;
};
/** The season as the page hands it to every screen. */
export interface Season {
  readonly season?: Row | null;
  readonly weeks?: readonly Row[];
  readonly schedules?: readonly { readonly Week__c: string }[];
  readonly electives?: { readonly sets?: readonly Row[] };
}
const named = ({ Id, Name }: Row): Named => ({ id: Id, name: Name });

function setupOf(from: Season | null | undefined): SeatsSetup | null {
  if (!from?.season) {
    return null;
  }
  const weekIds = (from.schedules ?? []).map(({ Week__c }) => Week__c);
  return {
    seasonId: from.season.Id,
    sets: (from.electives?.sets ?? []).map(named),
    weeks: (from.weeks ?? []).map(named),
    schedules: [...new Set(weekIds)].flatMap((weekId) =>
      scheduleOptions(from, weekId).map(({ label, value }) => ({
        id: value,
        name: label,
        weekId
      }))
    )
  };
}

export const WhichRun = (Base: new () => LightningElement) =>
  class extends Base {
    // The component's own.
    declare _setup: Season | null | undefined;
    declare readonly opening: SentTo | null;
    declare readonly t: Terms;
    declare situation: object | null;
    declare setId: string | null;
    declare weekId: string | null;
    declare scheduleId: string | null;
    declare runId: string | null;
    declare view: OpenedView | null;
    declare reading: boolean;
    declare openCell: string | null;
    declare openAsked: string | null;
    declare error: string | null;
    declare takeOff: () => void;
    declare readonly busy: boolean;
    declare readonly barFit: { readonly fit: () => void };
    declare readonly template: Room;
    declare sayNotOpened: (message: string, runId: string | null) => void;
    declare runOpened: (runId: string | null) => void;
    declare seatsRead: () => void;

    #setup: { of: Season | null | undefined; is: SeatsSetup | null } = {
      of: null,
      is: null
    };
    #said: Problem | null = null;
    /** The visit on screen: another closes what was open in it. */
    #visit = 0;
    /** For what saves it (saves.ts). */
    readonly open = openRun(
      {
        // Whether the season has campers goes with its runs, so a slow or older answer is dropped with them.
        runs: async (seasonId) => {
          const read = await seatsSetup({ seasonId });
          return Object.assign([...read.runs], {
            hasCampers: read.hasCampers
          });
        },
        run: (runId) => openRunAt({ runId }),
        why: reasonOf
      },
      {
        setup: () => {
          if (this.#setup.of !== this._setup) {
            this.#setup = { of: this._setup, is: setupOf(this._setup) };
          }
          return this.#setup.is;
        },
        words: () => this.#words,
        sentTo: () => this.opening
      }
    );

    #heading: Heading | null = null;
    #isHeld = false;
    readonly #drawn = new HeadingDrawn((picked) => {
      void this.#pick(picked);
    });

    constructor() {
      super();
      this.open.onChange(() => {
        this.#show();
      });
    }

    get #words(): SeatWords {
      return { ...this.t, aIn: (term) => article(this.t.sIn(term)) };
    }
    /** Read as the screen is drawn, so that it is drawn again when any of this changes. */
    override render(): unknown {
      this.#heading = headingOf(this.openNow, this.#words);
      this.#isHeld = this.busy;
      return super.render();
    }
    /** The pickers, once the rest is drawn; and what they show, for how much room the bar needs. */
    whereShown(): string {
      if (this.#heading === null) {
        return "";
      }
      if (this.#drawn.draw(this.template, this.#heading, this.#isHeld)) {
        // A picker there already says its new words a moment later, still before anything is seen.
        void Promise.resolve().then(() => {
          this.barFit.fit();
        });
      }
      return JSON.stringify(this.#heading.where);
    }

    /** What changed, in the component's own fields. */
    #show(): void {
      const { state, visit } = this.open;
      const isOpened = visit !== this.#visit;
      if (isOpened) {
        this.#visit = visit;
        this.openCell = null;
        this.openAsked = null;
      }
      if (state.is === "open") {
        const { at, run } = state;
        this.setId = at.setId;
        this.weekId = at.weekId;
        this.scheduleId = at.scheduleId;
        this.runId = run.is === "none" ? null : run.id;
        this.reading = run.is === "reading";
        const view = run.is === "open" ? run.view : null;
        if (this.view && !view) {
          this.takeOff();
        }
        const isRead = view !== null && view !== this.view;
        this.view = view;
        if (isOpened) {
          this.runOpened(this.runId);
        }
        if (isRead) {
          this.seatsRead();
        }
        // Another object each time, so what is read from the state below is drawn again.
        this.situation = { hasCampers: this.open.hasCampers };
      }
      const problem = state.is === "reading" ? null : state.problem;
      if (problem !== null && problem !== this.#said) {
        this.sayNotOpened(problem.words, problem.run);
      }
      this.#said = problem;
    }
    /** The state, once the season's runs are read. */
    get #now() {
      const { state } = this.open;
      return this.situation && state.is === "open" ? state : null;
    }
    /** What was said goes when the person goes anywhere. */
    async #go(does: () => Promise<void>): Promise<void> {
      const { visit } = this.open;
      const done = does();
      if (visit !== this.open.visit) {
        this.error = null;
      }
      await done;
    }
    #pick(picked: Picked): Promise<void> {
      return this.#go(() => this.open.pick(picked));
    }

    loadSituation(): Promise<void> {
      return this.open.read();
    }
    goTo(
      weekId?: string,
      setId?: string,
      scheduleId?: string,
      runId?: string
    ): boolean {
      void this.#go(() => this.open.goTo({ weekId, setId, scheduleId, runId }));
      return true;
    }
    get runsHere() {
      return this.#now?.versions ?? [];
    }
    get showsPickers(): boolean {
      return this.#now?.noSets === null;
    }
    /** What is open, for what draws the board (board-view.ts). */
    get openNow() {
      return this.#now ?? { is: "reading" as const };
    }

    async openVersion(version: string | null): Promise<void> {
      if (version) {
        await this.#pick({ version });
      }
    }
  };
