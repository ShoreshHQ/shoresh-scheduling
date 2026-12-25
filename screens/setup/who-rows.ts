/**
 * Who a recurring activity or an elective set is for: one row (`Coverage__c`) for each division or
 * group, kept in the activity's or set's own season and program. Today's copies:
 * `CoverageTriggerHandler` (a recurring activity's rows), `ElectiveSetWhoRows` (a set's), and the
 * validation rules `ExactlyOneOwner` and `ExactlyOneTarget`. A row is named by a number, so its
 * refusals are never named. The records (`setupKinds`) do not hold these rows yet, so a caller sends
 * the facts the rule reads (`WhoFacts`); a row owned by a linked choice is checked by the linked
 * choice's own rules, which are not part of setup.
 *
 * The order, as Salesforce meets it: the owner's own checks (a before-save trigger), then the
 * validation rules `ExactlyOneOwner` and `ExactlyOneTarget`.
 */
import { otherSeason } from "./links.ts";
import type { SetupWords } from "./words.ts";

export const CHOOSE_OWNER = "Choose what this row is for.";
export const CHOOSE_TARGET = "Choose one division or one group.";

export interface WhoRow {
  readonly season: string;
  readonly recurringActivity: string | null;
  readonly electiveSet: string | null;
  readonly linkedChoice: string | null;
  readonly division: string | null;
  readonly group: string | null;
}

/** What the row's owner and target belong to (null: not known, or an elective set with no time block). */
export interface WhoFacts {
  readonly ownerSeason: string | null;
  readonly ownerProgram: string | null;
  readonly targetSeason: string | null;
  readonly targetProgram: string | null;
}

function otherProgram(
  words: SetupWords,
  target: "Division" | "Group",
  owner: "RecurringActivity" | "ElectiveSet"
): string {
  return `This ${words.sIn(target)} belongs to a different ${words.sIn("Program")} than the ${words.sIn(owner)}.`;
}

/** Whether the target is of another program than the owner's (neither unknown). */
function inOtherProgram(facts: WhoFacts): boolean {
  return (
    facts.ownerProgram !== null &&
    facts.targetProgram !== null &&
    facts.targetProgram !== facts.ownerProgram
  );
}

function ownerCheck(
  row: WhoRow,
  facts: WhoFacts,
  words: SetupWords
): string | null {
  const target = row.division !== null ? "Division" : "Group";
  if (facts.ownerSeason === null) {
    // The owner is not found (or not readable): the trigger has nothing to check it against.
    return null;
  }
  if (row.electiveSet !== null) {
    // ElectiveSetWhoRows.refuse
    const oneOfEach =
      row.recurringActivity === null &&
      row.linkedChoice === null &&
      (row.division === null) !== (row.group === null);
    if (!oneOfEach) {
      return `Each row names one ${words.sIn("ElectiveSet")} and one ${words.sIn("Division")} or ${words.sIn("Group")}.`;
    }
    const seasonOfSet = facts.ownerSeason;
    if (
      row.season !== seasonOfSet ||
      (facts.targetSeason !== null && facts.targetSeason !== seasonOfSet)
    ) {
      return otherSeason(words, target, "ElectiveSet");
    }
    return inOtherProgram(facts)
      ? otherProgram(words, target, "ElectiveSet")
      : null;
  }
  if (row.linkedChoice !== null || row.recurringActivity === null) {
    return null;
  }
  // CoverageTriggerHandler.check
  if (row.season !== facts.ownerSeason) {
    return `This row belongs to a different ${words.sIn("Season")} than its ${words.sIn("RecurringActivity")}.`;
  }
  return inOtherProgram(facts)
    ? otherProgram(words, target, "RecurringActivity")
    : null;
}

/**
 * Why a who row is refused, or null: its owner's checks, then `ExactlyOneOwner` (exactly one of a
 * recurring activity, a linked choice and an elective set), then `ExactlyOneTarget` (one division
 * or one group). A row whose owner's season is not known (`ownerSeason` null) is not checked by
 * the trigger, only by the validation rules.
 */
export function whoRowRefusal(
  row: WhoRow,
  facts: WhoFacts,
  words: SetupWords
): string | null {
  const owners = [row.recurringActivity, row.linkedChoice, row.electiveSet];
  return (
    ownerCheck(row, facts, words) ??
    (owners.filter((owner) => owner !== null).length === 1
      ? null
      : CHOOSE_OWNER) ??
    ((row.division === null) !== (row.group === null) ? null : CHOOSE_TARGET)
  );
}
