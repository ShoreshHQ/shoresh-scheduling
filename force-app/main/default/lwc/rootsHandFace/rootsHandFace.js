import { LightningElement, api } from "lwc";

/**
 * One hand card's face (repo ADR 0020 choice 10), the same on the hand and on the sheet a screen
 * grows out of: what it is about, the few words for what is off, and its picture, drawn by
 * c-roots-glimpse from c/rootsLooks. The card's surface and lift are its host's,
 * styled by whoever holds it.
 */
export default class RootsHandFace extends LightningElement {
  /** A card from c/rootsLooks looksOf. */
  @api card;

  /** One space, so the words the face shows stay apart when a checker joins their texts. */
  get gap() {
    return " ";
  }

  get name() {
    return this.card?.name || "";
  }

  get small() {
    return this.card?.small || null;
  }

  get off() {
    return this.card?.off || "";
  }

  get glimpse() {
    return this.card?.glimpse || null;
  }
}
