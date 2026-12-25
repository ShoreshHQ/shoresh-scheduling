/**
 * The choice's one script: the dot field behind it, and the cards held back until the page's own
 * font is in (or 3 seconds are up), so they never move under a finger. Without the script the same
 * wait is made by the page's styles alone (trial.css), so the choice never stays hidden.
 */
import { dotField } from "../page/dot-field.ts";
import { fontIn } from "../page/font.ts";

const page = document.querySelector<HTMLElement>(".choosing");
if (page !== null) {
  dotField(page);
  // One clock: the styles' own (trial.css), which began when they arrived, not when this script did.
  const clock = page
    .getAnimations({ subtree: true })
    .find((one) => (one as CSSAnimation).animationName === "reveal");
  const elapsed = Number(clock?.currentTime ?? performance.now());
  void fontIn(page.textContent, elapsed).then(() => {
    page.classList.add("ready");
  });
}
