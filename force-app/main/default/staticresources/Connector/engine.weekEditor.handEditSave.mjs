/**
 * A hand edit of a week, from the runs worked out (handEdits.js) to saved and held for Undo, in
 * one place. The week editor's save queue (saveQueue.js) and Shoresh's connector for a person's AI
 * (connect/cells.js, connect/undo.js, API-1.14, API-1.38) both go through here, so the two can't
 * gate, stamp or undo an edit differently:
 *   1. handEdit: the runs as the server takes them (serverRunsOf), the one lock gate (lockedChange,
 *      LOCK-4.13), and the locks before and after the edit (foldRun);
 *   2. the request's runs, stamped with the locks the director saw (stampLocks);
 *   3. heldEdit: what Undo keeps of it (newest last, up to LIMIT steps, history.js);
 *   4. undoOf: its runs back (moves.js inverse), each cell's lock taken back to before the edit
 *      unless a Lock or Unlock chose that cell since (lockTargetOf, Greg 2026-10-18).
 * Locks are cells ("date|groupId|blockId", locks.js lockKey); null locks: Manual Build, which has
 * none, so its runs go as they are. Pure: no screen.
 */
import { LIMIT } from "./engine.weekEditor.history.mjs";
import { inverse } from "./engine.weekEditor.moves.mjs";
import { serverRunsOf } from "./engine.weekEditor.handEdits.mjs";
import { foldRun, lockedChange, stampLocks } from "./engine.weekEditor.locks.mjs";

/**
 * A hand edit as it is sent. runs: the edit's runs ({ day, group, first, before, after }, indexes
 * into week); seen: the locks the director saw (with any edits still waiting made on top), or
 * null. Answers { locked } (the first locked cell it would alter, as { day, group, block }: nothing
 * is sent), or { runs (as the server takes them: what Undo turns back), request (those runs stamped
 * with the locks seen, as sent now), locks ({ before, after } the edit, or null) }.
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
    request: seen ? stampLocks(sent, seen) : sent,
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
 * marks as read), and how many steps Undo keeps (LIMIT, the screen's history).
 */
export function heldEdit(edit, rain = null, rainSeen = null) {
  return {
    sent: edit.runs,
    before: edit.locks ? edit.locks.before : null,
    after: edit.locks ? edit.locks.after : null,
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
    runs: stampLocks(back, locksNow, target),
    locks: back.reduce((now, run) => foldRun(now, run, target), locksNow)
  };
}
