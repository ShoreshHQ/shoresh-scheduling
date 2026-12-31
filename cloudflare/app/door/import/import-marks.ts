/** The weeks an item is off, as an import and its Undo read them: a mark names one week and one item. */
import type { Row } from "../shared/fields.ts";
import type { ImportTerm } from "./import-kinds.ts";
import type { Whole } from "../shared/setup-edit.ts";
import type { Draft } from "../shared/setup-draft.ts";

const ITEMS = [
  ["group", "Group"],
  ["location", "Location"],
  ["activity", "Activity"],
  ["fixedActivity", "FixedActivity"],
  ["recurringActivity", "RecurringActivity"]
] as const satisfies readonly (readonly [string, ImportTerm])[];

/** The item a mark is about, while it is there. */
export function itemOf(
  draft: Draft,
  mark: Row
): { readonly term: ImportTerm; readonly row: Whole } | undefined {
  for (const [field, term] of ITEMS) {
    const row = draft.row(term, mark[field]);
    if (row !== undefined) {
      return { term, row };
    }
  }
  return undefined;
}

/** Whether the item is off that week already. */
export const isMarked = (draft: Draft, mark: Row): boolean =>
  draft
    .rows("WeekException")
    .some(
      (one) =>
        one["week"] === mark["week"] &&
        ITEMS.every(([field]) => (one[field] ?? null) === (mark[field] ?? null))
    );
