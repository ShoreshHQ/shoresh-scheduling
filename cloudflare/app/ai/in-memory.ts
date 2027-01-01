/** A camp opened through the page's own door that is kept in memory alone, and can be copied as it is. */
import { campInThisTab, type CampInTab } from "../door/camp.ts";
import type { Shelf } from "../door/shelf.ts";
import type { Camps } from "./answer.ts";

interface Held {
  readonly shelf: Shelf;
  /** What another camp opens with to be as this one is now. */
  readonly now: () => Shelf["had"];
}

function inMemory(had: Shelf["had"]): Held {
  let now = had;
  return {
    now: () => now,
    shelf: {
      had,
      isLost: false,
      isForgetful: true,
      started: 0,
      keep: ({ file, camp, all }) => {
        now = { file, camp, rows: all() };
        return Promise.resolve();
      },
      clear: () => {
        now = null;
        return Promise.resolve();
      }
    }
  };
}

/** `file`: the camp's file. */
export function campInMemory(
  file: string,
  askCore: (request: string) => Promise<string>
): Camps {
  const { shelf, now } = inMemory(null);
  const over = (one: Shelf): CampInTab => campInThisTab(file, one, askCore);
  return { camp: over(shelf), copy: () => over(inMemory(now()).shelf) };
}
