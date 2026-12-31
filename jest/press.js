// Pressing a button the way a person does: the cursor is on it first (jsdom's click() alone
// doesn't move it), and the cursor must be somewhere real while the work runs and after it
// (CORE-6.43).
import { flush } from "./flush";

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));
const ROUNDS = 4;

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
 * Watches the pressed button for losing the cursor to nothing. Whether it was taken out of the
 * page is looked at each round: synthetic shadow's MutationObserver doesn't report changes inside
 * a shadow root to an observer on the page.
 */
function watch(element) {
  const seen = [];
  const blurred = (event) => {
    const from = event.composedPath ? event.composedPath()[0] : event.target;
    // To nothing: synthetic shadow gives the document itself as where the cursor went.
    const to = event.relatedTarget;
    const nothing = !to || to === document || to === document.body;
    if (from === element && nothing && !seen.includes("blurred to nothing")) {
      seen.push("blurred to nothing");
    }
  };
  // Watched at the document, before synthetic shadow retargets the event (blur too: jsdom's
  // blur() may send no focusout).
  document.addEventListener("focusout", blurred, true);
  document.addEventListener("blur", blurred, true);
  return {
    seen,
    stop() {
      document.removeEventListener("focusout", blurred, true);
      document.removeEventListener("blur", blurred, true);
    }
  };
}

/**
 * Focuses the element, clicks it, and lets the screen settle, looking at the cursor between
 * tasks, round by round: fails when it is on nothing (the page itself) or on an element no longer
 * in the page, while the work runs or after it. Work held open by a test is looked at the same
 * way: press() resolves without waiting for it. Resolves where the cursor ends.
 */
export async function press(element) {
  if (!element) {
    throw new Error("press(): no element to press");
  }
  element.focus();
  // A disabled or unfocusable element takes no cursor, silently: then nothing would be tested.
  if (cursorNow() !== element) {
    throw new Error(
      `press(): the cursor can't be put on ${describe(element)} (disabled, or not focusable), so no person could press it this way`
    );
  }
  const watching = watch(element);
  try {
    element.click();
    // The cursor is looked at between tasks, once the page's microtasks have all run: a gap of a
    // few microtasks between a redraw and the cursor's place is no wait a person sees, and a
    // check inside one would fail by chance. Rounds, not a loop: each waits for the one before.
    const rounds = [...Array(ROUNDS)].map((_, round) => round);
    await rounds.reduce(
      (chain, round) =>
        chain.then(async () => {
          await nextTask();
          // jsdom leaves the cursor on a button made disabled; a browser drops it to the page.
          if (element.isConnected && element.disabled) {
            throw new Error(
              `press(): round ${round + 1}, ${describe(element)} was disabled while its work ran: the cursor drops to the page (CORE-6.43)`
            );
          }
          lost(element, `round ${round + 1}`, watching.seen);
        }),
      Promise.resolve()
    );
    await flush();
    return lost(element, "after its work", watching.seen);
  } finally {
    watching.stop();
  }
}

/** Where the cursor is, failing when that is nowhere real. */
function lost(element, when, seen) {
  if (!element.isConnected && !seen.includes("taken away")) {
    seen.push("taken away");
  }
  const now = cursorNow();
  const what = seen.length ? ` (the button was ${seen.join(", then ")})` : "";
  if (!now || now === document.body) {
    throw new Error(
      `press(): ${when}, pressing ${describe(element)} left the cursor on nothing${what} (CORE-6.43)`
    );
  }
  if (now.disabled) {
    throw new Error(
      `press(): ${when}, pressing ${describe(element)} left the cursor on ${describe(now)}, which is disabled: a browser drops it to the page${what} (CORE-6.43)`
    );
  }
  if (!now.isConnected) {
    throw new Error(
      `press(): ${when}, pressing ${describe(element)} left the cursor on ${describe(now)}, which is no longer in the page${what} (CORE-6.43)`
    );
  }
  return now;
}
