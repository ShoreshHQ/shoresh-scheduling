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

export class History {
  #undos: readonly KeptStep[] = [];
  #redos: readonly KeptStep[] = [];

  get undoes(): KeptStep | undefined {
    return this.#undos.at(-1);
  }

  get redoes(): KeptStep | undefined {
    return this.#redos.at(-1);
  }

  /** A new change can be undone, and what was undone before it can't be redone. */
  add(step: KeptStep): void {
    this.keep(step);
    this.#redos = [];
  }

  /** On top of Undo; what can be redone stays so. */
  keep(step: KeptStep): void {
    this.#undos = [...this.#undos, step].slice(-MOST);
  }

  undo(): KeptStep | undefined {
    const step = this.undoes;
    if (step !== undefined) {
      this.#undos = this.#undos.slice(0, -1);
      this.#redos = [...this.#redos, step];
    }
    return step;
  }

  redo(): KeptStep | undefined {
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

  /** An Undo that was never made: its change can be undone again. */
  putBack(id: number): void {
    const step = this.#redos.find((one) => one.id === id);
    if (step !== undefined) {
      this.#redos = this.#redos.filter((one) => one !== step);
      this.keep(step);
    }
  }

  /** What a change turned out to be, where it still is. */
  note(step: KeptStep): void {
    const swap = (one: KeptStep): KeptStep => (one.id === step.id ? step : one);
    this.#undos = this.#undos.map(swap);
    this.#redos = this.#redos.map(swap);
  }

  /** A change made differently: in the same place, or on top of Undo when it had none left. */
  replace(step: KeptStep): void {
    const isIt = ({ id }: KeptStep): boolean => id === step.id;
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
