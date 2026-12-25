/** Opens the app: the camp's records behind the door, then c/app exactly as the tab draws it. */
import { createElement } from "lwc";
import App from "c/app";
import { rememberPlace } from "c/place";
import { answerWith } from "../door/calls.ts";
import { doorOver } from "../door/door.ts";
import { hereIn } from "../door/here.ts";
import { core } from "../core/core.ts";
import { buildsFrom } from "../core/request.ts";
import { campInThisTab } from "../door/camp.ts";
import { ASSETS } from "./assets.ts";
import { menuInARow } from "./menu-row.ts";
import { placeKeyboardOnRoots } from "./ready.ts";
import { sayItDidntOpen } from "./opening-words.ts";
import { leaveOutWhatIsntSo } from "./settings.ts";
import { showToasts } from "./toast.ts";
import { dragByTouch } from "./touch-drag.ts";

// Which camp is on the page it opens from, so each has an address of its own (build.ts).
const { camp: key = "" } = document.documentElement.dataset;
// A reload stays on its screen; another camp opened in the same tab starts on Roots.
if (sessionStorage.getItem("app-camp") !== key) {
  rememberPlace(null);
  try {
    sessionStorage.setItem("app-camp", key);
  } catch {
    // A tab that keeps nothing starts each reload on Roots.
  }
}
const LOST = {
  title:
    "Your changes in this tab couldn't be read, so this camp is back to how it started.",
  message: "",
  variant: "error"
};
const camp = campInThisTab(
  `${ASSETS}camps/${key}.json`,
  sessionStorage,
  core.forSaves,
  // What the tab keeps it by is the same through every version of this page (assets.ts).
  `../camps/${key}.json`
);
// The core's file and its worker's script start coming now, beside the camp's own small file: the first
// screen (Roots asks the engine about seats at once) and a person's first save find them on the way
// instead of starting the download then, which on a slow phone line would count against the save's time.
core.warm();
answerWith(doorOver(camp));
buildsFrom(hereIn(camp).opened);
dragByTouch(document);
showToasts(document);
leaveOutWhatIsntSo(document);

// The camp first: without it no screen has anything to show, and none has a way to ask again.
camp.seasons().then(
  () => {
    menuInARow(document);
    document
      .getElementById("opening")
      ?.replaceWith(createElement("c-app", { is: App }));
    placeKeyboardOnRoots(document);
    if (camp.isLost) {
      // Said as the screens say their own news; it stays until it is closed.
      document.dispatchEvent(
        new CustomEvent("lightning__showtoast", { detail: LOST })
      );
    }
  },
  () => {
    sayItDidntOpen("Your camp didn't open");
  }
);
