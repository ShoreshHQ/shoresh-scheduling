/**
 * The schedule of a special day or a special event (ADR 0014; `PlanPart__c`): its own time blocks,
 * its rows (a special day's groups, an event's stations or teams) and its cells, as a day of a week
 * is kept, with no date and no locks.
 */
import { day } from "./records.ts";
import { id, record, whole, type Of, type Shape } from "./shape.ts";
import { cellsOf, readable } from "./slots.ts";

const { blocks, groups, items, rows } = day.shapes;
const parts = record({
  /** How many times it has been saved: 1 the first. */
  revision: whole(1, 1_000_000_000),
  blocks,
  groups,
  items,
  rows
});
export type Plan = Of<typeof parts>;

/** One whose cells can't be told is refused wherever it comes from, so none is ever kept. */
export const plan: Shape<Plan> = (value, at) => {
  const read = parts(value, at);
  const isWhole =
    read.rows.length === read.groups.length &&
    read.rows.every((row) => {
      const cells = cellsOf(row, read.blocks.length);
      return (
        cells.length === read.blocks.length &&
        readable(cells, read.items.length)
      );
    });
  if (!isWhole) {
    // Refused as anything else that can't be read.
    id(null, `${at}.rows`);
  }
  return read;
};
