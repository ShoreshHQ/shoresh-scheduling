import { LightningElement, api } from "lwc";

/**
 * Stands in for lightning-button-menu: a button that opens a menu of lightning-menu-items, by
 * pointer or by key, as the ARIA "menu button" pattern has it. Choosing fires `select` with the
 * item's value, closes the menu and puts the cursor back on the button. The menu is a popover, so
 * nothing cuts it off.
 */
export default class ButtonMenu extends LightningElement {
  @api label;
  @api iconName = "utility:chevrondown";
  @api alternativeText = "Show menu";
  @api disabled = false;

  open = false;
  typed = "";
  typedAt = 0;

  get button() {
    return this.template.querySelector("button");
  }
  get menu() {
    return this.template.querySelector("[role=menu]");
  }
  get items() {
    return [...this.querySelectorAll("lightning-menu-item")];
  }
  get expanded() {
    return this.open ? "true" : "false";
  }
  get menuLabel() {
    return this.label || this.alternativeText;
  }

  @api focus() {
    this.button.focus();
  }
  @api click() {
    this.button.click();
  }

  /** Under the button, or over it where there is no room below; the cursor goes on an item. */
  show(at) {
    const { menu, button } = this;
    const box = button.getBoundingClientRect();
    this.open = true;
    menu.showPopover();
    const { height, width } = menu.getBoundingClientRect();
    const below = box.bottom + 4;
    const over = box.top - 4 - height;
    menu.style.top = `${below + height > window.innerHeight && over > 0 ? over : below}px`;
    menu.style.left = `${Math.max(4, Math.min(box.left, window.innerWidth - width - 4))}px`;
    window.addEventListener("pointerdown", this.away, true);
    window.addEventListener("scroll", this.away, true);
    window.addEventListener("resize", this.away);
    this.dispatchEvent(new CustomEvent("open"));
    this.items.at(at)?.focus();
  }
  hide() {
    if (!this.open) {
      return;
    }
    this.open = false;
    this.stopWatching();
    this.menu?.hidePopover();
    this.dispatchEvent(new CustomEvent("close"));
  }
  stopWatching() {
    window.removeEventListener("pointerdown", this.away, true);
    window.removeEventListener("scroll", this.away, true);
    window.removeEventListener("resize", this.away);
  }
  /** Pressed elsewhere, or the page moved under the menu. */
  away = ({ clientX: x, clientY: y, target, type }) => {
    const inside = (el) => {
      const box = el.getBoundingClientRect();
      return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    };
    if (type === "scroll" && target === this.menu) {
      return;
    }
    if (type !== "pointerdown" || !(inside(this.menu) || inside(this.button))) {
      this.hide();
    }
  };
  disconnectedCallback() {
    this.open = false;
    this.stopWatching();
  }

  handleClick() {
    if (this.open) {
      this.hide();
    } else {
      this.show(0);
    }
  }
  handleButtonKey(event) {
    const at = { ArrowDown: 0, ArrowUp: -1 }[event.key];
    if (at !== undefined && !this.open) {
      event.preventDefault();
      event.stopPropagation();
      this.show(at);
    }
  }
  handleChosen(event) {
    event.stopPropagation();
    const kept = this.dispatchEvent(
      new CustomEvent("select", {
        detail: { value: event.detail.value },
        cancelable: true
      })
    );
    if (kept) {
      this.hide();
      this.focus();
    }
  }
  handleFocusOut(event) {
    const to = event.relatedTarget;
    if (to !== this.button && !this.items.some((item) => item.contains(to))) {
      this.hide();
    }
  }

  handleMenuKey(event) {
    const { key } = event;
    const { items } = this;
    const at = items.findIndex((item) => item.contains(event.target));
    const to = {
      ArrowDown: (at + 1) % items.length,
      ArrowUp: at - 1,
      Home: 0,
      End: -1
    }[key];
    if (to !== undefined) {
      items.at(to)?.focus();
    } else if (key === "Enter" || key === " ") {
      items[at]?.click();
    } else if (key === "Escape") {
      this.hide();
      this.focus();
    } else if (key === "Tab") {
      // The cursor goes on from the button, as if the menu had never taken it.
      this.focus();
      this.hide();
      return;
    } else if (key.length === 1 && !event.metaKey && !event.ctrlKey) {
      this.toLetter(key);
    } else {
      return;
    }
    // Used here: a screen's own Enter or Escape must not act on it too.
    event.preventDefault();
    event.stopPropagation();
  }
  /** Typing goes to the next item that starts with it; a pause starts again. */
  toLetter(key) {
    const now = Date.now();
    this.typed = (now - this.typedAt < 700 ? this.typed : "") + key;
    this.typedAt = now;
    this.items
      .find(({ label }) =>
        String(label).toLowerCase().startsWith(this.typed.toLowerCase())
      )
      ?.focus();
  }
}
