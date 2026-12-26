// The rows a dropdown's keys move between: a menu's items, or a plain dropdown's marked rows.
const ROWS =
  '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [data-pop-row]';
// A component that has rows of its own (a pop-over, c-rail-sub; the Why list): the page can't see
// into it, so it stands for one row, with focusRow(last) to put focus on its first or last.
const OF_ROWS = "[data-pop-rows]";

/** The row an event came from, if it came from one of this dropdown's; a pop-over's rows are its own. */
export function rowOf(host, target) {
  if (!target || target === host || !target.closest) {
    return null;
  }
  const row = target.closest(`${ROWS}, ${OF_ROWS}`);
  return row && row !== host && host.contains(row) ? row : null;
}

/** The dropdown's own rows that can take focus now, in order: not those inside its pop-overs. */
export function rowsOf(host) {
  return [...host.querySelectorAll(`${ROWS}, ${OF_ROWS}`)].filter((row) => {
    const within = row.parentElement && row.parentElement.closest(OF_ROWS);
    return (
      !row.disabled &&
      row.getAttribute("aria-disabled") !== "true" &&
      (!within || within === host || !host.contains(within))
    );
  });
}

function focusOn(row, last) {
  if (row.matches(OF_ROWS)) {
    row.focusRow(last);
  } else {
    row.focus();
  }
}

/** Focus on the "first" or "last" of these rows, or the "next" or "previous" after one of them. */
export function focusAt(rows, where, from = null) {
  if (!rows.length) {
    return;
  }
  let index = 0;
  if (where === "last") {
    index = rows.length - 1;
  } else if (where === "next" || where === "previous") {
    const at = rows.indexOf(from);
    const step = where === "next" ? 1 : -1;
    index = at < 0 ? 0 : (at + step + rows.length) % rows.length;
  }
  focusOn(rows[index], where === "last" || where === "previous");
}

export const MOVES = {
  ArrowDown: "next",
  ArrowUp: "previous",
  Home: "first",
  End: "last"
};

/**
 * Up and Down inside a component of rows (rows: its own, in order). From its first or last, and
 * for every other key, the dropdown it is in takes over.
 */
export function moveWithin(event, rows) {
  const at = rows.indexOf(event.target);
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  const next = at >= 0 && step && rows[at + step];
  if (next) {
    event.preventDefault();
    event.stopPropagation();
    next.focus();
  }
}

/**
 * How far to move something so it stays on the page across, 8 px from the edge. rect: where it
 * is; width: the page's.
 */
export function backOnPage(rect, width) {
  if (rect.right > width - 8) {
    return Math.max(8 - rect.left, width - 8 - rect.right);
  }
  return rect.left < 8 ? 8 - rect.left : 0;
}
