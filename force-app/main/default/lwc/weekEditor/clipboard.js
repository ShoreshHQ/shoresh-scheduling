/**
 * The week editor's Copy and Paste (Greg decision 45) and cells chosen together, written apart
 * from its page so the page's own file stays well under Salesforce's size limit for one
 * JavaScript file (docs/ci-setup.md).
 *
 * Each function takes the page (c/weekEditor) first. Read: picked, chosen, focusKey,
 * editGrid, editCtx, schedule, isDaily, dayIndex, groupKey, clipboard, editor, conflict,
 * dailyGridLabel, groupGridLabel. Set: focusKey, chosen, clipboard. Called: handleCellSpace,
 * onlyShows, cellByKey, announce, refuse, say, slotName, runTool.
 */
import { pasteTool } from "./handEdits";
import { copyCells } from "./commands";

/**
 * The grid's cells inside the block of rows and columns two cells reach, the block grown down
 * or up until no cell in it runs out of it (a placement is chosen whole).
 */
function cellsInBlock(page, a, b) {
  const cells = page.editGrid.cells.filter((c) => c.slot);
  const end = (c) => c.row + (c.length || 1) - 1;
  const left = Math.min(a.column, b.column);
  const right = Math.max(a.column, b.column);
  const reach = {
    top: Math.min(a.row, b.row),
    bottom: Math.max(end(a), end(b))
  };
  const inside = (c) =>
    c.column >= left &&
    c.column <= right &&
    c.row <= reach.bottom &&
    end(c) >= reach.top;
  // A cell running out of the block, while there is one.
  const out = (c) => inside(c) && (c.row < reach.top || end(c) > reach.bottom);
  for (let found = cells.find(out); found; found = cells.find(out)) {
    reach.top = Math.min(reach.top, found.row);
    reach.bottom = Math.max(reach.bottom, end(found));
  }
  return cells.filter(inside);
}

/**
 * Cells chosen together (desktop useClipboardSelection: Cmd/Ctrl with a click adds or takes
 * off a cell; here Shift with a click, a Shift-drag, Shift with Left or Right, and Cmd/Ctrl+
 * Shift with an arrow also choose the block from where it started).
 */
export function handleCellSelect(page, event) {
  if (page.picked) {
    page.handleCellSpace(event);
    return;
  }
  const { key, extend } = event.detail;
  const cell = page.cellByKey(key);
  if (!cell || !cell.slot) {
    return;
  }
  let anchor = key;
  let keys;
  if (extend) {
    anchor = (page.chosen && page.chosen.anchor) || page.focusKey || key;
    const from = page.cellByKey(anchor) || cell;
    keys = new Set(cellsInBlock(page, from, cell).map((c) => c.key));
  } else {
    const focused = page.focusKey && page.cellByKey(page.focusKey);
    keys = new Set(
      page.chosen ? page.chosen.keys : focused ? [page.focusKey] : []
    );
    if (keys.has(key)) {
      keys.delete(key);
    } else {
      keys.add(key);
    }
  }
  page.focusKey = key;
  page.chosen = keys.size ? { anchor, keys } : null;
  page.announce(`${keys.size} selected`);
}

/** The cells Copy takes: those chosen together, else the one with keyboard focus. */
function cellsToCopy(page) {
  const grid = page.editGrid;
  if (!grid) {
    return [];
  }
  const keys = page.chosen
    ? page.chosen.keys
    : new Set(page.focusKey ? [page.focusKey] : []);
  return grid.cells.filter((c) => c.slot && keys.has(c.key));
}

/**
 * Where Paste puts the top left of what was copied: the top left of the cells chosen, else the
 * cell with keyboard focus ({ row, column } on the grid), or null.
 */
function pasteOrigin(page) {
  const grid = page.editGrid;
  if (!grid) {
    return null;
  }
  const cells = page.chosen
    ? grid.cells.filter((c) => c.slot && page.chosen.keys.has(c.key))
    : grid.cells.filter((c) => c.slot && c.key === page.focusKey);
  if (!cells.length) {
    return null;
  }
  return {
    row: Math.min(...cells.map((c) => c.row)),
    column: Math.min(...cells.map((c) => c.column))
  };
}

