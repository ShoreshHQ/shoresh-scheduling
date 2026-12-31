/** Who an activity or a recurring activity is for, as an import sees and sets it (Apex ImportWhoKinds). */
import type { Row } from "../shared/fields.ts";
import type { Draft } from "../shared/setup-draft.ts";
import type { Whole } from "../shared/setup-edit.ts";

const OWNED = {
  Activity: {
    term: "ActivityEligibility",
    field: "activity",
    starts: { activity: null }
  },
  RecurringActivity: {
    term: "Coverage",
    field: "recurringActivity",
    starts: { recurringActivity: null, electiveSet: null }
  },
  /** Who its time is for (ELECT-7.4). */
  ElectiveSet: {
    term: "Coverage",
    field: "electiveSet",
    starts: { recurringActivity: null, electiveSet: null }
  }
} as const;
export type Owner = keyof typeof OWNED;
export const hasWho = (term: string): term is Owner =>
  Object.hasOwn(OWNED, term);
export const whoTerm = (owner: Owner): "ActivityEligibility" | "Coverage" =>
  OWNED[owner].term;

/** The rows that say who it is for. None: everyone. */
export const whoRowsIn = (draft: Draft, owner: Owner, id: string): Whole[] =>
  draft.rows(OWNED[owner].term).filter((one) => one[OWNED[owner].field] === id);

/** The divisions and groups they name, in order, to compare one list with another. */
export const targetsOf = (rows: readonly Row[]): string[] =>
  rows.map((one) => String(one["division"] ?? one["group"])).sort();

/** The same list as rows, without their ids. */
export const rowsFor = (
  draft: Draft,
  owner: Owner,
  id: string,
  targets: readonly string[]
): Row[] =>
  targets.map((target) => {
    const isDivision = draft.row("Division", target) !== undefined;
    return {
      ...OWNED[owner].starts,
      [OWNED[owner].field]: id,
      division: isDivision ? target : null,
      group: isDivision ? null : target
    };
  });
