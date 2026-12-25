/**
 * Nothing that can be pressed is shown before the page's own font is in, or it would move under a
 * finger: a line above it wraps in one font and not in the other. A font slower than this, or one
 * that never comes, is not waited for: the system's shows, as on today's screens (ADR 0015).
 */
const FONT_MS = 3000;

export const fontFor = (words: string): Promise<unknown> =>
  Promise.allSettled(
    [400, 500, 600].map((weight) =>
      document.fonts.load(`${String(weight)} 1em Inter`, words)
    )
  );

/**
 * Once the wait is over without the font, the page's font is the system's from then on, so a late
 * font can't move a button until the page is loaded again. It is set through the page's own style
 * object, which the strict style policy allows (no inline style in the page itself).
 */
function useSystemFont(): void {
  const { documentElement } = document;
  const fonts = getComputedStyle(documentElement)
    .getPropertyValue("--scheduler-font-sans")
    .split(",")
    .filter((name) => !/inter/i.test(name));
  documentElement.style.setProperty("--scheduler-font-sans", fonts.join(","));
}

/** Resolves when the font has what `words` need, or when waiting is no longer worth it. */
export async function fontIn(words: string): Promise<void> {
  const waited = Symbol("waited");
  const first = await Promise.race([
    fontFor(words).then(() => "in"),
    new Promise<typeof waited>((resolve) =>
      setTimeout(resolve, FONT_MS, waited)
    )
  ]);
  if (first === waited) {
    useSystemFont();
  }
}
