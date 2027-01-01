/**
 * Puts the app on the page: the camp's records behind the door, then c/app exactly as the tab draws
 * it. The pages that open it (start.ts, the preview's; camp-start.ts, a camp's own site) say which
 * shelf holds the camp and how it is kept.
 */
import { createElement } from "lwc";
import App from "c/app";
import { reasonOf } from "c/errors";
import { answerWith } from "../door/shared/calls.ts";
import { doorOver } from "../door/door.ts";
import { hereIn } from "../door/shared/here.ts";
import { rootsSeats } from "../door/seat-counts.ts";
import { core } from "../core/core.ts";
import { withLinkedGiven } from "../core/linked-given.ts";
import { buildsFrom } from "../core/request.ts";
import { campInThisTab, type CampInTab } from "../door/shared/camp.ts";
import { isSaid, type HowLost, type Keeping } from "../door/shared/kept.ts";
import { NewerCamp, TooSlow, type Shelf } from "../door/shared/shelf.ts";
import { menuInARow } from "./menu-row.ts";
import { placeKeyboardOnRoots } from "./ready.ts";
import { CAMP_NOT_OPENED, sayItDidntOpen } from "./opening-words.ts";
import { rootsSeatsFrom } from "./roots-seats.ts";
import { leaveOutWhatIsntSo } from "./settings.ts";
import { showToasts } from "./toast.ts";
import { dragByTouch } from "./touch-drag.ts";

export const WONT_KEEP = "This browser won't keep your changes after a reload.";

/** Said as the screens say their own news; it stays until it is closed. */
export const say = (title: string): void => {
  document.dispatchEvent(
    new CustomEvent("lightning__showtoast", {
      detail: { title, message: "", variant: "error" }
    })
  );
};

/** How a camp that opened was found. */
export interface Found {
  readonly howLost: HowLost | null;
  readonly isForgetful: boolean;
}

/** Why it didn't open, when the reason is one a page knows of its own camp. */
function whyNot(
  error: unknown,
  camp: CampInTab | undefined,
  shelf: Shelf | undefined,
  keeping: Keeping
): string | undefined {
  if (error instanceof NewerCamp) {
    return "It was saved by a newer Shoresh. Reload to open it.";
  }
  if (error instanceof TooSlow) {
    return "This browser took too long.";
  }
  // A camp of its own answers nothing rather than start again (kept.ts), so it isn't the connection.
  if (keeping.kind === "own") {
    // No shelf: the camp's own site said why it wouldn't give the camp (web-shelf.ts).
    if (camp?.howLost === "unread" || (shelf === undefined && isSaid(error))) {
      return reasonOf(error);
    }
    if (shelf?.isForgetful === true) {
      return WONT_KEEP;
    }
  }
  return undefined;
}

/**
 * Opens the camp that `shelving` holds and draws the app over it. When it can't, the page says why
 * and this never answers.
 */
export function openApp(
  keeping: Keeping,
  shelving: Promise<Shelf>
): Promise<Found> {
  // Shown as it was left: another page may have changed or ended the camp since.
  addEventListener("pageshow", ({ persisted }) => {
    if (persisted) {
      location.reload();
    }
  });
  // The core's file and its worker's script start coming now, beside the camp's own small file: the first
  // screen (Roots asks the engine about seats at once) and a person's first save find them on the way
  // instead of starting the download then, which on a slow line would count against the save's time.
  core.warm();
  let shelf: Shelf | undefined;
  let camp: CampInTab | undefined;
  // Said to the page's own small script (opening.ts): the app's file came and runs.
  document.documentElement.dataset["app"] = "started";
  const opening = shelving.then(async (kept) => {
    shelf = kept;
    camp = campInThisTab(keeping, shelf, core.forSaves);
    answerWith(withLinkedGiven(doorOver(camp), core.forSaves));
    // Only once the door says what it answers.
    leaveOutWhatIsntSo(document);
    const here = hereIn(camp);
    buildsFrom(here.opened);
    const its = camp;
    // As the door's own reads are: on the camp as it is, and again on a newer one.
    rootsSeatsFrom((season) =>
      its.whole(async () => rootsSeats(here, await here.setup(season)), true)
    );
    // The camp first: without it no screen has anything to show, and none has a way to ask again.
    await camp.seasons();
    return { howLost: camp.howLost, isForgetful: shelf.isForgetful };
  });
  dragByTouch(document);
  showToasts(document);
  // Back on this page, from another tab or window: someone else may have saved meanwhile.
  let looking: Promise<void> | null = null;
  const look = (): void => {
    if (document.visibilityState !== "visible") {
      return;
    }
    looking ??= (shelf?.look?.() ?? Promise.resolve(false))
      .then((isNewer) =>
        isNewer ? camp?.whole(() => Promise.resolve()) : undefined
      )
      // Whatever is done next says why the camp can't be read.
      .catch(() => undefined)
      .finally(() => {
        looking = null;
      });
  };
  addEventListener("focus", look);
  document.addEventListener("visibilitychange", look);
  return new Promise((drawn) => {
    opening.then(
      (found) => {
        menuInARow(document);
        document.getElementById("opening-bar")?.remove();
        document
          .getElementById("opening")
          ?.replaceWith(createElement("c-app", { is: App }));
        placeKeyboardOnRoots(document);
        drawn(found);
      },
      (error: unknown) => {
        // What the tab keeps is still there, so Reload may well open it.
        sayItDidntOpen(CAMP_NOT_OPENED, whyNot(error, camp, shelf, keeping));
      }
    );
  });
}
