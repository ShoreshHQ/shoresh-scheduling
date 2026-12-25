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
/** A reload may come just before the page it replaces lets go. */
const LONGEST_HANDOVER = 1_000;
/** The browser may show a page again as it was left for this long (Chrome's own limit). */
const SHOWN_AGAIN = 10 * MINUTE;

const [KEPT, HERE, SIGN, CAMP, TAB, COPIED, WENT] = [
  "app-kept ",
  "app-here",
  "app-left ",
  "app-camp",
  "app-tab",
  "app-copied",
  "app-went"
];

/** What a camp is kept under in its tab. */
export const nameOf = (camp: string): string => KEPT + camp;

const namesIn = (storage: Storage, start: string): string[] =>
  Object.keys(storage).filter((name) => name.startsWith(start));

/** What a tab says of a camp it keeps, beside its key. */
interface Kept {
  readonly id: string;
  /** When it was chosen, as its records say too: this is only to end it without opening it. */
  readonly started: number;
}
function keptAt(name: string): Kept | null {
  try {
    return JSON.parse(sessionStorage.getItem(name) ?? "") as Kept;
  } catch {
    return null;
  }
}
/** The ids of all this tab keeps. */
export const idsHere = (): string[] =>
  namesIn(sessionStorage, KEPT).flatMap((name) => keptAt(name)?.id ?? []);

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

const holding = new Map<
  string,
  { readonly granted: Promise<boolean>; readonly stop: AbortController }
>();
/** Holds this name for as long as the page is there, as soon as no other page does. */
export function hold(
  name: string
): NonNullable<ReturnType<typeof holding.get>> {
  const already = holding.get(name);
  if (already !== undefined) {
    return already;
  }
  const stop = new AbortController();
  const granted = new Promise<boolean>((resolve, reject) => {
    navigator.locks
      .request(name, { signal: stop.signal }, () => {
        resolve(true);
        return new Promise(() => undefined);
      })
      .catch((error: unknown) => {
        if (stop.signal.aborted) {
          resolve(false);
        } else {
          reject(new Error("no locks here", { cause: error }));
        }
      });
  });
  const one = { granted, stop };
  holding.set(name, one);
  return one;
}
/** Waits for it no more: another page has it, and may let go of it only to have it again. */
export function letGo(name: string): void {
  // Nothing, once it is granted.
  holding.get(name)?.stop.abort();
  holding.delete(name);
}
/** Whether this page has it; when another page goes on having it, this one waits no more. */
export async function held(name: string): Promise<boolean> {
  const { granted } = hold(name);
  const late = setTimeout(() => {
    letGo(name);
  }, LONGEST_HANDOVER);
  const isHeld = await granted;
  if (isHeld) {
    clearTimeout(late);
  }
  return isHeld;
}
/**
 * Whether the page before this one was this tab's own, as far as the browser says (the Navigation API). One
 * back from another site can't be told from a copy made while it was there.
 */
function isFromHere(): boolean {
  const { navigation } = globalThis as {
    navigation?: { readonly activation?: { readonly from: unknown } | null };
  };
  const activation = navigation?.activation;
  return activation === undefined || activation?.from != null;
}
/** The ids that came with a tab this one was copied from; null until it is known, and where it can't be. */
let copied: readonly string[] | null = null;
/**
 * A tab's name goes with all else when the tab is copied. A page proves it is still the first tab by what the
 * page before it left as it went (`WENT`, used once): a copy is made of a page that is there, or asleep, so it
 * has none. In doubt, as after sleep or a crash, it is a copy: it takes a name of its own, and what it came with
 * stays the first tab's to end. That keeps a camp twice at worst, and never ends another tab's.
 */
async function named(): Promise<void> {
  const tab = sessionStorage;
  const name = tab.getItem(TAB);
  const isProven = tab.getItem(WENT) !== null && isFromHere();
  tab.removeItem(WENT);
  if (name !== null && isProven && (await held(`${TAB} ${name}`))) {
    copied = JSON.parse(tab.getItem(COPIED) ?? "[]") as string[];
    return;
  }
  const all = name === null ? [] : idsHere();
  const own = crypto.randomUUID();
  await held(`${TAB} ${own}`);
  tab.setItem(COPIED, JSON.stringify(all));
  tab.setItem(TAB, own);
  copied = all;
}
let naming: Promise<void> | undefined;
/** Whether this camp was kept by this tab itself, so that its end is the camp's. */
export async function isOwn(id: string): Promise<boolean> {
  await (naming ??= named());
  return isKnownOwn(id);
}
const isKnownOwn = (id: string): boolean =>
  copied !== null && !copied.includes(id);

/** A browser that refuses one of its stores has nothing there to say it of. */
function trying(work: () => void): void {
  try {
    work();
  } catch {
    // As if it weren't asked.
  }
}

let hasLeft = false;
function sayHere(): void {
  if (hasLeft) {
    // The page is hidden after it is left: what was signed for as it went stays signed for.
    return;
  }
  trying(() => {
    sessionStorage.setItem(HERE, String(Date.now()));
  });
  // A tab copied from this one may have signed for them as it went.
  trying(() => {
    idsHere().forEach(unsign);
  });
}

/**
 * Forgets these camps: without its key this tab can read none. What is left is signed for already if a page of
 * this tab ended; if not, a tab it was copied from may be asleep with it, and it goes with its day.
 */
function forget(names: readonly string[]): void {
  for (const name of names) {
    sessionStorage.removeItem(name);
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
  (naming ??= named()).catch(() => undefined);
  document.addEventListener("visibilitychange", sayHere);
  // The page before this one may go, and sign as it does, only after this one has begun.
  addEventListener("storage", ({ key, newValue }) => {
    if (newValue !== null && key?.startsWith(SIGN) === true) {
      sayHere();
    }
  });
  addEventListener("pagehide", ({ persisted }) => {
    sayHere();
    hasLeft = true;
    if (document.visibilityState === "hidden") {
      // Put to sleep, for all this page is told, or closed from another tab. In doubt it may come back: with no
      // sign its records go with the day (`tidy`). A page in front is never put to sleep.
      return;
    }
    if (copied !== null) {
      trying(() => {
        sessionStorage.setItem(WENT, "1");
      });
    }
    if (wasAsleep() === undefined) {
      // It may come back all day too.
      return;
    }
    // Twice as long as the tab itself has: it may be on its way.
    const until = Date.now() + (persisted ? SHOWN_AGAIN : 0) + 2 * LEFT;
    trying(() => {
      idsHere()
        .filter(isKnownOwn)
        .forEach((id) => {
          sign(id, until);
        });
    });
  });
  addEventListener("pageshow", ({ persisted }) => {
    // Shown as it was left: another page may have changed or ended the camp since.
    if (persisted) {
      hasLeft = false;
      sayHere();
      location.reload();
    }
  });
}

const isOver = (started: number): boolean => Date.now() - started >= DAY;

/** The camp's day is up: `endDay`, and the first page says so. */
export class DayOver extends Error {}
export function holdToItsDay(started: number): void {
  if (isOver(started)) {
    throw new DayOver("the day is up");
  }
}
/** This camp's day is up: it is given up, and every other of this tab whose day is up too. */
export function endDay(ended: string): void {
  document.documentElement.dataset["gone"] = "day";
  trying(() => {
    for (const name of namesIn(sessionStorage, KEPT)) {
      const kept = keptAt(name);
      if (name === ended || (kept !== null && isOver(kept.started))) {
        forget([name]);
        if (kept !== null && isKnownOwn(kept.id)) {
          sign(kept.id, 0);
        }
      }
    }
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
