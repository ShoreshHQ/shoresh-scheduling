import { LightningElement, api } from "lwc";
import { MOVES, focusAt, rowOf, rowsOf } from "c/railPop";

/** How far from the page's edge, and from its menu, a pop-over stays (px). */
const GAP = 8;

/**
 * Where the pop-over goes, as a style: beside the menu on the right when it fits there, else on
 * the left when it fits there or that side has more room; level with its row (top 0), moved up only
 * as far as it must to stay on the page, and never taller than from there to the page's end.
 * row and menu: their boxes; pop: its size; page: the page's.
 */
export function placeFor({ row, menu, pop, page }) {
  const right = page.width - menu.right - GAP;
  const left = menu.left - GAP;
  const toLeft = right < pop.width + GAP && left > right;
  const across = toLeft
    ? `left: auto; right: ${row.right - menu.left + GAP}px`
    : `left: ${menu.right - row.left + GAP}px; right: auto`;
  const lowest = page.height - GAP - pop.height;
  const top = Math.max(GAP, Math.min(row.top - 4, lowest));
  const room = page.height - GAP - top;
  return `${across}; top: ${top - row.top}px; --sub-room: ${room}px`;
}

/**
 * A row of a rail menu (c-rail-pop) with an arrow, that opens a pop-over beside it (Greg
 * 2026-12-25): Build's Why, Movement and Edit; Publish's Print, Excel and Versions. The page puts
 * it in the menu marked data-pop-rows and data-rail-sub, and its rows inside it. It opens on
 * click, never on hover, so the pointer can take any way to it.
 *
 * label, mark (the needs-a-look corner), alternativeText, disabled. panel: it holds more than rows
 * (Versions, with its boxes to type in), so it is read out as a dialog and Tab moves in it; its row
 * is a button beside the menu (slot="panel"), not a menuitem inside it.
 *
 * Keys (WAI-ARIA APG, menu): Enter, Space or Right opens it on its first row; Up, Down, Home and
 * End move; Left or Escape closes it, back on its row. A choice in it is the menu's (c-rail-pop).
 * Fires subopen (bubbling, for the menu to close the others) and toggle { open }.
 */
export default class RailSub extends LightningElement {
  @api label;
  @api alternativeText;
  @api mark = false;
  @api disabled = false;
  @api panel = false;

  isOpen = false;
  // Its place, worked out each time it opens; null until then.
  place = null;
  focusFirst = false;

  connectedCallback() {
    this.onKey = (event) => this.handleKey(event);
    this.template.host.addEventListener("keydown", this.onKey);
  }
  disconnectedCallback() {
    this.template.host.removeEventListener("keydown", this.onKey);
  }

  get closed() {
    return !this.isOpen;
  }
  get expanded() {
    return String(this.isOpen);
  }
  get popRole() {
    return this.panel ? "dialog" : "menu";
  }
  /**
   * A row of a menu is a menuitem. A panel's row is not one: it opens a box that is not rows, so
   * the page puts it beside the menu (slot="panel" of c-rail-pop), outside the menu's role.
   */
  get rowRole() {
    return this.panel ? null : "menuitem";
  }

  @api
  focusRow() {
    this.template.querySelector('[data-id="button"]').focus();
  }

  @api
  open() {
    if (this.disabled || this.isOpen) {
      return;
    }
    this.isOpen = true;
    this.place = null;
    this.focusFirst = true;
    this.dispatchEvent(new CustomEvent("subopen", { bubbles: true }));
    this.dispatchEvent(new CustomEvent("toggle", { detail: { open: true } }));
  }

  @api
  close(refocus = false) {
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    this.dispatchEvent(new CustomEvent("toggle", { detail: { open: false } }));
    if (refocus) {
      this.focusRow();
    }
  }

  handleClick() {
    if (this.isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  /** Keys on its own row: Right opens it; open, Left or Escape closes it first. */
  handleRowKey(event) {
    const opens = event.key === "ArrowRight" && !this.isOpen;
    const closes =
      this.isOpen && (event.key === "ArrowLeft" || event.key === "Escape");
    if (opens || closes) {
      event.preventDefault();
      event.stopPropagation();
      this.handleClick();
    }
  }

  /** Keys inside the pop-over (the page's rows, slotted in). */
  handleKey(event) {
    const { host } = this.template;
    // From its own row, the menu's keys move on to the next.
    if (!this.isOpen || event.target === host) {
      return;
    }
    if (event.key === "Escape" || event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    } else if (MOVES[event.key]) {
      event.preventDefault();
      event.stopPropagation();
      focusAt(rowsOf(host), MOVES[event.key], rowOf(host, event.target));
    } else if (event.key === "Tab" && this.panel) {
      event.stopPropagation();
    }
  }

  renderedCallback() {
    if (!this.isOpen) {
      return;
    }
    if (this.place === null) {
      this.place = this.placed();
    }
    if (this.focusFirst) {
      this.focusFirst = false;
      focusAt(rowsOf(this.template.host), "first");
    }
  }

  placed() {
    const box = (id) =>
      this.template.querySelector(`[data-id="${id}"]`).getBoundingClientRect();
    const page = document.documentElement;
    const row = box("button");
    return placeFor({
      row,
      // The menu around its row: its own inset wider each side.
      menu: { left: row.left - 4, right: row.right + 4 },
      pop: box("pop"),
      page: { width: page.clientWidth, height: page.clientHeight }
    });
  }
}
