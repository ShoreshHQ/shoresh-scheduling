import { LightningElement, api } from "lwc";
import accept from "@salesforce/apex/TermsGate.accept";
import { reasonOf } from "c/errors";
import { AI_POLICY, TERMS_OF_USE, TERMS_VERSION } from "c/termsText";

export const WAITING =
  "Waiting for your Salesforce admin to accept Shoresh's terms.";

/**
 * What the Shoresh tab shows until the camp has accepted this version of Shoresh's terms
 * (docs/protocol/core.md CORE-6.34, CORE-6.37). A Salesforce admin reads the Terms of Use and the
 * AI Use Policy, the one line that says who is accepting, and Accept; everyone else sees only that
 * Shoresh is waiting for their admin. Accepted, it says so (`accepted`, the terms as now kept) and
 * the tab opens Shoresh. terms: TermsGate.state()'s answer; problem: why it couldn't be read.
 */
export default class TermsGate extends LightningElement {
  @api terms;
  @api problem;
  accepting = false;
  refused = "";

  termsOfUse = TERMS_OF_USE;
  aiPolicy = AI_POLICY;
  waiting = WAITING;

  get asks() {
    return !this.problem && !!this.terms && this.terms.mayAccept === true;
  }

  get statement() {
    return `I'm 18 or older, and I can accept these terms for ${this.terms.camp}.`;
  }

  async handleAccept() {
    this.accepting = true;
    this.refused = "";
    try {
      const kept = await accept({ versionRead: TERMS_VERSION });
      this.dispatchEvent(new CustomEvent("accepted", { detail: kept }));
    } catch (error) {
      this.refused = reasonOf(error);
    } finally {
      this.accepting = false;
    }
  }
}
