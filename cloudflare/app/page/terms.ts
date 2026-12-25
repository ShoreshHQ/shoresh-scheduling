/**
 * Whether the terms are ready to read, by their own text: a value still to be filled is written
 * [LIKE THIS] (c/termsText), and one left anywhere keeps all of them off the page.
 */
import { AI_POLICY, SHORT_TERMS, TERMS_OF_USE } from "c/termsText";

const BLANK = /\[[^\]]*\]/;

/** With a blank left, page.css leaves the terms, and the way in to them, out of Settings. */
export function leaveOutUnfinishedTerms(page: Document): void {
  page.body.classList.toggle(
    "terms-unfinished",
    [SHORT_TERMS, TERMS_OF_USE, AI_POLICY].some((text) => BLANK.test(text))
  );
}
