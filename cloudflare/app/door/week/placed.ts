import type { Day, Item } from "../../../../screens/records/records.ts";

/**
 * Whether an item of each kind is placed by someone (true) or laid down from setup (false), as
 * RootsPlaced.PLACED and FROM_SETUP have them: a fresh week has its fixed (F) and recurring (R)
 * activities and its elective sets (E) from setup. The record makes a new kind a decision here.
 */
export const PLACED_BY_SOMEONE: Record<Item["kind"], boolean> = {
  A: true,
  D: true,
  S: true,
  T: true,
  F: false,
  R: false,
  E: false
};

/**
 * RootsPlaced.holds: whether any day of a schedule has a placed cell, one holding an item of a
 * kind someone places (not what starting a week lays down from setup: fixed and recurring
 * activities, elective sets). A week generated and
 * then cleared with Start over keeps its draft but holds nothing placed.
 */
export const holdsPlaced = (days: readonly Day[]): boolean =>
  days.some((day) =>
    day.rows.some((row) =>
      row.split(",").some((cell) => {
        const item =
          cell === "" || cell === "^" ? undefined : day.items[Number(cell) - 1];
        return item !== undefined && PLACED_BY_SOMEONE[item.kind];
      })
    )
  );

/**
 * The weeks (of those given, in their order) that have a schedule holding a placed cell: the Weeks
 * card's dark bars (RootsTable.builtWeekIds). A draft holding only what setup lays down is none.
 */
export const builtWeeksOf = (
  weeks: readonly { readonly id: string }[],
  schedules: readonly { readonly week: string; readonly days: readonly Day[] }[]
): string[] =>
  weeks
    .filter(({ id }) =>
      schedules.some((one) => one.week === id && holdsPlaced(one.days))
    )
    .map(({ id }) => id);
