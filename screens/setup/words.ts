/**
 * The camp's words for Shoresh's terms, as setup's sentences use them. The same four ways today's
 * `c/terms` gives (`s`, `p`, `sIn`, `pIn`): on its own ("Bunk"), in the plural ("Bunks"), and inside
 * a sentence (a model term in lower case, the camp's own word as it typed it). `aIn` is Apex's
 * `withArticle`.
 *
 * The core's `campWords` call (`week/camp-words.ts`) answers three of the four; the plural on its
 * own is the one it does not give yet, which the screens that say these sentences will need.
 */
export type SetupTerm =
  | "Season"
  | "Week"
  | "Program"
  | "Division"
  | "Group"
  | "TimeBlock"
  | "Activity"
  | "FixedActivity"
  | "RecurringActivity"
  | "ElectiveSet"
  | "SpecialDay"
  | "SpecialEvent"
  | "Location"
  | "LocationType"
  | "RainPlan"
  | "StaffMember"
  | "Length";

export interface SetupWords {
  readonly s: (term: SetupTerm) => string;
  readonly p: (term: SetupTerm) => string;
  readonly sIn: (term: SetupTerm) => string;
  readonly pIn: (term: SetupTerm) => string;
  /** `sIn` with its article: "a time block", "an Edah". */
  readonly aIn: (term: SetupTerm) => string;
}
