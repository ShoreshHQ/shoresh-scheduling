import { api } from "lwc";
import ChoiceGroup from "lightning/choiceGroup";

/** Stands in for lightning-radio-group, as a list of dots or (`type="button"`) a row of buttons. */
export default class RadioGroup extends ChoiceGroup {
  @api type = "radio";
  held = null;

  @api get value() {
    return this.held;
  }
  set value(value) {
    this.held = value ?? null;
  }
  get none() {
    return !this.given.some(({ value }) => value === this.held);
  }
  get setClass() {
    return this.type === "button"
      ? "slds-form-element__control slds-radio_button-group"
      : "slds-form-element__control";
  }
  get rowClass() {
    return this.type === "button" ? "slds-radio_button" : "slds-radio";
  }
  isPicked(value) {
    return this.held === value;
  }
  picked(boxes) {
    return this.given[boxes.findIndex(({ checked }) => checked)].value;
  }
}
