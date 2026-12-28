/**
 * Generated Schedule's locks as the week editor tracks them (ADR 0010 decision 3). A lock is a
 * cell ("date|groupId|blockId", the key the Lock menu uses). The server decides what a hand edit
 * does to locks (GeneratedEdits): every cell an edit changes is locked when it holds something
 * and unlocked when it is left Open. The editor works the same out beforehand, so the grid shows
 * the lock at once, and so each run it sends names the locks the screen saw (locksBefore) and, for
 * an Undo or Redo, the locks to leave (locksAfter): one mark per time block (c/scheduleViews).
 * A set of locks holds each locked cell's key, and beside it the hand key of a cell changed by hand:
 * has(key) is always "is it locked". Pure: no screen.
 */

import {
  LOCKED,
  LOCKED_BY_HAND,
  handKey,
  isHandKey,
  keysOfMark,
  markAt
} from "c/scheduleViews";
import { isSetTime, placement, slots } from "./slotEdits";

export { LOCKED };

/** Whether a mark says locked. */
const saysLocked = (mark) => mark === LOCKED || mark === LOCKED_BY_HAND;

// The whole group's row (its time block Ids and what each holds) after a run, kept beside the run
// (never inside it, so it is never sent): a lock covers a whole placement, and a placement can
// reach past the blocks the run changed.
const rowAfter = new WeakMap();

/**
 * Notes, for each server run (in the order they are made, on a week as it stands before the
 * first), the whole row of its group once the run is made. Runs the week doesn't have are skipped.
 */
export function noteRows(week, runs) {
  const rows = new Map();
  runs.forEach((run) => {
    const day = week.find((d) => d.dateValue === run.day);
    if (!day || day.problem || !day.rows) {
      return;
    }
    const g = day.groups.findIndex((grp) => grp.id === run.groupId);
    const first = day.blocks.findIndex((b) => b.id === run.firstBlockId);
    if (g < 0 || first < 0) {
      return;
    }
    const key = `${run.day}|${run.groupId}`;
    const next = [...(rows.get(key) || slots(day, g))];
    run.after.forEach((slot, i) => {
      if (first + i < next.length) {
        next[first + i] = slot;
      }
    });
    rows.set(key, next);
    rowAfter.set(run, { ids: day.blocks.map((b) => b.id), slots: next });
  });
}

/**
 * The locks of a saved week (its days' locks: one row per group, a mark or nothing per time
 * block), or null when the week doesn't say.
 */
export function locksOfWeek(week) {
  if (!week || !week.every((day) => day.problem || Array.isArray(day.locks))) {
    return null;
  }
  const locked = new Set();
  week.forEach((day) => {
    (day.locks || []).forEach((row, g) => {
      row.split(",").forEach((mark, b) => {
        if (day.groups[g] && day.blocks[b]) {
          const key = lockKey(
            day.dateValue,
            day.groups[g].id,
            day.blocks[b].id
          );
          keysOfMark(key, mark).forEach((each) => locked.add(each));
        }
      });
    });
  });
  return locked;
}

export function lockKey(dateValue, groupId, blockId) {
  return `${dateValue}|${groupId}|${blockId}`;
}

/**
 * Whether a cell ({ day, group, block }, indexes into week) is locked: any time block of the
 * placement it is part of being locked locks it all, as the grid shows it. The screen and an AI
 * (connect/cells.js) both ask this, so a person's lock holds for both (LOCK-4.1).
 */
export function isLockedAt(week, locks, slot) {
  if (!locks || !locks.size) {
    return false;
  }
  const day = week[slot.day];
  const groupId = day.groups[slot.group].id;
  const at = placement(day, slot.group, slot.block);
  return day.blocks
    .slice(at.first, at.first + at.length)
    .some((block) => locks.has(lockKey(day.dateValue, groupId, block.id)));
}

