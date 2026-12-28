import { LightningElement, api } from "lwc";

/**
 * A choice on the rail (ADR 0008 part 7): the week shown with an arrow either side ("‹ Week 3 ›",
 * the week raised as every current choice on the rail is), or the program as a word and its
 * chevron. The word opens every choice in a menu, so any week is one step away.
 *
 * Takes and gives what lightning-combobox does, so the screens use it the same way: label (the
 * camp's word, read out as the group's name), value, options ([{ label, value }]), disabled;
 * fires change { value } when another is chosen. arrows: the arrows and the raised look.
 */
// Shoresh's own words for what a rail picks, said lower case mid-sentence (a camp's word is not).
const STANDARD = new Set([
  "Week",
  "Day",
  "Group",
  "Activity",
  "Program",
  "Division",
  "Schedule",
  "Season"
]);

export default class RailPicker extends LightningElement {
  @api label;
  @api value;
  @api options = [];
  @api disabled = false;
  /** While disabled: why, said by a screen reader; focus stays, and a press fires heldpress. */
  @api heldFor;
  @api arrows = false;
  /** Keeps the room its longest choice needs, so choosing another moves nothing after it. */
  @api steady = false;
  /** Words on the button's hover only, never over its open menu (a cut name in full). */
  @api hoverText;

  // The arrow just pressed, while it may be the one that goes (Week 1 has no '‹').
  pressed = null;

  get list() {
    return this.options || [];
  }
  get pickerClass() {
    return this.steady ? "picker scheduler-steady" : "picker";
  }
  get longest() {
    return this.steady ? this.list : [];
  }
  get index() {
    return this.list.findIndex((o) => o.value === this.value);
  }
  get shown() {
    return this.list[this.index] || null;
  }
  get shownLabel() {
    return this.shown ? this.shown.label : this.label;
  }
  /**
   * "Week 3": the choice shown. What it is a choice of is the group's own name, so it is not said
   * twice ("Week 3, Week", word walk 2026-11-12).
   */
  get buttonName() {
    return this.shown ? this.shown.label : this.label;
  }
  /** The label in a sentence: a standard word lower case ("Previous week"), a camp's as written. */
  get labelInSentence() {
    const label = String(this.label || "");
    return STANDARD.has(label) ? label.toLowerCase() : label;
  }
  get rows() {
    return this.list.map((o) => ({
      ...o,
      checked: String(o.value === this.value)
    }));
  }

  get previous() {
    return this.index > 0 ? this.list[this.index - 1] : null;
  }
  get next() {
    return this.index >= 0 && this.index < this.list.length - 1
      ? this.list[this.index + 1]
      : null;
  }
  get noPrevious() {
    return this.disabled || !this.previous;
  }
  get noNext() {
    return this.disabled || !this.next;
  }
  get previousLabel() {
    return this.previous
      ? `Previous: ${this.previous.label}`
      : `Previous ${this.labelInSentence}`.trim();
  }
  get nextLabel() {
    return this.next
      ? `Next: ${this.next.label}`
      : `Next ${this.labelInSentence}`.trim();
  }

  choose(value) {
    if (this.disabled || value === undefined || value === this.value) {
      return;
    }
    this.dispatchEvent(new CustomEvent("change", { detail: { value } }));
  }
  handleSelect(event) {
    event.stopPropagation();
    this.choose(event.detail.value);
  }
  passOnHeldPress() {
    this.dispatchEvent(new CustomEvent("heldpress"));
  }
  handlePrevious() {
    if (this.previous) {
      this.pressed = "previous";
      this.choose(this.previous.value);
    }
  }
  handleNext() {
    if (this.next) {
      this.pressed = "next";
      this.choose(this.next.value);
    }
  }

  /**
   * At the first or last week the arrow just pressed goes dim under focus, and the browser
   * would drop focus to the page: it goes to the week instead, which says the week now shown.
   */
  renderedCallback() {
    const pressed = this.pressed;
    this.pressed = null;
    const gone =
      (pressed === "previous" && this.noPrevious) ||
      (pressed === "next" && this.noNext);
    if (gone && !this.disabled) {
      this.focus();
    }
  }

  /** Focus on the choice (as lightning-combobox's focus()). */
  @api
  focus() {
    const choose = this.template.querySelector('[data-id="choose"]');
    if (choose) {
      choose.focus();
    }
  }
}
