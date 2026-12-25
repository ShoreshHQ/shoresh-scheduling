import { LightningElement, api } from "lwc";

/** Our own outlines, drawn as the app's other glyphs are (16 by 16, one stroke): none is Salesforce's. */
const OUTLINES = {
  "utility:chevrondown": "M4 6l4 4 4-4",
  "utility:close": "M4 4l8 8M12 4l-8 8",
  "utility:date_input": "M3 4.5h10v8.5H3zM3 7.5h10M5.5 3v2.5M10.5 3v2.5",
  "utility:download": "M8 2.5v7.5M5 7l3 3 3-3M2.5 11v2.5h11V11",
  "utility:upload": "M8 10V2.5M5 5.5l3-3 3 3M2.5 11v2.5h11V11",
  "utility:error": "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 5v3.5M8 10.8v.2",
  "utility:warning": "M8 2.5L14 13H2zM8 6.5v3M8 11.2v.2",
  "utility:check": "M3.5 8.5l3 3 6-7",
  "utility:copy": "M6 6h7.5v7.5H6zM10 6V2.5H2.5V10H6"
};

/**
 * Stands in for lightning-icon. One with no outline here is left blank, its words still said: test/
 * stand-ins.test.ts holds every icon a screen names to these.
 */
export default class Icon extends LightningElement {
  @api iconName;
  @api alternativeText;
  @api size;
  @api variant;

  get outline() {
    return OUTLINES[this.iconName] ?? "";
  }
}
