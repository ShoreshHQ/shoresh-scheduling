/** What is known of a saved or published schedule beside the schedule itself (version-rows.ts). */
import {
  id,
  matching,
  oneOf,
  orNull,
  record,
  type Of
} from "../../../../screens/records/shape.ts";

/** As `Date.toISOString` writes one. */
const moment = matching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
export const FACTS = "scheduleFacts";
export const facts = record({
  id,
  savedAt: orNull(moment),
  reason: orNull(oneOf("SavedByHand", "AutoSaved", "ElectivesFinalized")),
  /** When it was the week's published schedule; kept once it no longer is (PUB-6.1). */
  publishedAt: orNull(moment)
});
export type Facts = Of<typeof facts>;
