import assert from "node:assert/strict";
import type { InTab } from "./kept-in-tab.ts";

interface Offering {
  readonly id: string;
  readonly seats: number;
  readonly minimumToRun: number | null;
}
interface Season {
  readonly setup: { readonly offerings: readonly Offering[] };
}
/** The first elective with room for only 2, the second asking at least 99, and three campers with no seat. */
export function troubled({ camp, rows }: InTab): InTab {
  assert.ok(camp !== null);
  const [season, ...others] = camp.seasons as Season[];
  assert.ok(season !== undefined);
  const offerings = season.setup.offerings.map((one, i) =>
    i === 0
      ? { ...one, seats: 2 }
      : i === 1
        ? { ...one, minimumToRun: 99 }
        : one
  );
  let taken = 0;
  return {
    camp: {
      ...camp,
      seasons: [{ ...season, setup: { ...season.setup, offerings } }, ...others]
    },
    rows: rows.filter((one) => {
      if (one.kind === "seats" && taken < 3) {
        taken += 1;
        return false;
      }
      return true;
    })
  };
}
