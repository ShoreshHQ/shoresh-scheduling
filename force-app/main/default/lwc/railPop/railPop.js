import { LightningElement, api } from "lwc";

import { MOVES, backOnPage, focusAt, rowOf, rowsOf } from "./rows";

export { MOVES, focusAt, moveWithin, rowOf, rowsOf } from "./rows";

/**
 * One rail menu (docs/design/spacing-spec-continuous.md, "The grammar"; ADR 0008 part 7): a word
 * and its chevron, the same item as everything on the rail, that opens a dropdown under it. It
 * is never raised while closed (a menu is not a choice); open, it wears the one raised look. The
 * dropdown's rows are the page's own, slotted in: Edit's Undo and Redo, Build's actions, the
 * counter's lists.
 *
 * label: the word ("Edit"). count: a number set as a value before it ("29" of "of 35 placed").
 * mark: the needs-a-look dot before it (false keeps its room; left out, there is none).
 * alternativeText: the button's name when the word alone isn't enough (it must start with the
 * words shown). menu: a menu (role menu, its rows menuitems, it closes when one is chosen);
 * without it a plain dropdown whose rows are marked data-pop-row. align: "right" opens it to the left from the item's right edge. disabled.
 * raised and noChevron: for a picker whose word is the current choice (c-rail-picker).
 * primary: the screen's one main button when it opens a menu (Elective seats' Download).
 *
 * Keys, as a menu button (WAI-ARIA APG): Enter, Space or Down opens it on the first row, Up on
 * the last; Up, Down, Home and End move; Escape closes it with focus back on the word; Tab
 * closes it and moves on. A click outside closes it.
 *
 * Fires select { value } when a row with data-value is chosen (as lightning-button-menu does).
 * A row with aria-expanded opens rows under it and keeps the menu open. A row that opens a
 * pop-over beside it is a c-rail-sub, one open at a time; a choice in it is a choice in the menu.
 */
export default class RailPop extends LightningElement {
  @api label;
  @api count;
  @api mark;
  @api alternativeText;
  /** Words on the button's hover only: never on the host, where they would show over the menu. */
  @api hoverText;
  @api menu = false;
  @api align = "left";
  @api disabled = false;
  /**
   * While disabled: why, in words. The word then keeps the keyboard's focus if it has it, and a
   * screen reader says why it waits (a picker held for a moment); pressed, it fires heldpress for
   * the screen to say it again. Left out, it is simply off.
   */
  @api heldFor;
  // A picker's current choice (the week shown): raised and in the value style even while
  // closed, as every current choice on the rail is; its chevron can be left off.
  @api raised = false;
  @api noChevron = false;
  @api primary = false;

  isOpen = false;
  // The word in full, where the bar cuts it: seen under it with the keys or the pointer on it,
  // until Escape, wherever focus is.
  whole = null;
  // How far the dropdown is moved to stay on the page (style), once it is drawn open.
  moved = null;
  // Where focus goes once the rows are drawn: "first" or "last".
  focusRow = null;

  connectedCallback() {
    // The rows are the page's (slotted): their keys and clicks reach this element itself.
    this.onRowKey = (event) => this.handleRowKey(event);
    this.onRowClick = (event) => this.handleRowClick(event);
    this.onFocusOut = (event) => this.handleFocusOut(event);
    this.template.host.addEventListener("keydown", this.onRowKey);
    this.template.host.addEventListener("click", this.onRowClick);
    this.template.host.addEventListener("focusout", this.onFocusOut);
    this.onSubOpen = (event) => this.handleSubOpen(event);
    this.template.host.addEventListener("subopen", this.onSubOpen);
    // A click anywhere else closes it. A click inside is noted as it passes this element (the
    // word's own clicks and the rows'), by the event and by its time: Salesforce's page may hand
    // the page's listener the click in another wrapper, and may not show where it came from.
    this.onInsideClick = (event) => {
      this.insideClick = { event, at: event.timeStamp };
    };
    this.template.host.addEventListener("click", this.onInsideClick);
    this.onPageClick = (event) => {
      const inside = this.insideClick;
      this.insideClick = null;
      const fromHere =
        !!inside && (inside.event === event || inside.at === event.timeStamp);
      if (this.isOpen && !fromHere) {
        this.close(false);
      }
    };
    document.addEventListener("click", this.onPageClick);
    this.onEscape = (event) => {
      if (event.key === "Escape") {
        this.whole = null;
      }
    };
    window.addEventListener("keydown", this.onEscape, true);
  }

  disconnectedCallback() {
    this.template.host.removeEventListener("keydown", this.onRowKey);
    this.template.host.removeEventListener("click", this.onRowClick);
    this.template.host.removeEventListener("focusout", this.onFocusOut);
    this.template.host.removeEventListener("subopen", this.onSubOpen);
    this.template.host.removeEventListener("click", this.onInsideClick);
    document.removeEventListener("click", this.onPageClick);
    window.removeEventListener("keydown", this.onEscape, true);
  }

