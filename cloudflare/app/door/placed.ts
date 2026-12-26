import type { Day } from "../../../screens/records/records.ts";

/** Kinds laid down from setup, not placed by anyone (RootsPlaced.FROM_SETUP). */
const FROM_SETUP = new Set(["F", "R"]);

/**
 * RootsPlaced.holds: whether any day of a schedule has a placed cell, one holding anything but
 * what starting a week lays down from setup (a fixed or recurring activity). A week generated and
 * then cleared with Start over keeps its draft but holds nothing placed.
 */
export const holdsPlaced = (days: readonly Day[]): boolean =>
  days.some((day) =>
    day.rows.some((row) =>
      row.split(",").some((cell) => {
        const item =
          cell === "" || cell === "^" ? undefined : day.items[Number(cell) - 1];
        return item !== undefined && !FROM_SETUP.has(item.kind);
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
