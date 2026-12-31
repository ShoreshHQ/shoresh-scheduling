import { LightningElement, api } from "lwc";

/**
 * The one way a screen says something to a screen reader by itself (CORE-6.42): say(words) is
 * read every time it is called, the same words as last time included, and nothing else changes
 * what is read, so a screen drawn again never says it again.
 *
 * say(words): read it now (and show it, when visible). clear(): nothing, read nothing.
 * urgent: a problem, read at once (an alert); otherwise read when the reader is free.
 * visible: shown on the screen too, in the screen's own class (shownClass); otherwise heard only.
 *
 * A message already read by a dialog or an alert that speaks for itself isn't said here as well.
 */
export default class Said extends LightningElement {
  @api urgent = false;
  @api visible = false;
  @api shownClass = "";
  words = "";
  flip = false;

  @api
  say(words) {
    // Every other time with a trailing non-breaking space: the words read the same, but the live
    // region's text changes, so the same message is read again.
    this.flip = !this.flip;
    this.words = this.flip ? `${words}` : `${words}\u00a0`;
  }

  @api
  clear() {
    this.words = "";
  }

  /** What is being said, as said (the same words, with or without the space). */
  @api
  get saying() {
    return this.words.replace(/\u00a0$/, "");
  }

  get shown() {
    return this.words;
  }

  get role() {
    return this.urgent ? "alert" : "status";
  }

  get live() {
    return this.urgent ? "assertive" : "polite";
  }

  get spanClass() {
    return this.visible ? this.shownClass : "slds-assistive-text";
  }
}