/** Whether a cell was changed by hand and isn't locked: any time block of its placement, as isLockedAt. */
export function isByHandAt(week, locks, slot) {
  if (!locks || !locks.size || isLockedAt(week, locks, slot)) {
    return false;
  }
  const day = week[slot.day];
  const groupId = day.groups[slot.group].id;
  const at = placement(day, slot.group, slot.block);
  return day.blocks
    .slice(at.first, at.first + at.length)
    .some((block) =>
      locks.has(handKey(lockKey(day.dateValue, groupId, block.id)))
    );
}

/**
 * What a cell changed by hand says of itself, over what it says already: on hover (title), and to a
 * screen reader on the cell (its quiet text when empty, else a note after its name). "Rebuild" is
 * the Build menu's own word.
 */
export function byHandWords({ open, title, note }) {
  if (open) {
    const words = "Cleared by hand, Rebuild leaves it empty";
    return { title: words, text: words };
  }
  const words = "changed by hand, Rebuild keeps it";
  return {
    title: `${title}: ${words}`,
    note: [note, words].filter(Boolean).join(", ")
  };
}

/** Only the locked cells of a set of locks: what a person or a tool may not change. */
export function lockedOnly(locks) {
  return new Set([...(locks || [])].filter((key) => !isHandKey(key)));
}

/** A run's marks in a set of locks: one per time block of the run. */
export function marks(locks, run) {
  return run.blockIds.map((id) =>
    markAt(locks, lockKey(run.day, run.groupId, id))
  );
}

/** The blocks of the placement a block is part of (the server's placementOf): what it carries on from and into. */
function placementOf(row, b) {
  let first = b;
  while (first > 0 && row[first].startsWith("^")) {
    first -= 1;
  }
  const at = [first];
  for (let n = first + 1; n < row.length && row[n].startsWith("^"); n++) {
    at.push(n);
  }
  return at;
}

/**
 * The locks after a run (a new set). With `target` (an Undo or Redo), its cells take exactly the
 * locks the target holds. Otherwise, as a hand edit (GeneratedEdits.lock): the whole placement of
 * each changed cell is locked when the cell holds something and unlocked when Open (a fixed or
 * recurring activity is never locked), and what is left of a placement made shorter is locked.
 * A cell a fixed or recurring activity is cleared from by hand is locked empty. A hand edit writes
 * a plain lock over "changed by hand", as the server does.
 */
export function foldRun(locks, run, target) {
  const next = new Set(locks);
  const put = (key, mark) => {
    next.delete(key);
    next.delete(handKey(key));
    keysOfMark(key, mark).forEach((each) => next.add(each));
  };
  if (target) {
    run.blockIds.forEach((id) => {
      const key = lockKey(run.day, run.groupId, id);
      put(key, markAt(target, key));
    });
    return next;
  }
  const row = rowAfter.get(run) || { ids: run.blockIds, slots: run.after };
  const lockIfFilled = (b) => {
    const slot = row.slots[b];
    if (isSetTime(slot)) {
      return;
    }
    placementOf(row.slots, b).forEach((at) => {
      const key = lockKey(run.day, run.groupId, row.ids[at]);
      put(key, slot === "" ? "" : LOCKED);
    });
  };
  run.blockIds.forEach((id, i) => {
    if (run.before[i] === run.after[i]) {
      return;
    }
    const b = row.ids.indexOf(id);
    if (run.after[i] === "" && isSetTime(run.before[i])) {
      // A fixed or recurring activity cleared or moved away by hand: locked empty, so no build
      // fills it (Greg, 2026-10-26: the director's choice beats anything generated).
      put(lockKey(run.day, run.groupId, id), LOCKED);
      return;
    }
    lockIfFilled(b);
    if (b > 0 && run.before[i].startsWith("^")) {
      // What is left of the placement this cell carried on from (made shorter).
      lockIfFilled(b - 1);
    }
  });
  return next;
}

/**
 * The time block Id just before a run's first block on its day, from the row noted with the run
 * (noteRows) or else the week's day; null when the run starts the day, and undefined when that
 * can't be told (the day isn't in the week, or doesn't hold the run's first block).
 */
