/**
 * How long a preview camp lives: a day from when it was chosen, in every browser, whether its tab is open,
 * asleep or closed (Greg, 2026-12-25). Only its tab has its key (shelf.ts), so until then it is seen again
 * only there, or where the browser brings that tab back.
 */
import type { Save, Shelf } from "./shelf.ts";

const MINUTE = 60_000;
/** From the moment a camp is chosen, however much it is used. */
export const DAY = 24 * 60 * MINUTE;
/** A clock set back is no time gone by. */
export const isOver = (started: number): boolean => Date.now() - started >= DAY;

const [KEPT, CAMP] = ["app-kept ", "app-camp"];
/** What a camp is kept under in its tab. */
export const nameOf = (camp: string): string => KEPT + camp;

/** What this tab says of each camp it keeps, by its name, beside its key. */
function camps(): [name: string, { id: string; started: number }][] {
  return Object.keys(sessionStorage)
    .filter((name) => name.startsWith(KEPT))
    .flatMap((name) => {
      try {
        const kept = JSON.parse(sessionStorage.getItem(name) ?? "") as {
          id: string;
          started: number;
        };
        return [[name, kept]];
      } catch {
        // Damaged: said when it is opened.
        return [];
      }
    });
}

/** A reload may come just before the page it replaces lets go. */
const LONGEST_HANDOVER = 1_000;
const holding = new Map<string, Promise<boolean>>();
/**
 * Holds this camp for as long as the page is there: only who holds it writes to it. False when another page
 * goes on holding it, so this tab, or that one, is a copy.
 */
export function held(id: string): Promise<boolean> {
  const already = holding.get(id);
  if (already !== undefined) {
    return already;
  }
  const one = new Promise<boolean>((resolve, reject) => {
    const signal = AbortSignal.timeout(LONGEST_HANDOVER);
    navigator.locks
      .request(KEPT + id, { signal }, () => {
        resolve(true);
        return new Promise(() => undefined);
      })
      .catch((error: unknown) => {
        if (signal.aborted) {
          resolve(false);
        } else {
          reject(new Error("no locks here", { cause: error }));
        }
      });
  });
  holding.set(id, one);
  return one;
}
/** The camps this tab isn't showing too: a copy of it that opens one then takes a copy of that. */
export function holdAll(): void {
  try {
    for (const [, { id }] of camps()) {
      held(id).catch(() => undefined);
    }
  } catch {
    // A tab that keeps nothing has nothing to hold.
  }
}

/** Forgets each camp of this tab whose day is up, and says which: without its key nothing can be read. */
export function endDay(): string[] {
  try {
    const ended = camps().filter(([, { started }]) => isOver(started));
    for (const [name] of ended) {
      sessionStorage.removeItem(name);
      if (nameOf(sessionStorage.getItem(CAMP) ?? "") === name) {
        // Chosen again, it starts on its first screen.
        sessionStorage.removeItem(CAMP);
      }
    }
    return ended.map(([name]) => name);
  } catch {
    // Nothing is kept in a tab that has no store of its own.
    return [];
  }
}

/** Greg's words for it, on the first page and in Settings' About. */
export const STARTS_OVER = "The preview starts over after a day.";
const DAY_OVER = "#day-over";
/** To the first page, which says why; told in its address, as a tab may have no store. */
export function toFirst(): void {
  location.replace(`../${DAY_OVER}`);
}
/** On the first page: whether it is to say so, once. */
export function isDayOver(): boolean {
  const isTold = location.hash === DAY_OVER;
  if (isTold) {
    history.replaceState(null, "", location.pathname);
  }
  return endDay().length > 0 || isTold;
}

/** The shelf until its day is up: asked before each save, each minute, and when the person comes back to the page. */
export function forItsDay(shelf: Shelf, ends: () => void): Shelf {
  let hasEnded = false;
  const look = (): boolean => {
    if (!hasEnded && isOver(shelf.started)) {
      hasEnded = true;
      ends();
    }
    return hasEnded;
  };
  setInterval(look, MINUTE);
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
      look() ? new Promise(() => undefined) : shelf.keep(save)
  };
}
