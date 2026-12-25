/**
 * The camp's own words for Shoresh's terms (`CampLabel__c`): one word for a term per camp
 * (`CampLabelTriggerHandler`), with the standard word and plural a term has when the camp gives none.
 * Today's copies: `c/terms` (`standardWord`, `pluralOf`) and `CampLabels`.
 */

/** `CampLabelTriggerHandler`: a second word for one term. */
export const WORD_TAKEN =
  "This camp already has its own word for this term. Change that one instead.";

/** Why a camp's word is refused: another label of the camp is for the same term, or null. */
export function campWordRefusal(
  term: string,
  otherTerms: readonly string[]
): string | null {
  return otherTerms.includes(term) ? WORD_TAKEN : null;
}

/** The one English plural rule (CORE-1.35): "ies" after a consonant and y, "es" after s x z ch sh, else "s". */
export function pluralOf(text: string): string {
  if (/[^aeiou]y$/i.test(text)) {
    return `${text.slice(0, -1)}ies`;
  }
  return /(s|x|z|ch|sh)$/i.test(text) ? `${text}es` : `${text}s`;
}

const STANDARD: Readonly<Record<string, string>> = { Seats: "Seat" };

/** "TimeBlock" is "Time block"; "Seats" is "Seat" (`c/terms` standardWord). */
export function standardWord(term: string): string {
  const known = STANDARD[term];
  if (known !== undefined) {
    return known;
  }
  const words = term.replace(/([a-z])([A-Z])/g, "$1 $2");
  return `${words.slice(0, 1)}${words.slice(1).toLowerCase()}`;
}