function blockBefore(run, week) {
  const noted = rowAfter.get(run);
  const day = (week || []).find((d) => d.dateValue === run.day);
  const ids = noted ? noted.ids : day && day.blocks.map((b) => b.id);
  const at = ids ? ids.indexOf(run.firstBlockId) : -1;
  if (at < 0) {
    return undefined;
  }
  return at > 0 ? ids[at - 1] : null;
}

/** Whether a run makes the placement just before it longer or shorter (its first cell carries on). */
function reachesBack(run) {
  const before = run.before[0];
  const after = run.after[0];
  return before !== after && (before.startsWith("^") || after.startsWith("^"));
}

/**
 * The one lock gate (LOCK-4.13): the first locked cell runs (as the server takes them) would alter,
 * as { index, block, blockId } (the run's place in the list, the block's in that run, which is -1
 * for the block just before it, and its time block's Id), or null. `locks` are the locks the
 * director saw before the step (null or empty: Manual Build, nothing locked); `week` the days the
 * runs are on. A locked cell may not come to hold anything else, nor a locked placement be made
 * longer or shorter (the block after it carrying on into it, or no longer; then the placement's
 * last block is named). A run whose block before it can't be found in the week is refused
 * (blockId null), never judged on its own blocks. The server refuses the same (LockGate.firstKept,
 * on the shared GATE_CASES); an Undo or Redo, the person's own step taken back or made again, is
 * not asked (its caller leaves it out).
 */
export function lockedChange(locks, runs, week) {
  if (!locks || !locks.size) {
    return null;
  }
  for (let index = 0; index < runs.length; index++) {
    const run = runs[index];
    const isLocked = (id) => locks.has(lockKey(run.day, run.groupId, id));
    for (let block = 0; block < run.blockIds.length; block++) {
      const before = run.before[block];
      const after = run.after[block];
      if (before === after) {
        continue;
      }
      const id = run.blockIds[block];
      if (isLocked(id)) {
        return { index, block, blockId: id };
      }
      const carries = before.startsWith("^") || after.startsWith("^");
      // The cell before: inside the run, or the block just before it on its day.
      const previous =
        block > 0 ? run.blockIds[block - 1] : blockBefore(run, week);
      if (carries && previous === undefined) {
        return { index, block: -1, blockId: null };
      }
      if (carries && previous && isLocked(previous)) {
        return { index, block: block - 1, blockId: previous };
      }
    }
  }
  return null;
}

/**
 * Runs as they are sent, each stamped with the locks the director saw when they made them
 * (locksBefore, and previousLock for the block just before a run that makes the placement there
 * longer or shorter) and, for an Undo or Redo, the locks to leave (locksAfter, from `target`), each
 * run's after the ones before it are made. Never the newest locks: a lock that arrived while
 * the edit waited must come back as a refusal, not be covered.
 */
export function stampLocks(runs, seen, target) {
  let state = seen;
  return runs.map((run) => {
    const stamped = { ...run, locksBefore: marks(state, run) };
    // A placement made longer or shorter from the block just before the run: that block's lock as
    // seen too, so the server tells a lock the director saw (refused) from one since (a conflict).
    const previous = reachesBack(run) ? blockBefore(run) : null;
    if (previous) {
      stamped.previousLock = markAt(
        state,
        lockKey(run.day, run.groupId, previous)
      );
    }
    if (target) {
      stamped.locksAfter = marks(target, run);
    }
    state = foldRun(state, run, target);
    return stamped;
  });
}

/**
 * The edit as the server takes it: with the locks the director saw when they made it (and, for
 * Undo or Redo, to leave). Never the newest locks: a lock that arrived while the edit waited
 * must come back as a refusal, not be covered.
 */
export function withLocks(entry) {
  if (!entry.seen) {
    return entry.edit;
  }
  return {
    ...entry.edit,
    runs: runsAsSent(entry.edit.runs, entry.seen, entry.locksTarget)
  };
}

