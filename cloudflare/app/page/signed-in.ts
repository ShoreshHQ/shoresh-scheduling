/**
 * Who is signed in on a camp's own site, and Sign Out, first on the Settings screen: on a shared
 * computer the next person must not stay signed in as the last. Everyone has it. The page for
 * someone not let in has the same link (page/refusal.html).
 */
import { isSentToSignIn } from "../../../screens/records/not-sent.ts";
import { WAIT_MS } from "../../../screens/records/web.ts";

/** Cloudflare Access answers this itself, at the front of whatever address the site is on. */
const SIGN_OUT = "/cdn-cgi/access/logout";
/** The screen itself: the menu's Settings entry carries the same mark. */
const SETTINGS = 'div[data-screen="learned"]';
const LOOK_MS = 250;

/** Looks inside components (their shadow roots) for the first element that matches. */
export function deepFind(
  root: ParentNode,
  selector: string
): HTMLElement | null {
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

const ASK_AGAIN_MS = 5000;
const waiting = new WeakMap<IntersectionObserver, number>();

/**
 * For a card whose question of who is signed in got no answer: has `shown` told anew about `at` in a
 * while, so it asks again if that is still on the screen.
 */
export function lookAgain(shown: IntersectionObserver, at: Element): void {
  clearTimeout(waiting.get(shown));
  waiting.set(
    shown,
    window.setTimeout(() => {
      if (at.isConnected) {
        shown.unobserve(at);
        shown.observe(at);
      }
    }, ASK_AGAIN_MS)
  );
}

/** The email signed in with, or null when it can't be told now. */
async function emailNow(): Promise<string | null> {
  try {
    const response = await fetch("me", {
      redirect: "manual",
      signal: AbortSignal.timeout(WAIT_MS)
    });
    if (isSentToSignIn(response) || !response.ok) {
      return null;
    }
    return ((await response.json()) as { answer: { email: string } }).answer
      .email;
  } catch {
    return null;
  }
}

export function signedInSettings(page: Document): void {
  // In the People card's own looks (page/people.css).
  const card = document.createElement("section");
  card.className = "people";
  card.dataset["id"] = "signed-in";
  const row = document.createElement("p");
  row.className = "people-said people-rows";
  const email = document.createElement("span");
  email.className = "people-who";
  const out = document.createElement("a");
  out.className = "slds-button slds-button_neutral";
  out.href = SIGN_OUT;
  out.textContent = "Sign Out";
  row.append(email, out);
  card.append(row);

  // Asked each time it is shown: someone else may have signed in since, in another tab.
  new IntersectionObserver((seen) => {
    if (seen.some((one) => one.isIntersecting)) {
      void emailNow().then((now) => {
        // Nobody, rather than whoever it was the last time, when it can't be told.
        email.textContent = now ?? "";
      });
    }
  }).observe(card);

  let settings: HTMLElement | null = null;
  // Looked for now and then: a MutationObserver is shown nothing inside a component here.
  setInterval(() => {
    if (settings?.isConnected !== true) {
      settings = deepFind(page, SETTINGS);
    }
    // Kept first, above the People card, which comes once the camp says who may have it.
    if (settings !== null && settings.firstElementChild !== card) {
      settings.prepend(card);
    }
  }, LOOK_MS);
}
