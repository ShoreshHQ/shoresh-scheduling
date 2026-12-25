/** Opens the app: the camp's records behind the door, then c/app exactly as the tab draws it. */
import { createElement } from "lwc";
import App from "c/app";
import { answerWith } from "../door/calls.ts";
import { doorOver } from "../door/door.ts";
import { hereIn } from "../door/here.ts";
import { buildsFrom } from "../core/request.ts";
import { campInThisTab } from "../door/camp.ts";
import { menuInARow } from "./menu-row.ts";
import { sayItDidntOpen } from "./opening-words.ts";
import { leaveOutWhatIsntSo } from "./settings.ts";
import { showToasts } from "./toast.ts";
import { dragByTouch } from "./touch-drag.ts";

const camp = campInThisTab("camp.json", sessionStorage);
answerWith(doorOver(camp));
buildsFrom(hereIn(camp).opened);
dragByTouch(document);
showToasts(document);
leaveOutWhatIsntSo(document);

// The camp first: without it no screen has anything to show, and none has a way to ask again.
camp.setup().then(
  () => {
    menuInARow(document);
    document.body.append(createElement("c-app", { is: App }));
    document.getElementById("opening")?.remove();
  },
  () => {
    sayItDidntOpen("Your camp didn't open");
  }
);
