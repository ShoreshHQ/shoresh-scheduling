/**
 * Undo and Redo (desktop useUndoRedo.js), in Manual Build and Elective Seats: the last 50 changes
 * of this visit, each with its runs (what was there before and after) and its words ("Placed Swim ·
 * Bunk 3 · Monday · Period 2").
 * Undoing sends the runs back the other way, so it is checked like any edit: over someone else's
 * newer change it asks "keep theirs or use yours". Older history is in Versions (Greg #10).
 * A step that added an activity carries it (added: { id, name, removed }, LOCK-5.5): its Undo
 * takes the activity off, and its Redo adds it again.
 */
export const LIMIT = 50;

/** The runs that undo runs: in reverse order, each back to what it held. */
export function inverse(runs) {
  return [...runs]
    .reverse()
    .map((run) => ({ ...run, before: run.after, after: run.before }));
}

export class History {
  constructor() {
    this.undos = [];
    this.redos = [];
  }

  get canUndo() {
    return this.undos.length > 0;
  }
  get canRedo() {
    return this.redos.length > 0;
  }
  /** The Id of the step Undo would take back, if any. */
  get lastId() {
    return this.canUndo ? this.undos[this.undos.length - 1].id : null;
  }
  get undoLabel() {
    return this.canUndo ? this.undos[this.undos.length - 1].label : null;
  }
  get redoLabel() {
    return this.canRedo ? this.redos[this.redos.length - 1].label : null;
  }

  /** A new change: it can be undone, and what was undone can no longer be redone. */
  record(step) {
    this.undos = [...this.undos, step].slice(-LIMIT);
    this.redos = [];
  }

  /** What undo() ("undo") or redo() ("redo") would return, with nothing moved yet. */
  next(which) {
    const steps = which === "undo" ? this.undos : this.redos;
    const step = steps[steps.length - 1];
    return { step, runs: which === "undo" ? inverse(step.runs) : step.runs };
  }

  /** The step to undo, with the runs that undo it; it moves to Redo. */
  undo() {
    const next = this.next("undo");
    this.undos = this.undos.slice(0, -1);
    this.redos = [...this.redos, next.step];
    return next;
  }

  /** The step to redo, with its runs again; it moves back to Undo. */
  redo() {
    const next = this.next("redo");
    this.redos = this.redos.slice(0, -1);
    this.undos = [...this.undos, next.step].slice(-LIMIT);
    return next;
  }

  /** A step whose change didn't happen (theirs was kept): gone from both lists. */
  forget(id) {
    this.undos = this.undos.filter((step) => step.id !== id);
    this.redos = this.redos.filter((step) => step.id !== id);
  }

  /**
   * A step whose change was made differently (Use yours): the same place in the list, still
   * carrying the activity it added. False when the step is in neither list.
   */
  replace(id, step) {
    return this.change(id, (s) => ({ ...step, added: s.added }));
  }

  /** The step with this Id, in either list, or undefined. */
  find(id) {
    return [...this.undos, ...this.redos].find((s) => s.id === id);
  }

  /** What a step added is now (null: nothing of its own to take off again). */
  setAdded(id, added) {
    this.change(id, (s) => ({ ...s, added }));
  }

  /**
   * An activity added again under a new Id (a Redo after its Undo took it off): every step, Undo
   * and Redo alike, names the new one.
   */
  renameActivity(fromId, toId) {
    const names = {
      [`A:${fromId}`]: `A:${toId}`,
      [`^A:${fromId}`]: `^A:${toId}`
    };
    const swap = (item) => names[item] || item;
    const renamed = (s) => ({
      ...s,
      runs: s.runs.map((run) => ({
        ...run,
        before: (run.before || []).map(swap),
        after: (run.after || []).map(swap)
      }))
    });
    this.undos = this.undos.map(renamed);
    this.redos = this.redos.map(renamed);
  }

  /** The step with this Id made anew (how), where it is. False when it is in neither list. */
  change(id, how) {
    const found = !!this.find(id);
    this.undos = this.undos.map((s) => (s.id === id ? how(s) : s));
    this.redos = this.redos.map((s) => (s.id === id ? how(s) : s));
    return found;
  }

  /** A saved change with no place left in either list: on top of Undo, Redo kept. */
  ensure(step) {
    this.undos = [...this.undos, step].slice(-LIMIT);
  }

  /** An Undo that was never made (dropped): its step goes back to the top of Undo. */
  unundo(id) {
    const step = this.redos.find((s) => s.id === id);
    if (step) {
      this.redos = this.redos.filter((s) => s.id !== id);
      this.undos = [...this.undos, step].slice(-LIMIT);
    }
  }

  clear() {
    this.undos = [];
    this.redos = [];
  }
}
