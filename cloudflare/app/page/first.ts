/** What the first page, where a camp is chosen, does for the camps this tab keeps (door/tab.ts). */
import { holdAll, tidiesUp } from "../door/shelf.ts";
import { comesBack, isDayOverSaid, staysHere } from "../door/tab.ts";

comesBack();
staysHere();
holdAll();
tidiesUp();

const heading = document.querySelector<HTMLElement>("h1");
if (heading !== null && isDayOverSaid()) {
  const why = document.createElement("p");
  why.id = "day-over";
  why.textContent = "The preview starts over after a day.";
  heading.after(why);
  // Read out with the heading, which has the cursor.
  heading.setAttribute("aria-describedby", why.id);
  heading.tabIndex = -1;
  heading.focus();
}
