/**
 * A script of its own, small and first: the app's script and styles may hang, and the browser says
 * nothing about it. The longest they are waited for before the page says so.
 */
import { comesBack } from "../door/tab.ts";
import {
  isOpening,
  sayItDidntOpen,
  waitWithoutReload
} from "./opening-words.ts";

// The app asks too: this one is here sooner, or it alone is.
if (!comesBack()) {
  location.replace("../");
}
const LONGEST_WAIT = 15_000;

if (isOpening()) {
  waitWithoutReload();
  setTimeout(() => {
    if (isOpening()) {
      sayItDidntOpen("Shoresh didn't open");
    }
  }, LONGEST_WAIT);
}
