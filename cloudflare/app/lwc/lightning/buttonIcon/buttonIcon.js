import { LightningElement, api } from "lwc";

/** Stands in for lightning-button-icon: an icon with its words for a screen reader. */
export default class ButtonIcon extends LightningElement {
  @api iconName;
  @api alternativeText;
  @api variant;
  @api size;
  @api disabled = false;

  @api focus() {
    this.template.querySelector("button").focus();
  }
  @api click() {
    this.template.querySelector("button").click();
  }
}
