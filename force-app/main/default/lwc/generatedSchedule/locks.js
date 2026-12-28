/**
 * Generated Schedule's locks on screen (ADR 0010 decision 3, G4 §37): which cells are locked, and
 * what the Lock menu offers. The server decides what a change does (c/generatedWeek
 * setLocks); this only says what is worth offering, so the menu never offers a change that would
 * do nothing. Pure: no server, no screen.
 */
import { LOCK, UNLOCK, lockFor } from "c/generatedWeek";
import {
  LOCKED,
  dayLabel,
  groupCells,
  keysOfMark,
  markAt
} from "c/scheduleViews";
import { lockOf } from "./editing";

const SET_TIME = new Set(["F", "R"]);

function cellKey(dateValue, groupId, blockId) {
  return `${dateValue}|${groupId}|${blockId}`;
}

/**
 * The locks as the editor takes them, from the data module's: each locked cell's key
 * ("date|groupId|blockId"), and the hand key of one changed by hand (c/scheduleViews keysOfMark).
 */
export function lockedKeys(locks) {
  return new Set(
    (locks || []).flatMap((l) =>
      keysOfMark(cellKey(l.date, l.groupId, l.blockId), l.mark || LOCKED)
    )
  );
}

/** The data module's locks from the editor's keys: lockedKeys the other way. */
export function locksFrom(keys) {
  const marks = new Set(keys);
  const cells = new Set(
    [...marks].map((key) => key.split("|").slice(0, 3).join("|"))
  );
  return [...cells].map((key) => lockFor(lockOf(key), markAt(marks, key)));
}

/**
 * Each cell of the week as the Lock menu weighs it: { dateValue, groupId, blockIds (the
 * placement's, or the one Open block), filled (holds something a lock can keep: not a fixed or
 * recurring activity), setTime, locked (any of its blocks) }. A cell where the group isn't at camp
 * and nothing is placed isn't listed (there is nothing to keep), unless a lock was left on it.
 */
export function weekCells(days, locked, isAway) {
  const out = [];
  (days || []).forEach((day) => {
    if (day.problem) {
      return;
    }
    (day.groups || []).forEach((grp, g) => {
      groupCells(day, g).forEach((c) => {
        const blocks = day.blocks.slice(c.blockIndex, c.blockIndex + c.length);
        const isLocked = blocks.some((b) =>
          locked.has(cellKey(day.dateValue, grp.id, b.id))
        );
        // Nothing to keep where the group isn't at camp and nothing is placed; but a lock left
        // there (the group came to be away since) is listed, so it can be unlocked.
        if (!c.item && isAway(grp.id, blocks[0].id) && !isLocked) {
          return;
        }
        out.push({
          dateValue: day.dateValue,
          groupId: grp.id,
          blockIds: blocks.map((b) => b.id),
          filled: !!c.item && !SET_TIME.has(c.item.kind),
          setTime: !!c.item && SET_TIME.has(c.item.kind),
          locked: isLocked
        });
      });
    });
  });
  return out;
}

/**
 * The Lock menu: [{ value, label, change, keys }], change as setLocks takes it, keys every cell
 * ("date|groupId|blockId") whose lock the choice sets, locked already or not, as the server does
 * (GeneratedLockCells): a Lock sets the cells it locks, an Unlock every cell but a fixed or
 * recurring activity. An Undo or Redo of an earlier step leaves those as the director chose
 * (weekEditor lockChosen); an Open cell a shortcut Lock passes over is not one of them.
 * Offered:
 *   the cell keyboard focus last reached (cell: { dateValue, groupId, blockId, where }): Lock it
 *     (an Open cell too: kept empty) or Unlock it; never a fixed or recurring activity;
 *   the day shown in Daily View (day: { dateValue, name }), the group shown in Group View
 *     (group: { groupId, name }), and the focused cell's group's day: Lock when it has a filled
 *     cell not locked (the shortcuts lock only filled cells, as the server does), Unlock when it
 *     has a locked one.
 */
export function lockChoices(cells, { cell, day, group }) {
  const choices = [];
  const keysOf = (cellsIn) =>
    cellsIn.flatMap((c) =>
      c.blockIds.map((blockId) => cellKey(c.dateValue, c.groupId, blockId))
    );
  // locks: the cells of the scope a Lock reaches.
  const offer = (scope, cellsIn, change, name, locks) => {
    const lockCells = cellsIn.filter(locks);
    if (lockCells.some((c) => !c.locked)) {
      choices.push({
        value: `${LOCK}|${scope}`,
        label: `Lock ${name}`,
        change: { action: LOCK, ...change },
        keys: keysOf(lockCells)
      });
    }
    if (cellsIn.some((c) => c.locked)) {
      choices.push({
        value: `${UNLOCK}|${scope}`,
        label: `Unlock ${name}`,
        change: { action: UNLOCK, ...change },
        keys: keysOf(cellsIn.filter((c) => !c.setTime))
      });
    }
  };
  const shortcut = (c) => c.filled;
  if (cell) {
    const here = cells.filter(
      (c) =>
        c.dateValue === cell.dateValue &&
        c.groupId === cell.groupId &&
        c.blockIds.includes(cell.blockId) &&
        !c.setTime
    );
    offer(
      "cell",
      here,
      {
        dateValue: cell.dateValue,
        groupId: cell.groupId,
        blockId: cell.blockId
      },
      cell.where,
      (c) => !c.setTime
    );
  }
  if (day) {
    offer(
      "day",
      cells.filter((c) => c.dateValue === day.dateValue),
      { dateValue: day.dateValue },
      day.name,
      shortcut
    );
  }
  if (group) {
    offer(
      "group",
      cells.filter((c) => c.groupId === group.groupId),
      { groupId: group.groupId },
      group.name,
      shortcut
    );
  }
  if (cell) {
    offer(
      "groupDay",
      cells.filter(
        (c) => c.groupId === cell.groupId && c.dateValue === cell.dateValue
      ),
      { groupId: cell.groupId, dateValue: cell.dateValue },
      `${cell.groupName} · ${dayLabel(cell.dateValue).label}`,
      shortcut
    );
  }
  return choices;
}

/**
 * What a change did, said back for a screen reader: "Locked Bunk 1, Monday, Period 2." (commas,
 * not the screen's "·", which screen readers read unevenly).
 */
export function lockedText(choice) {
  const name = choice.label
    .replace(/^(Lock|Unlock) /, "")
    .split(" · ")
    .join(", ");
  return `${choice.change.action === LOCK ? "Locked" : "Unlocked"} ${name}.`;
}
