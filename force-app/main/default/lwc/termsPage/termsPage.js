import { LightningElement, api } from "lwc";
import { readTerms } from "c/termsText";

/**
 * One of Shoresh's legal texts (c/termsText) as a page of prose: its title, its numbered
 * headings, paragraphs and lists. On the terms screen (c/termsGate) it is a page of its own, its
 * title a level 2 heading; inside Settings' Legal (nested) the row that opens it is its title, and
 * its headings sit below Settings' own.
 */
export default class TermsPage extends LightningElement {
  @api nested = false;
  doc = { title: "", blocks: [] };
  _text = "";

  @api
  get text() {
    return this._text;
  }
  set text(value) {
    this._text = value || "";
    this.doc = readTerms(this._text);
  }

  get showTitle() {
    return !this.nested;
  }

  get blocks() {
    return this.doc.blocks;
  }
}
