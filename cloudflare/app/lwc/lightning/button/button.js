import { LightningElement, api } from "lwc";

/** Stands in for lightning-button: a real <button>, so clicks, Enter, Space and disabled are its own. */
export default class Button extends LightningElement {
  @api label;
  @api variant = "neutral";
  @api iconName;
  @api disabled = false;

  @api focus() {
    this.template.querySelector("button").focus();
  }
  @api click() {
    this.template.querySelector("button").click();
  }

  get className() {
    return this.variant === "base"
      ? "slds-button"
      : `slds-button slds-button_${this.variant}`;
  }
}
