/** What Settings leaves out here, because it isn't so on this page. page.css hides each. */
import { AI_POLICY, SHORT_TERMS, TERMS_OF_USE } from "c/termsText";
import { isAnswered } from "../door/shared/calls.ts";

/** A value still to be filled is written [LIKE THIS] (c/termsText). */
const BLANK = /\[[^\]]*\]/;

export function leaveOutWhatIsntSo({ body }: Document): void {
  // The terms are for the app in a camp's Salesforce: index.html says whether they are this page's
  // too (data-terms="shown"), and even then not while a blank is left in any of them.
  body.classList.toggle(
    "without-terms",
    body.dataset["terms"] !== "shown" ||
      [SHORT_TERMS, TERMS_OF_USE, AI_POLICY].some((text) => BLANK.test(text))
  );
  body.classList.toggle(
    "without-learned",
    ![
      "LearnedController.getLearned",
      "LearnedController.getLearnedHistory"
    ].every(isAnswered)
  );
}
