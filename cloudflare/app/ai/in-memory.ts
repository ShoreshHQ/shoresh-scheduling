/**
 * A camp an AI's requests work on, opened through the page's own door, and a copy of it for each change: the
 * change is made there whole, and kept here in one step, or not at all.
 */
import {
  campInThisTab,
  type CampInTab,
  type MadeOfACopy
} from "../door/camp.ts";
import type { Shelf } from "../door/shelf.ts";

export interface Camps {
  readonly camp: CampInTab;
  /**
   * Another that is as the camp is now, waited for: a camp kept elsewhere is fetched first. `keep` is false,
   * and keeps nothing, when the camp was changed since, here or where it is kept.
   */
  readonly copy: () => Promise<{
    readonly camp: CampInTab;
    readonly keep: () => Promise<boolean>;
  }>;
}

const keptNowhere = (
  had: Shelf["had"],
  keep: Shelf["keep"] = () => Promise.resolve()
): Shelf => ({
  had,
  isLost: false,
  isForgetful: true,
  started: 0,
  keep,
  clear: () => Promise.resolve()
});

/** `file`: the camp's file. `shelf`: where it is kept; in memory alone unless one is given. */
export function campInMemory(
  file: string,
  askCore: (request: string) => Promise<string>,
  shelf: Shelf = keptNowhere(null)
): Camps {
  const camp = campInThisTab(file, shelf, askCore);
  return {
    camp,
    copy: () => {
      const { had, keep } = camp.copied();
      let made: MadeOfACopy = { camp: null, rows: [] };
      const itsShelf = keptNowhere(had, (save) => {
        made = {
          camp: save.isCampNew ? save.camp : made.camp,
          rows: [...made.rows, ...save.rows]
        };
        return Promise.resolve();
      });
      return Promise.resolve({
        camp: campInThisTab(file, itsShelf, askCore),
        keep: () => keep(made)
      });
    }
  };
}