  get hasCount() {
    return this.count !== undefined && this.count !== null && this.count !== "";
  }
  /** Off altogether, or held: still there to focus, opening nothing. */
  get off() {
    return this.disabled && !this.heldFor;
  }
  get held() {
    return this.disabled && this.heldFor ? "true" : null;
  }
  get heldBy() {
    return this.held ? "held" : null;
  }
  get closed() {
    return !this.isOpen;
  }
  get expanded() {
    return String(this.isOpen);
  }
  get hasPopup() {
    return this.menu ? "menu" : null;
  }
  get popRole() {
    return this.menu ? "menu" : null;
  }
  get popLabel() {
    return this.menu ? this.label : null;
  }
  get buttonClass() {
    return this.mark === undefined
      ? this.itemClass
      : `${this.itemClass} scheduler-item_marks`;
  }
  get itemClass() {
    if (this.primary) {
      return "scheduler-item scheduler-item_primary";
    }
    if (this.raised) {
      return "scheduler-item scheduler-item_value scheduler-raised";
    }
    return this.isOpen ? "scheduler-item scheduler-raised" : "scheduler-item";
  }
  get showChevron() {
    return !this.noChevron;
  }
  get popClass() {
    return this.align === "right"
      ? "scheduler-pop pop pop_right"
      : "scheduler-pop pop";
  }

  /** Whether the dropdown is open (its rows on screen). */
  @api
  get opened() {
    return this.isOpen;
  }

  /** Focus on the word (as lightning-button-menu's focus()). */
  @api
  focus() {
    const button = this.template.querySelector('[data-id="button"]');
    if (button) {
      button.focus();
    }
  }

  /** Closes the dropdown; focus goes back to the word when asked. */
  @api
  close(refocus = false) {
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    this.moved = null;
    this.subs().forEach((sub) => sub.close());
    this.dispatchEvent(new CustomEvent("toggle", { detail: { open: false } }));
    if (refocus) {
      this.focus();
    }
  }

  open(focusRow) {
    if (this.disabled) {
      if (this.heldFor) {
        this.dispatchEvent(
          new CustomEvent("heldpress", { bubbles: true, composed: true })
        );
      }
      return;
    }
    this.isOpen = true;
    this.focusRow = focusRow;
    this.dispatchEvent(new CustomEvent("toggle", { detail: { open: true } }));
  }

  handleToggle() {
    if (this.isOpen) {
      this.close(false);
    } else {
      // A menu opens on its first row (APG menu button); a plain dropdown keeps focus on the
      // word, and Tab goes into it.
      this.open(this.menu ? "first" : null);
    }
  }

  seeWhole() {
    const word = this.template.querySelector(".label");
    this.whole = word.scrollWidth > word.clientWidth ? this.label : null;
  }

  handleButtonKey(event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const where = event.key === "ArrowDown" ? "first" : "last";
      if (this.isOpen) {
        this.focusAt(where);
      } else {
        this.open(where);
      }
    } else if (event.key === "Escape" && this.isOpen) {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    }
  }

  /** Focus on its "first" or "last" row (or the "next" or "previous" after from). */
  @api
  focusAt(where, from = null) {
    focusAt(rowsOf(this.template.host), where, from);
  }

  /** Keys on a row (the page's, slotted in). */
  handleRowKey(event) {
    const row = rowOf(this.template.host, event.target);
    if (!this.isOpen || !row) {
      return;
    }
    if (MOVES[event.key]) {
      event.preventDefault();
      this.focusAt(MOVES[event.key], row);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    } else if (event.key === "Tab") {
      this.close(false);
    }
  }

  /** Its pop-overs (c-rail-sub). */
  subs() {
    return [...this.querySelectorAll("[data-rail-sub]")];
  }
  /** One of them opened: the others close. */
  handleSubOpen(event) {
    this.subs().forEach((sub) => sub !== event.target && sub.close());
  }

  /**
   * A row was chosen: select with its value (when it has one), and the dropdown closes with
   * focus back on the word, unless the row opens rows under it. A row that does its own work
   * (its own onclick) has already done it.
   */
  handleRowClick(event) {
    const row = rowOf(this.template.host, event.target);
    // A component of rows says for itself when one of its own is chosen. A held row takes no
    // click, so one clicked and found held now was held by its own click (Publish, while the
    // server is asked what would change): the choice was made, and the menu closes all the same.
    if (
      !row ||
      row.getAttribute("aria-disabled") === "true" ||
      row.hasAttribute("data-pop-rows")
    ) {
      return;
    }
    if (row.hasAttribute("aria-expanded")) {
      return;
    }
    const wasOpen = this.isOpen;
    if (row.dataset.value !== undefined) {
      this.dispatchEvent(
        new CustomEvent("select", { detail: { value: row.dataset.value } })
      );
    }
    this.close(wasOpen);
  }

  /** Focus left the word and the dropdown altogether: it closes. */
  handleFocusOut(event) {
    const next = event.relatedTarget;
    if (!this.isOpen || !next) {
      return;
    }
    if (next === this.template.host || this.template.host.contains(next)) {
      return;
    }
    this.close(false);
  }

  renderedCallback() {
    if (this.isOpen && this.moved === null) {
      const pop = this.template.querySelector('[data-id="pop"]');
      const by = backOnPage(
        pop.getBoundingClientRect(),
        document.documentElement.clientWidth
      );
      this.moved = by ? `transform: translateX(${by}px)` : "";
    }
    if (this.isOpen && this.focusRow) {
      const where = this.focusRow;
      this.focusRow = null;
      this.focusAt(where);
    }
  }
}
