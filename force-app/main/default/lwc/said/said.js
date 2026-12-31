import { LightningElement, api } from "lwc";

/**
 * The one way a screen says something to a screen reader by itself (CORE-6.42): say(words) is
 * read every time it is called, the same words as last time included, and nothing else changes
 * what is read, so a screen drawn again never says it again. Heard only, never shown.
 *
 * say(words): read it now. clear(): nothing, read nothing.
 * urgent: a problem, read at once (an alert); otherwise read when the reader is free.
 *
 * A message a dialog or an alert on the screen already reads isn't said here as well.
 */
export default class Said extends LightningElement {
  @api urgent = false;
  words = "";
  drawn = "";

  @api
  say(words) {
    // The same words read again need different text in the live region: a trailing non-breaking
    // space, put on or taken off against what is on the page now, so two says before the page is
    // drawn again can't cancel out.
    const plain = `${words}`;
    this.words = this.drawn === plain ? `${plain}\u00a0` : plain;
  }

  @api
  clear() {
    this.words = "";
  }

  /** What is being said (the words, without the space that makes a repeat read again). */
  @api
  get saying() {
    return this.words.replace(/\u00a0$/, "");
  }

  renderedCallback() {
    this.drawn = this.words;
  }

  get role() {
    return this.urgent ? "alert" : "status";
  }

  /** An alert is read at once by itself; aria-live on it as well is read twice by some readers. */
  get live() {
    return this.urgent ? null : "polite";
  }
}
