/**
 * What the online page draws where something is still coming, or couldn't be read, which today's screen
 * has no counterpart of (grey outlines and Try Again: app/test/seats-coming-walk.test.ts walks them). Only
 * these three are left out of the comparison with today's, and only from the online side; with them the
 * cursor's place on the board, and, only while the board waits, the bar's View and Edit that stay put.
 */
interface Element {
  readonly tag?: unknown;
  readonly attributes?: Readonly<Record<string, unknown>>;
  readonly holds?: unknown;
}

const isOfComing = (one: unknown): boolean => {
  const { tag, attributes: is = {} } = (one ?? {}) as Element;
  return (
    (tag === "div" &&
      (is["data-id"] === "waiting" || is["data-id"] === "not-read")) ||
    (tag === "p" && is["role"] === "status")
  );
};

export function withoutComing(drawn: unknown): unknown {
  if (Array.isArray(drawn)) {
    return drawn.filter((one) => !isOfComing(one)).map(withoutComing);
  }
  if (typeof drawn !== "object" || drawn === null) {
    return drawn;
  }
  const { attributes: is } = drawn as Element;
  return Object.fromEntries(
    Object.entries(
      // The board's place takes the cursor when Try Again goes.
      is?.["data-id"] === "work"
        ? {
            ...drawn,
            attributes: Object.fromEntries(
              Object.entries(is).filter(([name]) => name !== "tabindex")
            )
          }
        : drawn
    ).map(([name, value]) => [name, withoutComing(value)])
  );
}

/** What stays on the bar while the board waits: View, and Edit with its Undo and Redo held. */
const staysOnTheBar = (one: unknown): boolean =>
  (one as Element).attributes?.["class"] === "bar-part bar-views" ||
  JSON.stringify(one).includes('"data-id":"edit-menu"');

/** A whole screen as it is compared with today's. */
export function screenWithoutComing(
  all: Readonly<Record<string, unknown>>
): unknown {
  const isWaiting = JSON.stringify(all["board"] ?? null).includes(
    '"data-id":"waiting"'
  );
  const bar = all["bar"];
  return withoutComing(
    isWaiting && Array.isArray(bar)
      ? { ...all, bar: bar.filter((one) => !staysOnTheBar(one)) }
      : all
  );
}
