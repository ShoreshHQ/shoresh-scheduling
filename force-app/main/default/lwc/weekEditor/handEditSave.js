/**
 * A hand edit of a week, from the runs worked out (handEdits.js) to saved and held for Undo. The
 * week editor's save queue (saveQueue.js) and Shoresh's connector for a person's AI
 * (connect/cells.js, connect/undo.js, API-1.14, API-1.38) share:
 *   1. handEdit: the runs as the server takes them (serverRunsOf), the one lock gate (lockedChange,
 *      LOCK-4.13), and the locks before and after the edit (locksAround, foldRun);
 *   2. the stamp as sent: locks.js runsAsSent (the screen's through withLocks);
 *   3. lockTargetOf: the locks an Undo or Redo leaves (Greg 2026-10-18);
 *   4. LIMIT: how many steps Undo keeps (history.js).
 * The connector sends at once and holds its Undo in memory, so heldEdit and undoOf are its own: an
 * edit held as Undo needs it, and its runs back (moves.js inverse), stamped with the locks now and
 * lockTargetOf's. The screen makes the same steps on its queue instead (saveQueue.js): an edit, or
 * an Undo or Redo, waits there and is stamped when it is sent, with the locks the director saw when
 * they made it (a lock that arrives while it waits is refused, never covered), and its history
 * keeps Redo and a rainy day's marks either side (stepRain).
 * Locks are cells ("date|groupId|blockId", locks.js lockKey); null locks: Manual Build, which has
 * none, so its runs go as they are. Pure: no screen.
 */
import { LIMIT, inverse } from "c/undo";
import { serverRunsOf } from "./handEdits";
import {
  foldRun,
  lockedChange,
  runsAsSent,
  withMarksFound
} from "./locks";

/**
 * A new hand edit. runs: the edit's runs ({ day, group, first, before, after }, indexes into
 * week); seen: the locks the director saw (with any edits still waiting made on top), or null.
 * Answers { locked } (the first locked cell it would alter, as { day, group, block }: nothing is
 * sent), or { runs (as the server takes them, unstamped: what Undo turns back; each sender stamps
 * them with locks.js runsAsSent when it sends), locks ({ before, after } the edit, or null) }.
 */
export function handEdit(runs, week, seen) {
  const sent = serverRunsOf(runs, week);
  const kept = lockedChange(seen, sent, week);
  if (kept) {
    const run = runs[kept.index];
    return {
      locked: { day: run.day, group: run.group, block: run.first + kept.block }
    };
  }
  return {
    runs: sent,
    locks: locksAround(seen, sent)
  };
}

/** The locks before and after runs (as the server takes them), or null when there are none. */
export function locksAround(before, runs) {
  if (!before) {
    return null;
  }
  return {
    before,
    after: runs.reduce((now, run) => foldRun(now, run), before)
  };
}

/**
 * A saved edit's marks either side ({ before, after }, or null), with those the save found that
 * weren't as seen (its answer's marksFound): someone changed a cell by hand to what it held, so
 * nobody was asked, and the edit's Undo puts their mark back (LOCK-5.2).
 */
export function locksFound(record, runs, found) {
  return record && found && found.length
    ? locksAround(withMarksFound(record.before, found), runs)
    : record;
}

/**
 * The locks an Undo or Redo of a step leaves (Greg, 2026-10-18: Undo keeps a Lock the director
 * chose). A cell's lock changes only if the step itself changed it and no Lock-menu choice
 * covered the cell since the step: then it is the step's, from before it (Undo) or after it
 * (Redo). Every other cell keeps the lock it has now (`seen`), whoever set it. record: the
 * step's { before, after } locks; chosenAt: each cell's newest step when a Lock choice covered
 * it. Null for an edit, or a step with no locks kept with it.
 */
export function lockTargetOf(record, stepId, kind, seen, chosenAt) {
  if (!record || kind === "edit") {
    return null;
  }
  const target = new Set(seen);
  const stepLeft = kind === "undo" ? record.before : record.after;
  // Whether a cell was changed by hand always goes back with its step: a Lock choice names locks
  // only, so chosenAt never holds a hand key.
  const chosenSince = (key) => chosenAt.get(key) >= stepId;
  [...record.before, ...record.after]
    .filter((key) => record.before.has(key) !== record.after.has(key))
    .filter((key) => !chosenSince(key))
    .forEach((key) => {
      if (stepLeft.has(key)) {
        target.add(key);
      } else {
        target.delete(key);
      }
    });
  return target;
}

/**
 * What Undo keeps of a saved hand edit (handEdit's answer): its runs, its locks either side (or
 * null), a rainy day's marks as they were before it (rain: the day's marks it sent; rainSeen: the
 * marks as read), and how many steps Undo keeps (LIMIT, the screen's history). found: the marks
 * the save found that weren't as read (locksFound).
 */
export function heldEdit(edit, rain = null, rainSeen = null, found = null) {
  const locks = locksFound(edit.locks, edit.runs, found);
  return {
    sent: edit.runs,
    before: locks ? locks.before : null,
    after: locks ? locks.after : null,
    rain: rain
      ? rain.map((day) => ({ day: day.day, cells: rainSeen || [] }))
      : null,
    limit: LIMIT
  };
}

/**
 * A held hand edit's Undo ({ id, sent, before, after }), from the week's locks now (null: none
 * kept) and when a Lock or Unlock last chose each cell (chosenAt: cell -> the newest step's id
 * then): { runs (back, stamped with the locks now and the locks to leave), locks (the week's
 * locks once it is made, or null) }.
 */
export function undoOf(step, locksNow, chosenAt) {
  const back = inverse(step.sent);
  if (!step.before || !locksNow) {
    return { runs: back, locks: null };
  }
  const target = lockTargetOf(step, step.id, "undo", locksNow, chosenAt);
  return {
    runs: runsAsSent(back, locksNow, target),
    locks: back.reduce((now, run) => foldRun(now, run, target), locksNow)
  };
}
