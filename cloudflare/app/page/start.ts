/** Opens the app: the camp's records behind the door, then c/app exactly as the tab draws it. */
import { createElement } from "lwc";
import App from "c/app";
import { answerWith } from "../door/calls.ts";
import { doorOver } from "../door/door.ts";
import { campInThisTab } from "../door/camp.ts";
import { showToasts } from "./toast.ts";
import { dragByTouch } from "./touch-drag.ts";

const camp = campInThisTab("camp.json", sessionStorage);
answerWith(doorOver(camp));
dragByTouch(document);
showToasts(document);

// The camp first: without it no screen has anything to show, and none has a way to ask again.
camp.setup().then(
  () => {
    document.body.append(createElement("c-app", { is: App }));
    document.getElementById("opening")?.remove();
  },
  () => {
    const words = document.querySelector("#opening [role=status]");
    if (words !== null) {
      words.textContent =
        "Your camp didn't open. Check your connection, then reload.";
    }
  }
);
