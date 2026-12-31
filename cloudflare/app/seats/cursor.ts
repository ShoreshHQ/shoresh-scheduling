/**
 * Where the cursor goes after a change (WCAG 2.4.3), for what was drawn anew with it: the page names the
 * places, in order of preference (`focusAfter`), and the first that is there and takes it gets it. Done
 * only once what was drawn has drawn itself, which is a step after the page's own render (a menu's own
 * button is off until then and takes no cursor): in the step that measures the bar, never by waiting a time.
 */
export interface Room {
  readonly querySelector: (selector: string) => HTMLElement | null;
  /** What has the cursor, or null. */
  readonly activeElement: Element | null;
}

/**
 * Puts the cursor on the first of `selectors` that is on the page and not disabled, unless the person has put
 * it on something else since: then it stays there. Says whether the cursor was put.
 */
export function placeCursor(room: Room, selectors: readonly string[]): boolean {
  const target = selectors
    .map((selector) => room.querySelector(selector))
    .find(
      (one) =>
        one !== null &&
        !(one as { disabled?: boolean }).disabled &&
        typeof one.focus === "function"
    );
  if (target === undefined || target === null) {
    return false;
  }
  const at = room.activeElement;
  if (at !== null && at !== target) {
    return false;
  }
  target.focus();
  return true;
}
