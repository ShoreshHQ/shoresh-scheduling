/** Opens the app: the camp's records behind the door, then c/app exactly as the tab draws it. */
import { createElement } from "lwc";
import App from "c/app";
import { rememberPlace } from "c/place";
import { answerWith } from "../door/calls.ts";
import { doorOver } from "../door/door.ts";
import { hereIn } from "../door/here.ts";
import { askForSave } from "../../page/core-in-background.ts";
import { core } from "../core/core.ts";
import { buildsFrom } from "../core/request.ts";
import { campInThisTab } from "../door/camp.ts";
import { menuInARow } from "./menu-row.ts";
import { sayItDidntOpen } from "./opening-words.ts";
import { leaveOutWhatIsntSo } from "./settings.ts";
import { showToasts } from "./toast.ts";
import { dragByTouch } from "./touch-drag.ts";

// Which camp is on the page it opens from, so each has an address of its own (build.ts).
const { camp: key = "" } = document.documentElement.dataset;
// A reload stays on its screen; another camp opened in the same tab starts on Roots.
if (sessionStorage.getItem("app-camp") !== key) {
  rememberPlace(null);
  sessionStorage.setItem("app-camp", key);
}
const camp = campInThisTab(`../camps/${key}.json`, sessionStorage, (request) =>
  askForSave(core, request)
);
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
