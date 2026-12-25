import { LightningElement, api } from "lwc";

/** Stands in for lightning-menu-item, inside a lightning-button-menu, which hears it chosen. */
export default class MenuItem extends LightningElement {
  @api value;
  @api label;
  @api disabled = false;

  get item() {
    return this.template.querySelector("[role=menuitem]");
  }
  get off() {
    return this.disabled ? "true" : null;
  }

  @api focus() {
    this.item.focus();
  }
  @api click() {
    this.item.click();
  }

  handleClick() {
    if (!this.disabled) {
      this.dispatchEvent(
        new CustomEvent("privateselect", {
          detail: { value: this.value },
          bubbles: true,
          composed: true
        })
      );
    }
  }
}
