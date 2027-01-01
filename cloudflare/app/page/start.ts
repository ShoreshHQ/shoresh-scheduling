/** Opens the preview's app: the camp chosen on the first page, kept in this tab for a day. */
import { rememberPlace } from "c/place";
import { openShelf, tidiesUp } from "../door/shared/shelf.ts";
import {
  endDay,
  forItsDay,
  holdAll,
  nameOf,
  toFirst
} from "../door/shared/tab.ts";
import { ASSETS } from "./assets.ts";
import { openApp, say, WONT_KEEP } from "./open-app.ts";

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
const name = nameOf(key);
/** Nothing here goes on once the page is on its way to the first one. */
const leaves = (): Promise<never> => {
  toFirst();
  return new Promise(() => undefined);
};
const opened = endDay().includes(name) ? leaves() : openShelf(name);
holdAll();
const shelving = opened.then((kept) =>
  forItsDay(kept, () => {
    void leaves();
  })
);

void openApp(
  { kind: "preview", file: `${ASSETS}camps/${key}.json` },
  shelving
).then(({ howLost, isForgetful }) => {
  tidiesUp();
  if (howLost === "updated") {
    say("This camp was updated, so it's back to how it started.");
  } else if (howLost === "unread") {
    say(
      "Your changes in this tab couldn't be read, so this camp is back to how it started."
    );
  }
  if (isForgetful) {
    say(WONT_KEEP);
  }
});
