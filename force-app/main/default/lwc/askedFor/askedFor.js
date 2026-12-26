import { LightningElement, api } from "lwc";

/**
 * The panel a camper's name opens on Elective seats, on every view (ELECT-6.7): their bunk, what
 * they asked for, in order, with a tick on what they got, and the sheet's comment. It draws what it is given and holds the cursor while it is open.
 *
 * name: the camper's, for a screen reader. asked: electiveSeats/asked.js askedFor.
 * canMove: offer to move them (a phone and the keyboard, where nothing is dragged). Fires move.
 * Fires close { back }: back is true when a key closed it (Escape, or Tab), so the cursor goes back
 * to the name; a press elsewhere leaves the cursor where the person put it.
 */
export default class AskedFor extends LightningElement {
  @api name;
  @api asked;
  @api canMove = false;

  connectedCallback() {
    // A press is noted on its way down the page and closes the panel on its way back up, unless
    // it passed through the panel. The press that opened it was already past the way down.
    this.onDown = () => {
      this.pressed = true;
    };
    this.onInside = () => {
      this.pressed = false;
    };
    this.onUp = () => {
      if (this.pressed) this.close(false);
    };
    document.addEventListener("click", this.onDown, true);
    this.template.host.addEventListener("click", this.onInside);
    document.addEventListener("click", this.onUp);
  }

  disconnectedCallback() {
    document.removeEventListener("click", this.onDown, true);
    this.template.host.removeEventListener("click", this.onInside);
    document.removeEventListener("click", this.onUp);
  }

  /** The cursor on Move, else on the panel, once the panel is in view. */
  @api
  focus() {
    const panel = this.template.querySelector('[data-id="panel"]');
    panel.focus();
    const move = this.template.querySelector('[data-id="move"]');
    if (move) move.focus();
  }

  /** The one line there is when there is nothing to list. */
  get line() {
    if (this.asked.unreadable) return "Choices couldn't be read";
    return this.asked.none ? "No choices" : "";
  }

  handleKey(event) {
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    }
  }

  handleMove() {
    this.dispatchEvent(new CustomEvent("move"));
  }

  close(back) {
    this.dispatchEvent(new CustomEvent("close", { detail: { back } }));
  }
}
