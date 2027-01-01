import { LightningElement, api } from "lwc";

/** Tests only: a screen that says something in its bar (c-bar-note's words are slotted). */
export default class BarNoteFixture extends LightningElement {
  @api words;
  @api heardAs = null;
  @api withButton = false;
}
