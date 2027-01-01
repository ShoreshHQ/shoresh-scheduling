/**
 * What the page says until the app is up. It is drawn in index.html with nothing but the page's own
 * markup, so it looks right whichever file never came; these only change its words and fill its bar.
 * Used by the page's own small script (opening.ts) and by the app, which share nothing but the page.
 */
const box = (): HTMLElement | null => document.getElementById("opening");

const part = (name: string): Element | null =>
  document.querySelector(`#opening [data-part="${name}"]`);

const say = (name: string, words: string): void => {
  const at = part(name);
  // The same words again aren't read out again.
  if (at !== null && at.textContent !== words) {
    at.textContent = words;
  }
};

export const isOpening = (): boolean => box()?.dataset["state"] === "opening";

/** Reload is a way on, not something to do while all is well. */
export function waitWithoutReload(): void {
  part("reload")?.setAttribute("hidden", "");
}
const offerReload = (): void => {
  part("reload")?.removeAttribute("hidden");
};

export function sayItDidntOpen(
  title: string,
  why = "Check your connection."
): void {
  const at = box();
  if (at !== null) {
    at.dataset["state"] = "failed";
  }
  say("title", title);
  say("how", why);
  offerReload();
  // An outline of what is coming says it is still coming.
  for (const name of ["outline", "bar"]) {
    part(name)?.setAttribute("display", "none");
  }
}

/** Something of the page or the camp came just now. */
export function heard(): void {
  const at = box();
  if (at === null || !isOpening()) {
    return;
  }
  at.dataset["heard"] = String(Date.now());
  if (at.dataset["slow"] !== undefined) {
    delete at.dataset["slow"];
    say("how", "");
    waitWithoutReload();
  }
}

/** Nothing has come for a while, and nothing has failed. */
export function saySlow(): void {
  const at = box();
  if (at === null || !isOpening() || at.dataset["slow"] !== undefined) {
    return;
  }
  at.dataset["slow"] = "";
  say("how", "Slow connection. Still trying.");
  offerReload();
}

export function named(name: string): void {
  if (isOpening()) {
    say("title", `Opening ${name}`);
  }
}

/** The three things an opening waits for: the page's styles, the app, and the camp. */
const PIECES = ["styles", "app", "camp"] as const;

/** `share`: how much of it has come, of 1. The bar is what has come of all three, and never guesses. */
export function came(piece: (typeof PIECES)[number], share = 1): void {
  const at = box();
  if (at === null || !isOpening()) {
    return;
  }
  const had = Number(at.dataset[piece] ?? 0);
  at.dataset[piece] = String(Math.max(had, share));
  const all =
    PIECES.reduce((sum, one) => sum + Number(at.dataset[one] ?? 0), 0) /
    PIECES.length;
  part("waiting")?.remove();
  part("filled")?.setAttribute("width", `${String(Math.round(all * 100))}%`);
  heard();
}
