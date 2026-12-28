/**
 * Which run Elective Seats has open (screens/seats/open-run.ts) in the place of
 * `lwc/electiveSeats/whichRun.js` (app/build.ts): the same members, for today's screen to draw and save
 * through. A field is drawn again only when the component itself declares it, so each change is put in
 * those. The pickers' members go when the typed page draws the heading, the rest with its board and saves.
 */
import openRunAt from "@salesforce/apex/ElectiveSeatsController.openRun";
import seatsSetup from "@salesforce/apex/ElectiveSeatsController.seatsSetup";
import { scheduleOptions } from "c/electiveEngine";
import { reasonOf } from "c/errors";
import { article, type Terms } from "c/terms";
import {
  openRun,
  type Picked,
  type Problem
} from "../../../screens/seats/open-run.ts";
import type {
  Named,
  SeatsSetup,
  SentTo
} from "../../../screens/seats/start-at.ts";
import type { AnsweredView } from "../core/chosen.ts";

export const COMMITTED = "Committed";

interface Row {
  readonly Id: string;
  readonly Name: string;
}
/** A run as the door here answers it. */
export type OpenedView = AnsweredView & {
  readonly run: { readonly id: string };
};
/** The season as the page hands it to every screen. */
export interface Season {
  readonly season?: { readonly Id: string } | null;
  readonly weeks?: readonly Row[];
  readonly schedules?: readonly { readonly Week__c: string }[];
  readonly electives?: { readonly sets?: readonly Row[] };
}
interface Choice {
  readonly label: string;
  readonly value: string;
}
interface Chose {
  readonly detail: { readonly value: string };
}
const named = ({ Id, Name }: Row): Named => ({ id: Id, name: Name });
const choice = ({ id, name }: Named): Choice => ({ label: name, value: id });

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

export const WhichRun = (Base: new () => object) =>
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
    declare loadTicket: number;
    declare reading: boolean;
    declare openCell: string | null;
    declare openAsked: string | null;
    declare error: string | null;
    declare takeOff: () => void;
    declare sayNotOpened: (message: string, runId: string | null) => void;
    declare runOpened: (runId: string | null) => void;
    declare seatsRead: () => void;

    #setup: { of: Season | null | undefined; is: SeatsSetup | null } = {
      of: null,
      is: null
    };
    #said: Problem | null = null;
    readonly #open = openRun(
      {
        runs: async (seasonId) => (await seatsSetup({ seasonId })).runs,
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
        words: () => ({
          ...this.t,
          aIn: (term) => article(this.t.sIn(term))
        }),
        sentTo: () => this.opening
      }
    );

    constructor() {
      super();
      this.#open.onChange(() => {
        this.#show();
      });
    }

    /** What changed, in the component's own fields. */
    #show(): void {
      const { state, visit } = this.#open;
      const isOpened = visit !== this.loadTicket;
      if (isOpened) {
        this.loadTicket = visit;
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
        this.situation = {};
      }
      const problem = state.is === "reading" ? null : state.problem;
      if (problem !== null && problem !== this.#said) {
        this.sayNotOpened(problem.words, problem.run);
      }
      this.#said = problem;
    }
    /** The state, once the season's runs are read. */
    get #now() {
      const { state } = this.#open;
      return this.situation && state.is === "open" ? state : null;
    }
    /** What was said goes when the person goes anywhere. */
    async #go(does: () => Promise<void>): Promise<void> {
      const { visit } = this.#open;
      const done = does();
      if (visit !== this.#open.visit) {
        this.error = null;
      }
      await done;
    }
    #pick(picked: Picked): Promise<void> {
      return this.#go(() => this.#open.pick(picked));
    }

    loadSituation(): Promise<void> {
      return this.#open.read();
    }
    goTo(
      weekId?: string,
      setId?: string,
      scheduleId?: string,
      runId?: string
    ): boolean {
      void this.#go(() =>
        this.#open.goTo({ weekId, setId, scheduleId, runId })
      );
      return true;
    }
    showAnswer(view: OpenedView): void {
      this.#open.took(view);
    }
    readRunsAgain(): Promise<void> {
      return this.#open.readRuns();
    }
    closeRun(): void {
      // Not taken off: Clear, which asks, closes itself.
      this.view = null;
      this.#open.closed();
    }

    /** As the page names them, for what today's screen still says itself. */
    get sets(): readonly Row[] {
      return this._setup?.electives?.sets ?? [];
    }
    get weeks(): readonly Row[] {
      return this._setup?.weeks ?? [];
    }
    get setOptions(): readonly Choice[] {
      return (this.#now?.sets ?? []).map(choice);
    }
    get asksSet(): boolean {
      return this.setOptions.length > 1;
    }
    get setName(): string {
      return (
        this.setOptions.find(({ value }) => value === this.setId)?.label ?? ""
      );
    }
    get weekOptions(): readonly Choice[] {
      return (this.#now?.weeks ?? []).map(choice);
    }
    get scheduleOptions(): readonly Choice[] {
      return (this.#now?.schedules ?? []).map(choice);
    }
    get scheduleName(): string | null {
      return (
        this.scheduleOptions.find(({ value }) => value === this.scheduleId)
          ?.label ?? null
      );
    }
    get asksSchedule(): boolean {
      return this.scheduleOptions.length > 1;
    }
    get runsHere() {
      return this.#now?.versions ?? [];
    }
    get hasNoSets(): boolean {
      return typeof this.#now?.noSets === "string";
    }
    get showsPickers(): boolean {
      return this.#now?.noSets === null;
    }
    get hasNoRun(): boolean {
      return this.showsPickers && this.#now?.run.is === "none";
    }
    get noSetsText(): string {
      return this.#now?.noSets ?? "";
    }
    get noRunText(): string {
      const run = this.#now?.run;
      return run?.is === "none" ? run.words : "";
    }

    handleSet({ detail }: Chose): Promise<void> {
      return this.#pick({ set: detail.value });
    }
    handleWeek({ detail }: Chose): Promise<void> {
      return this.#pick({ week: detail.value });
    }
    handleSchedule({ detail }: Chose): Promise<void> {
      return this.#pick({ schedule: detail.value });
    }
    async openVersion(version: string | null): Promise<void> {
      if (version) {
        await this.#pick({ version });
      }
    }
  };
