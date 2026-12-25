/** What the first page, where a camp is chosen, does for the camps this tab keeps (door/tab.ts). */
import { tidiesUp } from "../door/shelf.ts";
import { holdAll, isDayOver, STARTS_OVER } from "../door/tab.ts";

const isToSay = isDayOver();
holdAll();
tidiesUp();

const heading = document.querySelector<HTMLElement>("h1");
if (heading !== null && isToSay) {
  const why = document.createElement("p");
  why.id = "day-over";
  why.textContent = STARTS_OVER;
  heading.after(why);
  // Read out with the heading, which has the cursor.
  heading.setAttribute("aria-describedby", why.id);
  heading.tabIndex = -1;
  heading.focus();
}
