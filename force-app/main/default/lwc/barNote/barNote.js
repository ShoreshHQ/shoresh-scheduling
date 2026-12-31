import { LightningElement } from "lwc";

/**
 * A message in the place a schedule's bar keeps for it (c/scheduleBar; Greg 2026-12-25). It is one
 * line, or the lines its bar gives it (two off a phone, Greg 2026-12-30): words that don't fit end in "…" and show whole on hover and on keyboard focus (a screen
 * reader always reads them whole). Its buttons (slot "action": Undo, Reload) are never cut; the
 * words give way to them. The words are its own content, so the screen gives it its role.
 * A problem (role alert), or a message with a button, must be read without a hover: cut, it goes to
 * the window's foot, whole, with its button, on as many lines as it needs (data-foot).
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
    this.keepTipInside();
    if (!this.watched) {
      this.watched = true;
      this.sizes?.observe(this.words);
      // At the window's foot the words' size says nothing of the room on the bar: the screen's does
      // (the side menu closing makes it wider with no change to the window).
      const screen = this.template.host.parentElement;
      if (screen) {
        this.sizes?.observe(screen);
      }
      this.measure();
    }
  }

  /** The whole words, shown under cut ones, stay inside the window: moved left as far as they'd pass it. */
  keepTipInside() {
    const area = this.template.querySelector(".tip-area");
    if (!area) {
      return;
    }
    area.style.left = "";
    const { right } = area.getBoundingClientRect();
    // No further right than the bar's own inner edge (where Publish ends), and inside the window.
    const bar = this.template.host.closest(".bar");
    const edge = bar
      ? bar.getBoundingClientRect().right -
        (parseFloat(getComputedStyle(bar).paddingRight) || 0)
      : Infinity;
    const over =
      right -
      Math.min(edge, document.documentElement.clientWidth || window.innerWidth);
    if (over > 0) {
      area.style.left = `${-over}px`;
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
      // Cut across, or past the lines its bar gives it.
      const isCut = () =>
        words.scrollWidth > words.clientWidth ||
        words.scrollHeight > words.clientHeight + 1;
      const { host } = this.template;
      host.toggleAttribute("data-foot", false);
      // A problem, or a message with a button (Undo is decided on from its words), that isn't whole
      // in its place shows whole at the window's foot (WEEK-6.4; Greg, 2026-12-30).
      const hasButton = !!host.querySelector('[slot="action"]');
      host.toggleAttribute(
        "data-foot",
        (this.note.alert || hasButton) && isCut()
      );
      this.cut = isCut();
      this.whole = this.whole && this.cut ? this.said : null;
      // The window may have changed under the whole words shown.
      this.keepTipInside();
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
    } else if (!to || !host.contains(to)) {
      // For another window or another frame of Salesforce's page too: they can't be told apart, and
      // a message held for a frame would never go. Back in this window, focus holds it again.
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
