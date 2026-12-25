/** Opens the app: the camp's records behind the door, then c/app exactly as the tab draws it. */
import { createElement } from "lwc";
import App from "c/app";
import { answerWith } from "../door/calls.ts";
import { doorOver } from "../door/door.ts";
import { campInThisTab } from "../door/camp.ts";
import { dragByTouch } from "./touch-drag.ts";

answerWith(doorOver(campInThisTab("camp.json", sessionStorage)));
if (!location.search.includes("NOTOUCH")) dragByTouch(document);
const app = createElement("c-app", { is: App });
document.body.append(app);
document.getElementById("opening")?.remove();
