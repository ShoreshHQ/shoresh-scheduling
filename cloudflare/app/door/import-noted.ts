/**
 * What last year's weeks name and the season hasn't set up (Apex RootsNoted; SPECIAL-1.4): the special
 * days, events and trips Roots offers to set up, each once, in the order the weeks have them.
 */
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import type { CampInTab } from "./camp.ts";
import { isImported, schedulesIn } from "./import-versions.ts";
import { loose } from "./special-placing.ts";

export interface NotedItem {
  readonly kind: string;
  readonly name: string;
}

export function notedIn(camp: CampInTab, setup: SeasonSetup): NotedItem[] {
  const known = new Set(
    [...setup.specialDays, ...setup.specialEvents].map(({ name }) =>
      loose(name)
    )
  );
  const noted: NotedItem[] = [];
  // Kept in the order they were brought in.
  for (const { kind, id, name } of schedulesIn(camp, setup)
    .filter(isImported)
    .flatMap(({ days }) => days)
    .flatMap(({ items }) => items)) {
    const said = loose(name);
    if (/^[SDT]$/.test(kind) && id === null && !known.has(said)) {
      known.add(said);
      noted.push({ kind, name: name.trim() });
    }
  }
  return noted;
}
