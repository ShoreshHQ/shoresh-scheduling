import { api } from "lwc";
import ChoiceGroup from "lightning/choiceGroup";

/** Stands in for lightning-checkbox-group: `value` is the list picked, in the options' order. */
export default class CheckboxGroup extends ChoiceGroup {
  held = [];

  @api get value() {
    return this.held;
  }
  set value(value) {
    this.held = Array.isArray(value) ? value : [];
  }
  get none() {
    return this.held.length === 0;
  }
  isPicked(value) {
    return this.held.includes(value);
  }
  picked(boxes) {
    return this.given
      .filter((_, i) => boxes[i].checked)
      .map((one) => one.value);
  }
}
