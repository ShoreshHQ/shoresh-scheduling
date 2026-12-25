import { LightningElement, api } from "lwc";

/** Salesforce's own words when a field gives none. */
const WORDS = {
  valueMissing: "Complete this field.",
  badInput: "Enter a valid value.",
  rangeUnderflow: "The number is too low.",
  rangeOverflow: "The number is too high.",
  stepMismatch: "Your entry isn't valid.",
  tooLong: "Your entry is too long."
};
const TYPES = new Set(["text", "number", "date", "time", "checkbox"]);
/** These hand over what was typed only when left, or when a day or time is picked. */
const ON_LEAVING = new Set(["date", "time"]);

/**
 * Stands in for lightning-input: the browser's own field inside, with what the screens rely on.
 * `change` carries `detail.value` (or `detail.checked`) at every key, but a date's or time's only when
 * it is left; a refusal shows under the field when it is left or asked about (reportValidity).
 */
export default class Input extends LightningElement {
  @api label;
  @api variant;
  @api name;
  @api placeholder;
  @api required = false;
  @api disabled = false;
  @api readOnly = false;
  @api min;
  @api max;
  @api step;
  @api maxLength;
  @api messageWhenValueMissing;
  @api messageWhenBadInput;
  @api messageWhenRangeUnderflow;
  @api messageWhenRangeOverflow;
  @api messageWhenStepMismatch;
  @api messageWhenTooLong;

  kind = "text";
  held = "";
  ticked = false;
  message = "";
  // Typing since a date or time was last handed over.
  typing = false;

  @api get type() {
    return this.kind;
  }
  set type(value) {
    if (value && !TYPES.has(value)) {
      throw new Error(`lightning-input type ${value} isn't made yet.`);
    }
    this.kind = value || "text";
  }

  @api get value() {
    return this.held;
  }
  set value(value) {
    this.held = value ?? "";
    this.typing = false;
    this.show();
  }

  @api get checked() {
    return this.ticked;
  }
  set checked(value) {
    this.ticked = !!value;
    this.show();
  }

  get field() {
    return this.template.querySelector("input");
  }
  /** What the field shows: a time as "09:05", from "09:05:00.000". */
  get shown() {
    const text = String(this.held);
    return this.kind === "time" ? text.slice(0, 5) : text;
  }
  /** Typing changes the field by itself; it is written to only when it differs. */
  show() {
    const { field } = this;
    if (field && this.kind === "checkbox") {
      field.checked = this.ticked;
    } else if (field && field.value !== this.shown) {
      field.value = this.shown;
    }
  }
  renderedCallback() {
    if (!this.drawn) {
      this.drawn = true;
      this.show();
    }
  }

  get isCheckbox() {
    return this.kind === "checkbox";
  }
  get className() {
    return `slds-form-element${this.message ? " slds-has-error" : ""}`;
  }
  get labelClass() {
    return this.variant === "label-hidden"
      ? "slds-assistive-text"
      : "slds-form-element__label";
  }
  get invalid() {
    return this.message ? "true" : null;
  }

  tell(detail) {
    this.dispatchEvent(
      new CustomEvent("change", { detail, bubbles: true, composed: true })
    );
  }
  handOver() {
    const { value } = this.field;
    const now = this.kind === "time" && value ? `${value}:00.000` : value;
    this.typing = false;
    if (now !== this.held) {
      this.held = now;
      this.tell({ value: now });
    }
  }

  handleInput() {
    if (ON_LEAVING.has(this.kind)) {
      this.typing = true;
    } else if (!this.isCheckbox) {
      this.held = this.field.value;
      this.tell({ value: this.held });
    }
    if (this.message) {
      this.reportValidity();
    }
  }
  /** The browser's own change stays inside: the screens hear only ours. */
  handleChange(event) {
    event.stopPropagation();
    if (this.isCheckbox) {
      this.ticked = event.target.checked;
      this.tell({ checked: this.ticked });
    } else if (ON_LEAVING.has(this.kind) && !this.byKey) {
      this.handOver();
    }
  }
  handleKeyDown() {
    this.byKey = true;
  }
  handlePointerDown() {
    this.byKey = false;
  }
  handleBlur() {
    if (this.typing) {
      this.handOver();
    }
    this.byKey = false;
    this.reportValidity();
  }

  @api focus() {
    this.field?.focus();
  }
  @api blur() {
    this.field?.blur();
  }
  @api get validity() {
    return this.field?.validity;
  }
  @api setCustomValidity(message) {
    this.field?.setCustomValidity(message);
  }
  @api checkValidity() {
    return !this.field || this.field.validity.valid;
  }
  @api reportValidity() {
    const wrong =
      this.field &&
      [...Object.keys(WORDS), "customError"].find(
        (kind) => this.field.validity[kind]
      );
    const own =
      wrong && `messageWhen${wrong[0].toUpperCase()}${wrong.slice(1)}`;
    this.message = wrong
      ? this[own] || WORDS[wrong] || this.field.validationMessage
      : "";
    return !wrong;
  }
  @api showHelpMessageIfInvalid() {
    this.reportValidity();
  }
}
