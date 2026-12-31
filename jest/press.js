// Pressing a button the way a person does: the cursor is on it first (jsdom's click() alone
// doesn't move it), and after the work the cursor must be somewhere real (CORE-6.43).
import { flush } from "./flush";

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Where the cursor is, through every shadow root. */
export function cursorNow() {
  let el = document.activeElement;
  while (el && el.shadowRoot && el.shadowRoot.activeElement) {
    el = el.shadowRoot.activeElement;
  }
  return el;
}

const describe = (el) =>
  el.dataset && el.dataset.id
    ? `[data-id="${el.dataset.id}"]`
    : el.tagName.toLowerCase();

/**
 * Focuses the element, clicks it, lets the screen settle, and fails when the cursor is on nothing
 * (the page itself) or on an element no longer in the page, while the work runs or after it.
 * Resolves where it ends.
 */
export async function press(element) {
  if (!element) {
    throw new Error("press(): no element to press");
  }
  element.focus();
  element.click();
  // While the work runs (CORE-6.43: the button keeps the cursor while it works).
  await Promise.resolve();
  await Promise.resolve();
  lost(element, "while its work ran");
  for (let round = 0; round < 3; round++) {
    await flush();
    await nextTask();
  }
  await flush();
  return lost(element, "after its work");
}

/** Where the cursor is, failing when that is nowhere real. */
function lost(element, when) {
  const now = cursorNow();
  if (!now || now === document.body) {
    throw new Error(
      `press(): ${when}, pressing ${describe(element)} left the cursor on nothing (CORE-6.43)`
    );
  }
  if (!now.isConnected) {
    throw new Error(
      `press(): ${when}, pressing ${describe(element)} left the cursor on ${describe(now)}, which is no longer in the page (CORE-6.43)`
    );
  }
  return now;
}
