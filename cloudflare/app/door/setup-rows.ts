/**
 * Setup as the setup screens read it: the camp's own rows, and what its store has no place for, which
 * this family keeps as rows of its own: the location types, a location's type, and the notes on a
 * location, an activity and a person.
 */
import { name, order } from "../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import {
  id,
  orNull,
  record,
  text,
  type Of
} from "../../../screens/records/shape.ts";
import type { CampInTab, KeptRow } from "./camp.ts";

export const LOCATION_TYPES = "locationTypes";
export const locationType = record({ id, name, sortOrder: order });
export type LocationType = Of<typeof locationType>;

const GONE_HOLDERS = "goneHolders";
export const goneHolder = record({ id });

/** The longest note Salesforce takes (Notes__c of each kind that has one; a test reads them). */
export const MOST_NOTES = 32_768;

/** What else is kept of a row of setup, under its own id. */
const MORE = "setupMore";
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
  /** Each holder of one group in no division (DIV-1.1) that went when its group left it. */
  readonly goneHolders: ReadonlySet<string>;
  readonly locations: With<"locations">;
  readonly activities: With<"activities">;
  readonly staffMembers: With<"staffMembers">;
}

export function fullSetup(setup: SeasonSetup, camp: CampInTab): FullSetup {
  const last = (sortOrder: number | null): number => sortOrder ?? Infinity;
  const locationTypes = camp
    .kept(LOCATION_TYPES)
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
    goneHolders: new Set(camp.kept(GONE_HOLDERS).map((one) => one.id)),
    // Each type's together, those with none last (SeasonSetupReader).
    locations: withMore(setup.locations).sort((a, b) => typeAt(a) - typeAt(b)),
    activities: withMore(setup.activities),
    staffMembers: withMore(setup.staffMembers)
  };
}

export const typeRow = (id: string, row: LocationType | null): KeptRow => ({
  kind: LOCATION_TYPES,
  id,
  row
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
