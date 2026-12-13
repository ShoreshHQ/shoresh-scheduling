import { LightningElement, api } from "lwc";

/** Stands in for the Shoresh page (c-camp-setup) in the tab's own tests: what c-app asks of it. */
export default class PageFixture extends LightningElement {
  @api isDrawn() {
    return true;
  }

  @api focusHeading() {}
}
