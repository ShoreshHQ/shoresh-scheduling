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
