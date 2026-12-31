import { focusedNow } from "c/errors";

// LWC draws a whole screen, children included, in one microtask queued when its state changes,
// which is before the work's answer reaches here: a few turns on, the redraw is done. (No timer:
// components may not start one.)
const TURNS = 5;
const afterDrawn = () =>
  [...Array(TURNS)].reduce(
    (chain) => chain.then(() => undefined),
    Promise.resolve()
  );

// The buttons whose work is running: a press on one again is ignored.
const working = new WeakSet();

/**
 * The one way to run what a pressed button starts (CORE-6.43). A button that is disabled or taken
 * away while its work runs loses the cursor, so the button is never disabled: while the work runs
 * it keeps the cursor, says it is busy (aria-disabled here; its busy words and aria-busy are the
 * screen's), and a press on it again is ignored. And every press says where the cursor goes after:
 *
 *   pressed(this, event, {
 *     work: () => this.save(line),               // the whole job, reading the latest included
 *     cursor: (result) => '[data-id="undo"]',    // where it goes after; null for `otherwise`
 *     otherwise: "[data-heading]"                // when that place isn't on the screen
 *   });
 *
 * It refuses to run (throws) without all three. After the work, once the screen has drawn, the
 * cursor goes to the place `cursor` names, found in the owner's template, else to `otherwise`.
 * A cursor the person moved meanwhile stays: it is moved only from the pressed button itself, or
 * from nowhere (the page, or a part taken away). The screen left meanwhile: nothing is done.
 * Failures are the work's to show; one it throws is thrown again, after the cursor has its place.
 * Resolves what the work resolved.
 */
export function pressed(owner, event, { work, cursor, otherwise } = {}) {
  if (typeof work !== "function") {
    throw new Error("pressed(): no work to run");
  }
  if (typeof cursor !== "function") {
    throw new Error("pressed(): say where the cursor goes after (cursor)");
  }
  if (typeof otherwise !== "string" || !otherwise) {
    throw new Error(
      "pressed(): say where the cursor goes when that place is gone (otherwise)"
    );
  }
  const button = event ? event.currentTarget : null;
  if (button && working.has(button)) {
    return Promise.resolve(undefined);
  }
  const done = holdBusy(button);
  const place = (result, error) =>
    afterDrawn().then(() => {
      if (!owner.isConnected || movedAway(button)) {
        return;
      }
      const wanted = cursor(result, error);
      const target =
        (wanted && owner.template.querySelector(wanted)) ||
        owner.template.querySelector(otherwise);
      if (target) {
        target.focus();
      }
    });
  let running;
  try {
    running = Promise.resolve(work());
  } catch (error) {
    running = Promise.reject(error);
  }
  return running.then(
    (result) => {
      done();
      return place(result).then(() => result);
    },
    (error) => {
      done();
      return place(undefined, error).then(() => {
        if (owner.isConnected) {
          throw error;
        }
      });
    }
  );
}

/** Marks the button busy, still focusable; resolves a function that takes the mark away. */
function holdBusy(button) {
  if (!button || typeof button.setAttribute !== "function") {
    return () => undefined;
  }
  working.add(button);
  const was = button.getAttribute("aria-disabled");
  button.setAttribute("aria-disabled", "true");
  return () => {
    working.delete(button);
    if (was === null) {
      button.removeAttribute("aria-disabled");
    } else {
      button.setAttribute("aria-disabled", was);
    }
  };
}

/** The person put the cursor somewhere real that isn't the pressed button. */
function movedAway(button) {
  const now = focusedNow();
  return !!now && now !== document.body && now !== button && now.isConnected;
}
