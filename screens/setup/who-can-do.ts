/**
 * Who can do an activity (`ActivityEligibility__c`): a division or a group; none means everyone
 * (CORE-3.5). Today's copies: the validation rule `ExactlyOneTarget` and
 * `ActivityEligibilityTriggerHandler`. A row's name is a number Salesforce gives (AE-000001), which
 * means nothing to a camp, so its refusals are never named (`UserModeWrites.nameOf`).
 */
import { otherSeason, sameSeason } from "./links.ts";
import type { Eligibility } from "./setup.ts";
import type { SetupWords } from "./words.ts";

/** `ExactlyOneTarget`. */
export const ONE_TARGET = "Name exactly one target, not both and not neither.";

/**
 * Why a row is refused, as Salesforce meets it: the trigger's season check first (the division's or
 * group's season must be the activity's), then the validation rule. `targetSeason`: the season of
 * the division or group named, when known.
 */
export function eligibilityRefusal(
  row: Pick<Eligibility, "division" | "group">,
  seasons: {
    readonly activity: string | null;
    readonly target: string | null;
  },
  words: SetupWords
): string | null {
  if (!sameSeason(seasons.activity, seasons.target)) {
    return otherSeason(
      words,
      row.division !== null ? "Division" : "Group",
      "Activity"
    );
  }
  return (row.division === null) === (row.group === null) ? ONE_TARGET : null;
}

/**
 * The groups an activity is for: everyone when no row names it (CORE-3.5); else the groups named
 * and the groups of the divisions named.
 */
export function groupsWhoCanDo(
  activity: string,
  rows: readonly Eligibility[],
  groups: readonly { readonly id: string; readonly division: string }[]
): readonly string[] {
  const mine = rows.filter((row) => row.activity === activity);
  if (mine.length === 0) {
    return groups.map(({ id }) => id);
  }
  const divisions = new Set(mine.flatMap(({ division }) => division ?? []));
  const named = new Set(mine.flatMap(({ group }) => group ?? []));
  return groups
    .filter(({ id, division }) => named.has(id) || divisions.has(division))
    .map(({ id }) => id);
}
