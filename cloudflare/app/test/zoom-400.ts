import type { Size, Width } from "./chrome.ts";

/**
 * 1280 wide at 400% zoom: 320 CSS pixels, a person with low vision at a computer (WCAG 1.4.10), not a
 * phone. The one proof of it is in last-year.test.ts, and the lint rules let no other file import this.
 */
export const Zoom400: Size = {
  width: 320 as number as Width,
  height: 800
};
