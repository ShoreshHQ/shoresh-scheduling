/** Opens the app: the camp's records behind the door, then c/app exactly as the tab draws it. */
import { createElement } from "lwc";
import App from "c/app";
import { rememberPlace } from "c/place";
import { answerWith } from "../door/shared/calls.ts";
import { doorOver } from "../door/door.ts";
import { hereIn } from "../door/shared/here.ts";
import { rootsSeats } from "../door/seat-counts.ts";
import { core } from "../core/core.ts";
import { withLinkedGiven } from "../core/linked-given.ts";
import { buildsFrom } from "../core/request.ts";
import { campInThisTab } from "../door/shared/camp.ts";
import {
  NewerCamp,
  openShelf,
  tidiesUp,
  TooSlow
} from "../door/shared/shelf.ts";
import {
  endDay,
  forItsDay,
  holdAll,
  nameOf,
  toFirst
} from "../door/shared/tab.ts";
import { ASSETS } from "./assets.ts";
import { menuInARow } from "./menu-row.ts";
import { placeKeyboardOnRoots } from "./ready.ts";
import { sayItDidntOpen } from "./opening-words.ts";
import { rootsSeatsFrom } from "./roots-seats.ts";
import { leaveOutWhatIsntSo } from "./settings.ts";
import { showToasts } from "./toast.ts";
import { dragByTouch } from "./touch-drag.ts";

// Which camp is on the page it opens from, so each has an address of its own (build.ts).
const { camp: key = "" } = document.documentElement.dataset;
// A reload stays on its screen; another camp opened in the same tab starts on Roots.
try {
  if (sessionStorage.getItem("app-camp") !== key) {
    rememberPlace(null);
    sessionStorage.setItem("app-camp", key);
  }
} catch {
  // A tab that keeps nothing starts each reload on Roots.
}
/** Said as the screens say their own news; it stays until it is closed. */
const say = (title: string): void => {
  document.dispatchEvent(
    new CustomEvent("lightning__showtoast", {
      detail: { title, message: "", variant: "error" }
    })
  );
};
const name = nameOf(key);
/** Nothing here goes on once the page is on its way to the first one. */
const leaves = (): Promise<never> => {
  toFirst();
  return new Promise(() => undefined);
};
// Shown as it was left: another page may have changed or ended the camp since.
addEventListener("pageshow", ({ persisted }) => {
  if (persisted) {
    location.reload();
  }
});
// The core's file and its worker's script start coming now, beside the camp's own small file: the first
// screen (Roots asks the engine about seats at once) and a person's first save find them on the way
// instead of starting the download then, which on a slow phone line would count against the save's time.
core.warm();
const opened = endDay().includes(name) ? leaves() : openShelf(name);
holdAll();
const opening = opened.then(async (kept) => {
  const shelf = forItsDay(kept, () => {
    void leaves();
  });
  const camp = campInThisTab(
    { kind: "preview", file: `${ASSETS}camps/${key}.json` },
    shelf,
    core.forSaves
  );
  answerWith(withLinkedGiven(doorOver(camp), core.forSaves));
  // Only once the door says what it answers.
  leaveOutWhatIsntSo(document);
  const here = hereIn(camp);
  buildsFrom(here.opened);
  rootsSeatsFrom(async (season) => rootsSeats(here, await here.setup(season)));
  // The camp first: without it no screen has anything to show, and none has a way to ask again.
  await camp.seasons();
  tidiesUp();
  return { howLost: camp.howLost, isForgetful: shelf.isForgetful };
});
dragByTouch(document);
showToasts(document);

opening.then(
  ({ howLost, isForgetful }) => {
    menuInARow(document);
    document
      .getElementById("opening")
      ?.replaceWith(createElement("c-app", { is: App }));
    placeKeyboardOnRoots(document);
    if (howLost === "updated") {
      say("This camp was updated, so it's back to how it started.");
    } else if (howLost === "unread") {
      say(
        "Your changes in this tab couldn't be read, so this camp is back to how it started."
      );
    }
    if (isForgetful) {
      say("This browser won't keep your changes after a reload.");
    }
  },
  (error: unknown) => {
    // What the tab keeps is still there, so Reload may well open it.
    sayItDidntOpen(
      "Your camp didn't open",
      error instanceof NewerCamp
        ? "It was saved by a newer Shoresh. Reload to open it."
        : error instanceof TooSlow
          ? "This browser took too long."
          : undefined
    );
  }
);
