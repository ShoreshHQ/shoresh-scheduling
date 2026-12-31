/**
 * Setup as the setup screens read it: the camp's own rows, and what its store has no place for, which
 * this family keeps as rows of its own: the location types, a location's type, and the notes on a
 * location, an activity and a person.
 */
import { name, order } from "../../../../screens/records/records.ts";
import {
  MOST_NOTES,
  type SeasonSetup
} from "../../../../screens/records/setup.ts";
import {
  id,
  orNull,
  record,
  text,
  type Of
} from "../../../../screens/records/shape.ts";
import type { CampInTab, KeptRow } from "./camp.ts";
import type { LinkedChoice } from "./elective-rows.ts";
import { nameOrder } from "./order.ts";

export const LOCATION_TYPES = "locationTypes";
export const locationType = record({ id, season: id, name, sortOrder: order });
export type LocationType = Of<typeof locationType>;

/** What a person calls a camp they begin here (seasons.ts): a camp's file has no name of its own. */
export const campNamed = record({ id, name });
/** A season that takes no change until it is brought back (camp.ts), under its own id. */
export const archivedSeason = record({ id });

const COPIED_FROM = "copiedFrom";
/** Which season one was copied from, under its own id. */
export const copiedFrom = record({ id, season: id });
/** What that season is called now; none once it is deleted (a lookup in Salesforce). */
export async function copiedFromOf(
  camp: CampInTab,
  season: string
): Promise<{ readonly id: string; readonly name: string } | null> {
  const from = camp.kept(COPIED_FROM).find((one) => one.id === season);
  return (
    (await camp.seasons()).find((one) => one.season.id === from?.season)
      ?.season ?? null
  );
}

/** Whether another season was copied from this one. */
export const isCopied = (camp: CampInTab, season: string): boolean =>
  camp.kept(COPIED_FROM).some((one) => one.season === season);

const GONE_HOLDERS = "goneHolders";
export const goneHolder = record({ id });

/** What else is kept of a row of setup, under its own id. */
export const MORE = "setupMore";
export const more = record({
  id,
  locationType: orNull(id),
  notes: orNull(text(MOST_NOTES))
});
export type More = Of<typeof more>;
const none = (of: string): More => ({
  id: of,
  locationType: null,
  notes: null
});

type With<K extends "locations" | "activities" | "staffMembers"> =
  readonly (SeasonSetup[K][number] & More)[];

export interface FullSetup extends Omit<
  SeasonSetup,
  "locations" | "activities" | "staffMembers"
> {
  readonly locationTypes: readonly LocationType[];
  readonly linkedChoices: readonly LinkedChoice[];
  /** Each holder of one group in no division (DIV-1.1) that went when its group left it. */
  readonly goneHolders: ReadonlySet<string>;
  readonly locations: With<"locations">;
  readonly activities: With<"activities">;
  readonly staffMembers: With<"staffMembers">;
}

/** These sets' linked choices, as every screen lists them. */
export const linkedChoicesOf = (
  camp: Pick<CampInTab, "kept">,
  sets: readonly { readonly id: string }[]
): LinkedChoice[] =>
  nameOrder(
    camp
      .kept("linkedChoices")
      .filter(({ electiveSet }) => sets.some(({ id }) => id === electiveSet))
  );

export function fullSetup(setup: SeasonSetup, camp: CampInTab): FullSetup {
  const last = (sortOrder: number | null): number => sortOrder ?? Infinity;
  const locationTypes = camp
    .kept(LOCATION_TYPES)
    .filter(({ season }) => season === setup.season.id)
    .sort(
      (a, b) =>
        last(a.sortOrder) - last(b.sortOrder) ||
        a.name.localeCompare(b.name) ||
        (a.id < b.id ? -1 : 1)
    );
  const known = new Map(camp.kept(MORE).map((one) => [one.id, one]));
  const withMore = <T extends { readonly id: string }>(
    rows: readonly T[]
  ): (T & More)[] =>
    rows.map((row) => ({ ...(known.get(row.id) ?? none(row.id)), ...row }));
  const typeAt = (row: More): number => {
    const at = locationTypes.findIndex(({ id }) => id === row.locationType);
    return at === -1 ? locationTypes.length : at;
  };
  return {
    ...setup,
    locationTypes,
    linkedChoices: linkedChoicesOf(camp, setup.electiveSets),
    goneHolders: new Set(camp.kept(GONE_HOLDERS).map((one) => one.id)),
    // Each type's together, those with none last (SeasonSetupReader).
    locations: withMore(setup.locations).sort((a, b) => typeAt(a) - typeAt(b)),
    activities: withMore(setup.activities),
    staffMembers: withMore(setup.staffMembers)
  };
}

/**
 * This id, or one the camp knows of the same season for a row it doesn't: a location type's season, or
 * a linked choice's elective set.
 */
export const knownToCamp = (camp: CampInTab, of: unknown): unknown =>
  camp.kept(LOCATION_TYPES).find(({ id }) => id === of)?.season ??
  camp.kept("linkedChoices").find(({ id }) => id === of)?.electiveSet ??
  of;

export const typeRow = (id: string, row: LocationType | null): KeptRow => ({
  kind: LOCATION_TYPES,
  id,
  row
});
export const copiedFromRow = (id: string, season: string | null): KeptRow => ({
  kind: COPIED_FROM,
  id,
  row: season === null ? null : { id, season }
});
export const goneHolderRow = (id: string): KeptRow => ({
  kind: GONE_HOLDERS,
  id,
  row: { id }
});
/** What else is known of a row, or nothing once it is deleted. */
export const moreRow = (id: string, row: More | null): KeptRow => ({
  kind: MORE,
  id,
  row
});
