/**
 * A script of its own, small and first: the app's script and styles may hang, and the browser says
 * nothing about it. It fills the bar as the files arrive, says so when nothing has come for a while,
 * and says the app didn't open only once a file has failed.
 */
import {
  came,
  heard,
  isOpening,
  sayItDidntOpen,
  saySlow,
  waitWithoutReload
} from "./opening-words.ts";

/** How long with nothing arriving before the page says the connection is slow. */
const QUIET = 15_000;

/** The app never started, though the browser has done with every file: one of them failed. */
const failedIfNotStarted = (): void => {
  if (isOpening() && document.documentElement.dataset["app"] !== "started") {
    sayItDidntOpen("Shoresh didn't open");
  }
};

/** A bar that moves claims no amount: there until the first thing arrives. */
function showWaiting(): void {
  const bar = document.querySelector('#opening [data-part="waiting"]');
  if (bar === null || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }
  const move = document.createElementNS(
    "http://www.w3.org/2000/svg",
    "animate"
  );
  for (const [name, value] of Object.entries({
    attributeName: "x",
    values: "-25%;100%",
    dur: "1.6s",
    repeatCount: "indefinite"
  })) {
    move.setAttribute(name, value);
  }
  bar.setAttribute("width", "25%");
  bar.append(move);
}

if (isOpening()) {
  waitWithoutReload();
  showWaiting();
  heard();
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
      const { pathname } = new URL(entry.name);
      // A file that was refused is no piece of the opening.
      if (entry.responseStatus >= 400) {
        continue;
      }
      if (pathname.endsWith("/app.js")) {
        came("app");
      } else if (pathname.endsWith("/app.css")) {
        came("styles");
      } else if (/\/camps\/[^/]+\.json$/.test(pathname)) {
        came("camp");
      } else {
        heard();
      }
    }
  }).observe({ type: "resource", buffered: true });
  const looking = setInterval(() => {
    const at = document.getElementById("opening");
    if (!isOpening()) {
      clearInterval(looking);
    } else if (Date.now() - Number(at?.dataset["heard"]) >= QUIET) {
      saySlow();
    }
  }, 1000);
  if (document.readyState === "complete") {
    failedIfNotStarted();
  } else {
    addEventListener("load", failedIfNotStarted);
  }
}
