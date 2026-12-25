/**
 * How long a preview camp lives: as long as its tab, and a day at most (Greg, 2026-12-25).
 *
 * A tab says it is here every few seconds, and as its page is left, in its own sessionStorage. The browser
 * gives that back to a closed tab it opens again, or a session it restores, so a page that finds the camp
 * of a tab last here longer ago than `LEFT` gives it up, unless the browser says it only put the tab to
 * sleep. One that never can say so (Safari, Firefox) may bring back a tab it shut down as if it had been
 * closed: there the camp is kept, a closed tab's too, until its day is up (Greg, 2026-12-25).
 */
import type { Save, Shelf } from "./shelf.ts";

const MINUTE = 60_000;
/** A reload, Back or Forward is back sooner. */
export const LEFT = MINUTE;
/** From the moment a camp is chosen, however much it is used. */
export const DAY = 24 * 60 * MINUTE;
const BEAT = 10_000;
/** The browser may show a page again as it was left for this long (Chrome's own limit). */
const SHOWN_AGAIN = 10 * MINUTE;

const [KEPT, HERE, SIGN, CAMP] = [
  "app-kept ",
  "app-here",
  "app-left ",
  "app-camp"
];

/** What a camp is kept under in its tab. */
export const nameOf = (camp: string): string => KEPT + camp;

const namesIn = (storage: Storage, start: string): string[] =>
  Object.keys(storage).filter((name) => name.startsWith(start));

function idOf(said: string | null): string | null {
  try {
    return (JSON.parse(said ?? "") as { id: string }).id;
  } catch {
    return null;
  }
}
/** The ids of all this tab keeps. */
export const idsHere = (): string[] =>
  namesIn(sessionStorage, KEPT).flatMap(
    (name) => idOf(sessionStorage.getItem(name)) ?? []
  );

/** Every id whose page was left, with when it may be deleted. No sign: its tab is open, asleep or crashed, or can't be told from one asleep. */
export const signs = (): Map<string, number> =>
  new Map(
    namesIn(localStorage, SIGN).map((name) => [
      name.slice(SIGN.length),
      Number(localStorage.getItem(name))
    ])
  );
const sign = (id: string, until: number): void => {
  localStorage.setItem(SIGN + id, String(until));
};
export const unsign = (id: string): void => {
  localStorage.removeItem(SIGN + id);
};

/** A browser that refuses one of its stores has nothing there to say it of. */
function trying(work: () => void): void {
  try {
    work();
  } catch {
    // As if it weren't asked.
  }
}

function sayHere(): void {
  trying(() => {
    sessionStorage.setItem(HERE, String(Date.now()));
  });
  // A tab copied from this one may have signed for them as it went.
  trying(() => {
    idsHere().forEach(unsign);
  });
}

/** Forgets these camps: without its key nobody can read one, and `tidy` deletes what is left. */
function forget(names: readonly string[]): void {
  for (const name of names) {
    const id = idOf(sessionStorage.getItem(name));
    sessionStorage.removeItem(name);
    if (id !== null) {
      trying(() => {
        sign(id, 0);
      });
    }
  }
  sessionStorage.removeItem(CAMP);
}

/** Whether the browser put this tab to sleep since it was last here; undefined where it never says. */
const wasAsleep = (): boolean | undefined =>
  (document as { wasDiscarded?: boolean }).wasDiscarded;

/**
 * Before anything of a camp is read: whether this tab may go on with what it keeps. If not, it keeps
 * nothing now, and the page goes to where a camp is chosen. Two scripts of a page may ask: both hear the same.
 */
export function comesBack(): boolean {
  const { dataset } = document.documentElement;
  if (dataset["gone"] !== undefined) {
    return false;
  }
  try {
    const names = namesIn(sessionStorage, KEPT);
    const last = Number(sessionStorage.getItem(HERE));
    // Since the page was asked for, however long its files took. A clock set back is no time gone by.
    const away = performance.timeOrigin - last;
    const isClosed = wasAsleep() === false;
    if (names.length === 0 || away < (isClosed ? LEFT : DAY)) {
      return true;
    }
    dataset["gone"] = isClosed ? "left" : "day";
    forget(names);
    return false;
  } catch {
    // Nothing is kept in a tab that has no store of its own.
    return true;
  } finally {
    sayHere();
  }
}

/** Says from now on that this tab is here, and signs for what it keeps when its page is left. */
export function staysHere(): void {
  setInterval(sayHere, BEAT);
  document.addEventListener("visibilitychange", sayHere);
  addEventListener("pagehide", ({ persisted }) => {
    sayHere();
    if (wasAsleep() === undefined) {
      // It may come back all day: with no sign its records go with the day (`tidy`).
      return;
    }
    // Twice as long as the tab itself has: it may be on its way.
    const until = Date.now() + (persisted ? SHOWN_AGAIN : 0) + 2 * LEFT;
    trying(() => {
      idsHere().forEach((id) => {
        sign(id, until);
      });
    });
  });
  addEventListener("pageshow", ({ persisted }) => {
    // Shown as it was left: another page may have changed or ended the camp since.
    if (persisted) {
      sayHere();
      location.reload();
    }
  });
}

const isOver = (started: number): boolean => Date.now() - started >= DAY;

/** The camp's day is up: it is given up, and the first page says so. */
export class DayOver extends Error {}
export function holdToItsDay(started: number): void {
  if (isOver(started)) {
    throw new DayOver("the day is up");
  }
}
export function endDay(name: string): void {
  document.documentElement.dataset["gone"] = "day";
  trying(() => {
    forget([name]);
  });
}
const DAY_OVER = "#day-over";
/** To the first page, which says why when it is the day (in its address: a tab may have no store). */
export function toFirst(): void {
  const { gone } = document.documentElement.dataset;
  location.replace(gone === "day" ? `../${DAY_OVER}` : "../");
}
/** Whether the first page is to say so: once. */
export function isDayOverSaid(): boolean {
  if (location.hash === DAY_OVER) {
    history.replaceState(null, "", location.pathname);
    return true;
  }
  return document.documentElement.dataset["gone"] === "day";
}

/** The shelf until its day is up: asked before each save, and when the person comes back to the page. */
export function forItsDay(shelf: Shelf, ends: () => void): Shelf {
  let hasEnded = false;
  const ended = (): boolean => {
    if (!hasEnded && isOver(shelf.started)) {
      hasEnded = true;
      ends();
    }
    return hasEnded;
  };
  const look = (): void => {
    if (document.visibilityState === "visible") {
      ended();
    }
  };
  document.addEventListener("visibilitychange", look);
  addEventListener("focus", look);
  const { had, isLost, isForgetful, started, clear } = shelf;
  return {
    had,
    isLost,
    isForgetful,
    started,
    clear,
    // Unanswered once it has ended: the page is on its way to the first one, which says why.
    keep: (save: Save) =>
      ended() ? new Promise(() => undefined) : shelf.keep(save)
  };
}
