/**
 * A narrow page's menu, closed to one row so the screen is what is seen first. The row is a button
 * over the app, and page.css, which knows how narrow, shows it and hides the app's own menu: c/menu
 * itself is as it is in an org. Choosing a screen closes it again, and so do New season and Copy this
 * season, whose form is in the screen's place.
 */
const CHEVRON =
  '<svg class="menu-row-chevron" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4"></path></svg>';
/** Closed, it still says what an entry in it would have: page.css shows each only while one does. */
const MARKS = [
  ["needed", "Needs a look"],
  ["changed", "Changed since"]
]
  .map(
    ([kind = "", words = ""]) =>
      `<span class="menu-row-mark menu-row-mark_${kind}"><span class="slds-assistive-text">${words}</span></span>`
  )
  .join("");

const CHOICES =
  'c-menu [data-screen], c-menu [data-door], [data-id="new-season"], [data-id="copy-season"]';

export function menuInARow(page: Document): void {
  const row = page.createElement("button");
  row.type = "button";
  row.className = "menu-row";
  row.innerHTML = `<span>Menu</span>${MARKS}${CHEVRON}`;
  const open = (is: boolean): void => {
    row.setAttribute("aria-expanded", String(is));
  };
  open(false);
  row.addEventListener("click", () => {
    open(row.getAttribute("aria-expanded") !== "true");
  });
  page.addEventListener("click", (event) => {
    const chosen = event
      .composedPath()
      .some((one) => one instanceof Element && one.matches(CHOICES));
    if (chosen) {
      open(false);
    }
  });
  page.getElementById("opening")?.before(row);
}