/**
 * Runs as they are sent: stamped with the locks seen (and, for an Undo or Redo, the locks to
 * leave: stampLocks), or as they are when no locks were passed (Manual Build, a special day's
 * page). The screen's save queue sends this way (withLocks), and so does Shoresh's connector.
 */
export function runsAsSent(runs, seen, target) {
  return seen ? stampLocks(runs, seen, target) : runs;
}

/**
 * The first cell a sent edit touches that the server now holds locked and the edit did not see
 * locked (locksBefore), or the block just before a run that makes the placement there longer or
 * shorter: { run, block, blockId? } (the block's index in the run, -1 for the one before), or null.
 */
export function newlyLocked(locks, runs, week) {
  for (const run of runs) {
    if (!run.locksBefore) {
      continue;
    }
    // A placement made longer or shorter from the block just before the run: locked there and
    // not seen locked (previousLock) is locked since (the server's conflict too).
    const previous = reachesBack(run) ? blockBefore(run, week) : null;
    if (
      previous &&
      locks.has(lockKey(run.day, run.groupId, previous)) &&
      !saysLocked(run.previousLock)
    ) {
      return { run, block: -1, blockId: previous };
    }
    for (let block = 0; block < run.blockIds.length; block++) {
      if (
        locks.has(lockKey(run.day, run.groupId, run.blockIds[block])) &&
        !saysLocked(run.locksBefore[block])
      ) {
        return { run, block };
      }
    }
  }
  return null;
}

/** Whether a tool already left this locked cell out (so working it out again would change nothing). */
export function alreadySkipped(
  entry,
  { run, block, blockId = run.blockIds[block] }
) {
  return (
    !!entry.tool.locked &&
    entry.tool.locked.has(lockKey(run.day, run.groupId, blockId))
  );
}

/** The cells locked on the server that the director had not seen locked when they made the edit. */
export function lockedSince(locks, entry) {
  return new Set([...lockedOnly(locks)].filter((key) => !entry.seen.has(key)));
}

/** The cells this edit touches that the director saw locked and the server no longer holds locked. */
export function unlockedSince(locks, entry) {
  if (!entry.seen || !locks) {
    return new Set();
  }
  const touched = entry.edit.runs.flatMap((run) =>
    run.blockIds.map((blockId) => lockKey(run.day, run.groupId, blockId))
  );
  return new Set(
    touched.filter((key) => entry.seen.has(key) && !locks.has(key))
  );
}

/**
 * What the director saw, with what has changed on the cells this edit touches that takes nothing of
 * anyone's away: a lock taken off, or whether a cell was changed by hand (an Undo names it, so the
 * server asks for it as it is now). Null when nothing of that kind changed.
 */
export function seenAgain(locks, entry) {
  if (!entry.seen || !locks) {
    return null;
  }
  const unlocked = unlockedSince(locks, entry);
  const seen = new Set([...entry.seen].filter((key) => !unlocked.has(key)));
  let turned = 0;
  entry.edit.runs.forEach((run) =>
    run.blockIds.forEach((blockId) => {
      const key = handKey(lockKey(run.day, run.groupId, blockId));
      if (locks.has(key) !== seen.has(key)) {
        turned += 1;
        if (locks.has(key)) {
          seen.add(key);
        } else {
          seen.delete(key);
        }
      }
    })
  );
  return unlocked.size || turned ? { seen, unlocked: unlocked.size > 0 } : null;
}

/** The locks once a save is answered: the saver's own, else the week it sent, else what the edit left (nothing if it wasn't made). */
export function locksAfterSave(locks, entry, result) {
  if (!locks) {
    return null;
  }
  if (result.locks) {
    return new Set(result.locks);
  }
  // The week the server sent says which cells it holds locked, whether or not the edit was made.
  const served = locksOfWeek(result.schedule && result.schedule.days);
  if (served) {
    return served;
  }
  return result.conflicts.length
    ? locks
    : entry.edit.runs.reduce(
        (now, run) => foldRun(now, run, entry.locksTarget),
        locks
      );
}
