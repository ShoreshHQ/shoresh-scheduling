import { LightningElement, api } from "lwc";

const NO_CHOICE = "Select an Option";

/**
 * Stands in for lightning-combobox: a button that opens a list of choices, by pointer or by key, as
 * the ARIA "select-only combobox" pattern has it. The list is a popover, so no table cuts it off.
 */
export default class Combobox extends LightningElement {
  @api label;
  @api name;
  @api variant;
  @api placeholder;
  @api required = false;
  @api disabled = false;
  @api readOnly = false;
  @api messageWhenValueMissing;

  given = [];
  held;
  open = false;
  at = -1;
  message = "";
  typed = "";

  @api get value() {
    return this.held;
  }
  set value(value) {
    this.held = value;
  }

  @api get options() {
    return this.given;
  }
  set options(value) {
    this.given = Array.isArray(value) ? value : [];
  }

  get button() {
    return this.template.querySelector("button");
  }
  get chosen() {
    return this.given.findIndex(({ value }) => value === this.held);
  }
  get shown() {
    return this.given[this.chosen]?.label ?? (this.placeholder || NO_CHOICE);
  }
  get rows() {
    return this.given.map((option, i) => ({
      key: `${i}`,
      id: `option-${i}`,
      label: option.label,
      selected: i === this.chosen ? "true" : "false",
      className: `slds-listbox__option${i === this.at ? " slds-has-focus" : ""}`
    }));
  }
  get expanded() {
    return this.open ? "true" : "false";
  }
  get asked() {
    return this.required ? "true" : null;
  }
  get invalid() {
    return this.message ? "true" : null;
  }
  get off() {
    return this.disabled || this.readOnly;
  }
  get className() {
    return `slds-form-element${this.message ? " slds-has-error" : ""}`;
  }
  get labelClass() {
    return this.variant === "label-hidden"
      ? "slds-assistive-text"
      : "slds-form-element__label";
  }
  get faceClass() {
    return `slds-combobox__input slds-input_faux${this.chosen < 0 ? " no-choice" : ""}`;
  }

  renderedCallback() {
    const { button } = this;
    const row = this.template.querySelector(`[data-index="${this.at}"]`);
    if (this.open && row) {
      button.setAttribute("aria-activedescendant", row.id);
      row.scrollIntoView({ block: "nearest" });
    } else {
      button.removeAttribute("aria-activedescendant");
    }
  }

  /** Under the button, or over it where there is no room below. */
  show() {
    if (this.open || this.off) {
      return;
    }
    const list = this.template.querySelector(".list");
    const box = this.button.getBoundingClientRect();
    this.at = Math.max(0, this.chosen);
    this.open = true;
    list.showPopover();
    list.style.minWidth = `${box.width}px`;
    const { height, width } = list.getBoundingClientRect();
    const below = box.bottom + 4;
    list.style.top = `${below + height > window.innerHeight && box.top - 4 - height > 0 ? box.top - 4 - height : below}px`;
    list.style.left = `${Math.max(4, Math.min(box.left, window.innerWidth - width - 4))}px`;
    window.addEventListener("scroll", this.away, true);
    window.addEventListener("resize", this.away);
  }
  hide() {
    if (this.open) {
      this.open = false;
      this.template.querySelector(".list").hidePopover();
    }
    this.stopWatching();
  }
  stopWatching() {
    window.removeEventListener("scroll", this.away, true);
    window.removeEventListener("resize", this.away);
  }
  /** The page moved under the list. Its own scrolling is not that. */
  away = (event) => {
    if (event.target !== this.template.querySelector(".list")) {
      this.hide();
    }
  };
  disconnectedCallback() {
    this.stopWatching();
  }

  choose(i) {
    const option = this.given[i];
    this.hide();
    if (option && option.value !== this.held) {
      this.held = option.value;
      this.dispatchEvent(
        new CustomEvent("change", {
          detail: { value: option.value },
          bubbles: true,
          composed: true
        })
      );
    }
    if (this.message) {
      this.reportValidity();
    }
  }

  handleClick() {
    if (this.open) {
      this.hide();
    } else {
      this.show();
    }
  }
  /** The cursor stays on the button while a choice is pressed. */
  handleHold(event) {
    event.preventDefault();
  }
  handlePick(event) {
    this.choose(Number(event.currentTarget.dataset.index));
  }
  handleBlur() {
    this.hide();
    this.reportValidity();
  }

  handleKeyDown(event) {
    const { key } = event;
    const last = this.given.length - 1;
    const to = {
      ArrowDown: Math.min(last, this.at + 1),
      ArrowUp: Math.max(0, this.at - 1),
      Home: 0,
      End: last
    }[key];
    if (!this.open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(key)) {
        event.preventDefault();
        event.stopPropagation();
        this.show();
      }
      return;
    }
    if (to !== undefined) {
      this.at = to;
    } else if (key === "Enter" || key === " ") {
      this.choose(this.at);
    } else if (key === "Escape") {
      this.hide();
    } else if (key.length === 1 && !event.metaKey && !event.ctrlKey) {
      this.toLetter(key);
    } else {
      return;
    }
    // Used here: a table's Enter or Escape must not act on it too.
    event.preventDefault();
    event.stopPropagation();
  }
  /** Typing goes to the next choice that starts with it; a pause starts again. */
  toLetter(key) {
    const now = Date.now();
    this.typed = (now - (this.typedAt || 0) < 700 ? this.typed : "") + key;
    this.typedAt = now;
    const found = this.given.findIndex(({ label }) =>
      String(label).toLowerCase().startsWith(this.typed.toLowerCase())
    );
    if (found >= 0) {
      this.at = found;
    }
  }

  @api focus() {
    this.button?.focus();
  }
  @api blur() {
    this.button?.blur();
  }
  @api checkValidity() {
    return !this.required || this.off || this.chosen >= 0;
  }
  @api reportValidity() {
    const valid = this.checkValidity();
    this.message = valid
      ? ""
      : this.messageWhenValueMissing || "Complete this field.";
    return valid;
  }
}
