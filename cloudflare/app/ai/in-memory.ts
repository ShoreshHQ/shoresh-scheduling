/**
 * A camp an AI's requests work on, opened through the page's own door, and a copy of it for each change: the
 * change is made there whole, and kept here in one step, or not at all.
 */
import {
  campInThisTab,
  type CampInTab,
  type MadeOfACopy
} from "../door/shared/camp.ts";
import { isSaid, type Keeping } from "../door/shared/kept.ts";
import { NewerCamp, type Shelf } from "../door/shared/shelf.ts";
import { NEWER, UNREACHED } from "../door/web-shelf.ts";
import { refusedAs } from "./refused.ts";

export interface Camps {
  readonly camp: CampInTab;
  /** `Shelf.putBack` of where it is kept. */
  readonly putBack: string | null;
  /**
   * Another that is as `camp` is now. `keep` is false, and keeps nothing, when the camp was changed since,
   * here or where it is kept.
   */
  readonly copy: () => Promise<{
    readonly camp: CampInTab;
    readonly keep: () => Promise<boolean>;
  }>;
}

/** The camp as it is now, wherever it is kept: asked for as each request starts, and when one starts again. */
export type Latest = () => Promise<Camps>;

const keptNowhere: Shelf = {
  had: null,
  isLost: false,
  isForgetful: true,
  started: 0,
  keep: () => Promise.resolve(),
  clear: () => Promise.resolve()
};

/**
 * `keeping`: how the camp is kept, and so each copy of it. `shelf`: where; in memory alone unless one is
 * given, which a camp of its own refuses.
 */
export function campInMemory(
  keeping: Keeping,
  askCore: (request: string) => Promise<string>,
  shelf: Shelf = keptNowhere
): Camps {
  const camp = campInThisTab(keeping, shelf, askCore);
  return {
    camp,
    putBack: shelf.putBack ?? null,
    copy: () => {
      const { had, bring, keep } = camp.copied();
      let made: MadeOfACopy = { camp: null, rows: [] };
      const itsShelf: Shelf = {
        ...keptNowhere,
        had,
        bring,
        // What it keeps goes to the camp, in `keep` below.
        isForgetful: false,
        keep: (save) => {
          made = {
            camp: save.isCampNew ? save.camp : made.camp,
            rows: [...made.rows, ...save.rows]
          };
          return Promise.resolve();
        }
      };
      return Promise.resolve({
        camp: campInThisTab(keeping, itsShelf, askCore),
        keep: () => keep(made)
      });
    }
  };
}

/**
 * A camp of its own, read where it is kept each time it is asked for: others save it too, and who may open
 * it can change between two requests.
 */
export const ownCamp =
  (
    openShelf: () => Promise<Shelf>,
    askCore: (request: string) => Promise<string>
  ): Latest =>
  async () => {
    const shelf = await openShelf().catch((error: unknown) => {
      if (isSaid(error)) {
        throw error;
      }
      throw refusedAs(error instanceof NewerCamp ? NEWER : UNREACHED);
    });
    return campInMemory({ kind: "own" }, askCore, shelf);
  };
