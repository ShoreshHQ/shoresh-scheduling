import { LightningElement } from "lwc";

/**
 * A message in the place a schedule's bar keeps for it (c/scheduleBar; Greg 2026-12-25). It is one
 * line: words that don't fit end in "…" and show whole on hover and on keyboard focus (a screen
 * reader always reads them whole). Its buttons (slot "action": Undo, Reload) are never cut; the
 * words give way to them. The words are its own content, so the screen gives it its role.
 * data-only-way: its button is the only way on from a problem, so no other message takes its place.
 * One shows at a time: behind another (c/barFit NotePlace) it is only read out, its buttons gone.
 */
export default class BarNote extends LightningElement {
  cut = false;
  whole = null;
  behind = false;

  connectedCallback() {
    const { host } = this.template;
    this.note = {
      alert: host.getAttribute("role") === "alert",
      onlyWay: host.hasAttribute("data-only-way"),
      show: (is) => {
        this.behind = !is;
        host.toggleAttribute("data-behind", !is);
      },
      // Whether its words or its button have focus.
      held: false,
      freed: null,
      left: null
    };
    // Once the bar it is on is drawn and listening.
    Promise.resolve().then(() => this.come());
    // A new sentence in the same place, or the place getting narrower.
    this.changes = new MutationObserver(() => {
      this.come();
      this.measure();
    });
    this.changes.observe(this.template.host, {
      characterData: true,
      childList: true,
      subtree: true
    });
    this.sizes =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(() => this.measure())
        : null;
    this.onKey = (event) => {
      if (event.key === "Escape" && this.whole) {
        this.whole = null;
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", this.onKey, true);
    this.template.host.addEventListener("focusin", this.handleKeys);
    this.template.host.addEventListener("focusout", this.handleKeys);
    this.template.host.addEventListener("mouseleave", this.handleLeave);
  }

  renderedCallback() {
    if (!this.watched) {
      this.watched = true;
      this.sizes?.observe(this.words);
      this.measure();
    }
  }

  disconnectedCallback() {
    this.note.left?.();
    this.changes.disconnect();
    this.sizes?.disconnect();
    this.watched = false;
    window.removeEventListener("keydown", this.onKey, true);
    this.template.host.removeEventListener("focusin", this.handleKeys);
    this.template.host.removeEventListener("focusout", this.handleKeys);
    this.template.host.removeEventListener("mouseleave", this.handleLeave);
  }

  get words() {
    return this.template.querySelector('[data-id="words"]');
  }
  /** Only cut words are a stop for the keyboard: whole ones have nothing more to show. */
  get tabIndex() {
    return this.cut && !this.behind ? "0" : null;
  }

  /** The newest on its bar, now that it is there or says something new. */
  come() {
    if (this.template.host.isConnected) {
      this.dispatchEvent(
        new CustomEvent("barnote", { bubbles: true, detail: this.note })
      );
    }
  }

  measure() {
    const { words } = this;
    if (words) {
      this.cut = words.scrollWidth > words.clientWidth;
      this.whole = this.whole && this.cut ? this.said : null;
    }
  }
  /** Its words, without its buttons. */
  get said() {
    return [...this.template.host.childNodes]
      .filter((node) => !node.slot)
      .map((node) => node.textContent)
      .join("")
      .replace(/ ·\s*$/, "")
      .trim();
  }

  handleKeys = (event) => {
    const { host } = this.template;
    const to = event.relatedTarget;
    if (event.type === "focusin") {
      this.note.held = true;
    } else if (to ? !host.contains(to) : document.hasFocus()) {
      // Not for another window in front: focus is here still when this one is back.
      this.note.held = false;
      this.note.freed?.();
    }
  };
  handleEnter() {
    this.whole = this.cut ? this.said : null;
  }
  handleLeave = () => {
    this.whole = null;
  };
}
