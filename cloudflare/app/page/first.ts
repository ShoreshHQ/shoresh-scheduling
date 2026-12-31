/** What the first page, where a camp is chosen, does for the camps this tab keeps (door/shared/tab.ts). */
import { tidiesUp } from "../door/shared/shelf.ts";
import { holdAll, isDayOver } from "../door/shared/tab.ts";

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