/** The day, bunk and time block (indexes) at a row and column of the grid on screen, or null. */
function slotAtGrid(page, grid, row, column) {
  if (
    row < 0 ||
    column < 0 ||
    row >= grid.rows.length ||
    column >= grid.columns.length
  ) {
    return null;
  }
  const week = page.schedule.days;
  if (page.isDaily) {
    const day = week[page.dayIndex];
    return day && day.groups[column] && day.blocks[row]
      ? { day: page.dayIndex, group: column, block: row }
      : null;
  }
  const day = week[column];
  if (!day || day.problem) {
    return null;
  }
  const refKey = (ref) => ref.id || ref.name;
  const group = day.groups.findIndex((grp) => refKey(grp) === page.groupKey);
  const block = day.blocks.findIndex(
    (blk) => refKey(blk) === grid.rows[row].key
  );
  return group < 0 || block < 0 ? null : { day: column, group, block };
}

/**
 * Copy (Edit, or Cmd/Ctrl+C on the grid): what the cells hold, by where they sit, for Paste,
 * fixed and recurring activities and times a bunk isn't at camp included (a paste is a hand
 * edit, Greg 2026-10-26).
 */
export function handleCopy(page) {
  const cells = cellsToCopy(page);
  if (!cells.length) {
    return;
  }
  const step = copyCells(page.editCtx, cells);
  if (step.refused) {
    page.refuse(step.refused);
    return;
  }
  page.clipboard = step.clip;
  page.say(step.said);
}

/**
 * Paste (Edit, or Cmd/Ctrl+V on the grid): what was copied goes in with its top left at the
 * cell with focus (or the top left of the cells chosen), on this bunk or day or another, as one
 * Undo step and by Copy day to…'s rules (tools.js pasteEdit). What has no room on the grid is
 * left out and said.
 */
export function handlePaste(page, { keepFocus = false } = {}) {
  const clip = page.clipboard;
  const origin = pasteOrigin(page);
  const grid = page.editGrid;
  if (!clip || !origin || !grid) {
    return;
  }
  const first = slotAtGrid(page, grid, origin.row, origin.column);
  const where = first
    ? page.slotName(first)
    : page.isDaily
      ? page.dailyGridLabel
      : page.groupGridLabel;
  const tool = pasteTool(
    page.editCtx,
    clip,
    origin,
    (row, column) => slotAtGrid(page, grid, row, column),
    where
  );
  page.chosen = null;
  page.runTool(tool, { keepFocus });
}

/**
 * Before a paste: the cell it starts at is brought into view. True when none of it could be seen,
 * so nothing is pasted yet (LOCK-4.15).
 */
export function pasteOnlyShows(page, how) {
  const at = page.clipboard && pasteOrigin(page);
  const first =
    at &&
    page.editGrid.cells.find(
      (c) =>
        c.column === at.column &&
        c.row <= at.row &&
        at.row < c.row + (c.length || 1)
    );
  return !!first && page.onlyShows({ key: first.key, ...how });
}

/** Cmd/Ctrl+C and Cmd/Ctrl+V on the grid: Copy and Paste. True when it was one of them. */
export function clipboardShortcut(page, event) {
  if (
    !(event.ctrlKey || event.metaKey) ||
    event.altKey ||
    event.shiftKey ||
    page.editor ||
    page.conflict
  ) {
    return false;
  }
  const key = String(event.key).toLowerCase();
  if (key === "c") {
    event.preventDefault();
    handleCopy(page);
    return true;
  }
  if (key === "v") {
    event.preventDefault();
    if (!pasteOnlyShows(page, { repeat: event.repeat })) {
      handlePaste(page, { keepFocus: true });
    }
    return true;
  }
  return false;
}
