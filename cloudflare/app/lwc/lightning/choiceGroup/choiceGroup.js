import { LightningElement, api } from "lwc";

let groups = 0;

/**
 * What lightning-checkbox-group and lightning-radio-group share: a named set of the browser's own
 * boxes, `change` once a person picks, and a refusal shown when the whole set is left or asked about.
 * A group says `held` (what is picked, as `value` gives it), `picked(boxes)` and `none`.
 */
export default class ChoiceGroup extends LightningElement {
  @api label;
  @api variant;
  @api required = false;
  @api disabled = false;
  @api messageWhenValueMissing;

  given = [];
  givenName;
  ownName = `choices-${(groups += 1)}`;
  custom = "";
  message = "";

  @api get name() {
    return this.givenName;
  }
  set name(value) {
    this.givenName = value;
  }
  @api get options() {
    return this.given;
  }
  set options(value) {
    this.given = Array.isArray(value) ? value : [];
  }

  get inputName() {
    return this.givenName || this.ownName;
  }
  get boxes() {
    return [...this.template.querySelectorAll("input")];
  }
  get rows() {
    return this.given.map(({ label, value }, i) => ({
      key: `${i}`,
      id: `box-${i}`,
      label,
      value,
      checked: this.isPicked(value)
    }));
  }
  get className() {
    return `slds-form-element${this.message ? " slds-has-error" : ""}`;
  }
  get legendClass() {
    return this.variant === "label-hidden"
      ? "slds-assistive-text"
      : "slds-form-element__label";
  }
  get invalid() {
    return this.message ? "true" : null;
  }

  /** The browser's own change stays inside: the screens hear only ours. */
  handleChange(event) {
    event.stopPropagation();
    this.held = this.picked(this.boxes);
    this.dispatchEvent(
      new CustomEvent("change", {
        detail: { value: this.held },
        bubbles: true,
        composed: true
      })
    );
    if (this.message) {
      this.reportValidity();
    }
  }
  handleFocusIn(event) {
    if (!this.boxes.includes(event.relatedTarget)) {
      this.dispatchEvent(new CustomEvent("focus"));
    }
  }
  handleFocusOut(event) {
    if (!this.boxes.includes(event.relatedTarget)) {
      this.dispatchEvent(new CustomEvent("blur"));
      this.reportValidity();
    }
  }

  @api focus() {
    this.boxes[0]?.focus();
  }
  @api get validity() {
    const valueMissing = this.required && !this.disabled && this.none;
    const customError = this.custom !== "";
    return { valueMissing, customError, valid: !valueMissing && !customError };
  }
  @api setCustomValidity(message) {
    this.custom = message ?? "";
  }
  @api checkValidity() {
    return this.validity.valid;
  }
  @api reportValidity() {
    const { valid, customError } = this.validity;
    this.message = valid
      ? ""
      : customError
        ? this.custom
        : this.messageWhenValueMissing || "Complete this field.";
    return valid;
  }
  @api showHelpMessageIfInvalid() {
    this.reportValidity();
  }
}
