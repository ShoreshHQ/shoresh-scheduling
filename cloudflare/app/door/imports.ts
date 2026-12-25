/** Files brought in: setup, lists, last year and choices. */
import type { Family } from "./door.ts";

export const imports = (): Family => ({
  answers: {},
  parts: {
    seasonSetup: () => ({ lastImport: null, lastFromOutside: [] }),
    weekInputs: () => ({ engine: { imported: null } }),
    roots: () => ({ noted: [] })
  }
});
