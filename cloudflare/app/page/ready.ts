import { focusedNow, nowhere } from "c/errors";

/** Looks inside components (their shadow roots) for the first element that matches. */
function deepFind(root: ParentNode, selector: string): HTMLElement | null {
  const here = root.querySelector<HTMLElement>(selector);
  if (here !== null) {
    return here;
  }
  for (const one of root.querySelectorAll("*")) {
    const inside = one.shadowRoot && deepFind(one.shadowRoot, selector);
    if (inside) {
      return inside;
    }
  }
  return null;
}

const EVERY_MS = 100;
const LONGEST_MS = 10_000;

/**
 * Once the camp has opened, the keyboard's place is Roots' heading, so a screen reader says the screen
 * is there and ready. It says nothing of its own: the heading is already on the page. It keeps out of
 * the way of anyone who has already put the cursor somewhere, and gives up when Roots isn't the screen.
 */
export function placeKeyboardOnRoots(page: Document): void {
  let waited = 0;
  const look = (): void => {
    if (!nowhere(focusedNow())) {
      return;
    }
    const roots = deepFind(page, "c-roots");
    const heading = roots?.shadowRoot
      ? deepFind(roots.shadowRoot, "[data-heading]")
      : null;
    if (heading !== null && heading.getClientRects().length > 0) {
      heading.focus({ preventScroll: true });
      return;
    }
    waited += EVERY_MS;
    if (waited < LONGEST_MS) {
      setTimeout(look, EVERY_MS);
    }
  };
  look();
}
