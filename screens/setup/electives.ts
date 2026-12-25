/**
 * Elective sets and their offerings (`Offering__c`): why an offering is refused. Today's copies: the
 * validation rules `MinimumAtLeastOne` and `SeatsNotNegative`. An offering is named by a number, so
 * its refusals are never named. An elective set is a name, flagged when another has it.
 */
import type { Offering } from "./setup.ts";

export const MINIMUM_ONE = "Must be 1 or more, or blank for no minimum.";
export const SEATS_NOT_NEGATIVE = "Must be 0 or more, or tick No limit.";

export interface OfferingRefusal {
  readonly field: "minimumToRun" | "seats";
  readonly says: string;
}

/** Every rule an offering breaks, in the order of its fields. */
export function offeringRefusals(
  offering: Pick<Offering, "minimumToRun" | "seats" | "noSeatLimit">
): OfferingRefusal[] {
  const found: OfferingRefusal[] = [];
  if (offering.minimumToRun !== null && offering.minimumToRun < 1) {
    found.push({ field: "minimumToRun", says: MINIMUM_ONE });
  }
  if (!offering.noSeatLimit && offering.seats !== null && offering.seats < 0) {
    found.push({ field: "seats", says: SEATS_NOT_NEGATIVE });
  }
  return found;
}
