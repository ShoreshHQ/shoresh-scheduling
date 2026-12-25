/**
 * The door: what answers today's Apex calls on this page, over the camp this tab holds. Each family
 * of calls has a file of its own, and table.ts says which file is whose. A call nobody answers yet
 * is refused (calls.ts), never answered with something made up.
 */
import type { Door } from "./calls.ts";
import type { CampInTab } from "./camp.ts";
import { hereIn, type Here } from "./here.ts";
import type { FILES } from "./table.ts";
import { setup } from "./setup.ts";
import { weeks } from "./weeks.ts";
import { handEdits } from "./hand-edits.ts";
import { versions } from "./versions.ts";
import { specialDays } from "./special-days.ts";
import { imports } from "./imports.ts";
import { electives } from "./electives.ts";
import { learned } from "./learned.ts";
import { settings } from "./settings.ts";

export const FAMILIES: Readonly<
  Record<keyof typeof FILES, (here: Here) => Door>
> = {
  setup,
  weeks,
  "hand-edits": handEdits,
  versions,
  "special-days": specialDays,
  imports,
  electives,
  learned,
  settings
};

export function doorOver(camp: CampInTab): Door {
  const here = hereIn(camp);
  return Object.assign(
    {},
    ...Object.values(FAMILIES).map((family) => family(here))
  ) as Door;
}
