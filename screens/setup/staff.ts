/**
 * Staff and who leads an activity. A staff member has a name, flagged when another has it
 * (`sameNameIds`) and nothing more that setup refuses; a leader row (`ActivityLeader__c`, named by a
 * number, so never named in a refusal) must name a staff member of the activity's season
 * (`ActivityLeaderTriggerHandler`).
 */
import { otherSeason } from "./links.ts";
import type { SetupWords } from "./words.ts";

/** A leader row whose staff member is not in the activity's season; `staffInSeason`: whether it is. */
export function leaderRefusal(
  row: { readonly staffMember: string | null },
  seasonKnown: boolean,
  staffInSeason: boolean,
  words: SetupWords
): string | null {
  return seasonKnown && row.staffMember !== null && !staffInSeason
    ? otherSeason(words, "StaffMember", "Activity")
    : null;
}
