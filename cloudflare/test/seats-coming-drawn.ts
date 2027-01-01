/**
 * What the online page draws where something is still coming, or couldn't be read, which today's screen
 * has no counterpart of (grey outlines and Try Again: app/test/seats-coming-walk.test.ts walks them). Only
 * these three are left out of the comparison with today's, and only from the online side; with them the
 * cursor's place on the board, and, only while the board waits, the bar's View and Edit that stay put.
 * One of the three drawn when nothing is being read, or nothing failed to be, fails the comparison here.
 */
import assert from "node:assert/strict";

interface Element {
  readonly tag?: unknown;
  readonly attributes?: Readonly<Record<string, unknown>>;
  readonly holds?: unknown;
}

/** Whether a place's seats are being read now, and whether they couldn't be. */
export interface Coming {
  readonly isReading: boolean;
  readonly isLost: boolean;
}
export const ALL_READ: Coming = { isReading: false, isLost: false };

/** The text drawn in something, however deep. */
function wordsIn(drawn: unknown): string {
  if (Array.isArray(drawn)) {
    return drawn.map(wordsIn).join(" ");
  }
  if (typeof drawn === "object" && drawn !== null) {
    return wordsIn((drawn as Element).holds);
  }
  return typeof drawn === "string" ? drawn : "";
}

/** What of it this is, and whether it may be there now; null: no part of it. */
function ofComing(
  one: unknown,
  due: Coming
): { readonly what: string; readonly may: boolean } | null {
  const { tag, attributes: is = {}, holds } = (one ?? {}) as Element;
  if (tag === "div" && is["data-id"] === "waiting") {
    return { what: "grey blocks", may: due.isReading };
  }
  if (tag === "div" && is["data-id"] === "not-read") {
    return { what: "Try Again", may: due.isLost };
  }
  // Silent, it is only the place the words come to.
  if (tag === "p" && is["role"] === "status") {
    const isSilent = wordsIn(holds).trim() === "";
    return { what: "Loading, said", may: isSilent || due.isReading };
  }
  return null;
}

export function withoutComing(drawn: unknown, due: Coming): unknown {
  if (Array.isArray(drawn)) {
    return drawn
      .filter((one) => {
        const found = ofComing(one, due);
        assert.ok(
          found?.may !== false,
          `${found?.what ?? ""} drawn with ${JSON.stringify(due)}`
        );
        return found === null;
      })
      .map((one) => withoutComing(one, due));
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
    ).map(([name, value]) => [name, withoutComing(value, due)])
  );
}

/** What stays on the bar while the board waits: View, and Edit with its Undo and Redo held. */
const staysOnTheBar = (one: unknown): boolean =>
  (one as Element).attributes?.["class"] === "bar-part bar-views" ||
  JSON.stringify(one).includes('"data-id":"edit-menu"');

/** A whole screen as it is compared with today's. */
export function screenWithoutComing(
  all: Readonly<Record<string, unknown>>,
  due: { readonly board: Coming; readonly clear: Coming }
): unknown {
  const isWaiting = JSON.stringify(all["board"] ?? null).includes(
    '"data-id":"waiting"'
  );
  const bar = all["bar"];
  const shown =
    isWaiting && Array.isArray(bar)
      ? { ...all, bar: bar.filter((one) => !staysOnTheBar(one)) }
      : all;
  // Clear reads the season for itself; everything else waits on the board's reads.
  return Object.fromEntries(
    Object.entries(shown).map(([name, value]) => [
      name,
      withoutComing(value, name.startsWith("clear") ? due.clear : due.board)
    ])
  );
}
