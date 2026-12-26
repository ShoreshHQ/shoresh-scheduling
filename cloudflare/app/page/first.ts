/** What the first page, where a camp is chosen, does for the camps this tab keeps (door/tab.ts). */
import { tidiesUp } from "../door/shelf.ts";
import { holdAll, isDayOver } from "../door/tab.ts";

const isToSay = isDayOver();
holdAll();
tidiesUp();

// The page already says "The preview starts over after a day." to everyone (build.ts), once. A
// visitor whose day is up lands here too, and has it read out with the heading, which has the cursor.
const heading = document.querySelector<HTMLElement>("h1");
if (heading !== null && isToSay) {
  document.body.dataset["dayOver"] = "";
  heading.setAttribute("aria-describedby", "starts-over");
  heading.tabIndex = -1;
  heading.focus();
}
