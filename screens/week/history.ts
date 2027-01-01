/**
 * Undo and Redo: the last 50 changes made by hand on this screen, each with its words and the locks
 * it found and left. Today's: undo/history.js, and handEditSave.js for the locks.
 */
import type { Item } from "../records/records.ts";
import type { Mark } from "../records/slots.ts";
import { takenBack, type Stretch } from "./runs.ts";

/** One stretch of a change, and its cells' marks before it and after. */
export interface KeptStretch extends Stretch {
  readonly locksBefore: readonly Mark[];
  readonly locksAfter: readonly Mark[];
}

export interface KeptStep {
  readonly id: number;
  readonly label: string;
  readonly changes: readonly KeptStretch[];
  /** What it put in and took out, as named then: setup may have it no more when it is put back. */
  readonly items: readonly Item[];
}

const MOST = 50;

/** `Step`: the week's, or another screen's of its own. */
export class History<Step extends { readonly id: number } = KeptStep> {
  #undos: readonly Step[] = [];
  #redos: readonly Step[] = [];

  get undoes(): Step | undefined {
    return this.#undos.at(-1);
  }

  get redoes(): Step | undefined {
    return this.#redos.at(-1);
  }

  /** A new change can be undone, and what was undone before it can't be redone. */
  add(step: Step): void {
    this.keep(step);
    this.#redos = [];
  }

  /** On top of Undo; what can be redone stays so. */
  keep(step: Step): void {
    this.#undos = [...this.#undos, step].slice(-MOST);
  }

  undo(): Step | undefined {
    const step = this.undoes;
    if (step !== undefined) {
      this.#undos = this.#undos.slice(0, -1);
      this.#redos = [...this.#redos, step];
    }
    return step;
  }

  redo(): Step | undefined {
    const step = this.redoes;
    if (step !== undefined) {
      this.#redos = this.#redos.slice(0, -1);
      this.keep(step);
    }
    return step;
  }

  /** A change that didn't happen. */
  forget(id: number): void {
    this.#undos = this.#undos.filter((step) => step.id !== id);
    this.#redos = this.#redos.filter((step) => step.id !== id);
  }

  /**
   * A change that may not be the person's own to take back: gone, and so is each earlier step that
   * reaches one of its cells, itself or through a later one that is gone, as undoing it would too.
   * The rest stay. `cellsOfStep` names a step's cells; `cells` are the change's. Gives the ids gone.
   * Ids are in the order the changes were made.
   */
  forgetUnsure(
    id: number,
    cells: readonly string[],
    cellsOfStep: (step: Step) => readonly string[]
  ): Set<number> {
    const reached = new Set(cells);
    const gone = new Set([id]);
    const newestFirst = [...this.#undos, ...this.#redos]
      .filter((step) => step.id < id)
      .sort((one, other) => other.id - one.id);
    for (const step of newestFirst) {
      const its = cellsOfStep(step);
      if (its.some((cell) => reached.has(cell))) {
        gone.add(step.id);
        its.forEach((cell) => reached.add(cell));
      }
    }
    gone.forEach((one) => {
      this.forget(one);
    });
    return gone;
  }

  /** An Undo that was never made: its change can be undone again. */
  putBack(id: number): void {
    const step = this.#redos.find((one) => one.id === id);
    if (step !== undefined) {
      this.#redos = this.#redos.filter((one) => one !== step);
      this.keep(step);
    }
  }

  /** What a change turned out to be, where it still is. */
  note(step: Step): void {
    const swap = (one: Step): Step => (one.id === step.id ? step : one);
    this.#undos = this.#undos.map(swap);
    this.#redos = this.#redos.map(swap);
  }

  /** A change made differently: in the same place, or on top of Undo when it had none left. */
  replace(step: Step): void {
    const isIt = ({ id }: Step): boolean => id === step.id;
    if (!this.#undos.some(isIt) && !this.#redos.some(isIt)) {
      this.keep(step);
      return;
    }
    this.note(step);
  }

  clear(): void {
    this.#undos = [];
    this.#redos = [];
  }
}

/** A change taken back: its cells, and its locks, the other way round. */
export function undone(changes: readonly KeptStretch[]): KeptStretch[] {
  return takenBack(changes).map((one) => ({
    ...one,
    locksBefore: one.locksAfter,
    locksAfter: one.locksBefore
  }));
}
