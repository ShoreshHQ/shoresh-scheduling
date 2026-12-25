/**
 * What the page says until the app is up. It is drawn in index.html with nothing but the page's own
 * markup, so it looks right whichever file never came; these only change its words.
 */
const OPENING = "Opening Shoresh";

const part = (name: string): Element | null =>
  document.querySelector(`#opening [data-part="${name}"]`);

export const isOpening = (): boolean =>
  part("title")?.textContent.trim() === OPENING;

/** Reload is a way on, not something to do while all is well. */
export function waitWithoutReload(): void {
  part("reload")?.setAttribute("hidden", "");
}

export function sayItDidntOpen(
  title: string,
  why = "Check your connection."
): void {
  const [heading, how] = [part("title"), part("how")];
  if (heading !== null && how !== null) {
    heading.textContent = title;
    how.textContent = why;
  }
  part("reload")?.removeAttribute("hidden");
}
