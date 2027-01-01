/**
 * A script of its own, small and first: the app's script and styles may hang, and the browser says
 * nothing about it. It fills the bar as the files arrive, says so when nothing has come for a while,
 * and says the app didn't open only once a file has failed.
 */
import {
  came,
  heard,
  isOpening,
  NOT_OPENED,
  sayItDidntOpen,
  saySlow,
  waitWithoutReload
} from "./opening-words.ts";

/** How long with nothing arriving before the page says the connection is slow. */
const QUIET = 15_000;

/** The app never started, though the browser has done with every file: one of them failed. */
const failedIfNotStarted = (): void => {
  if (isOpening() && document.documentElement.dataset["app"] !== "started") {
    sayItDidntOpen(NOT_OPENED);
  }
};

/** A bar that moves claims no amount: there until the first thing arrives. */
function showWaiting(): void {
  const bar = document.querySelector('#opening-bar [data-part="waiting"]');
  if (bar === null || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }
  bar.setAttribute("width", "25%");
  // Script, not the page's own markup: an SVG animation waits for every file, and these are the files.
  bar.animate([{ x: "-25%" }, { x: "100%" }], {
    duration: 1600,
    iterations: Infinity
  });
}

/** An opening done sooner than this shows no outline, so it doesn't flash. */
const OUTLINE_AFTER = 300;

if (isOpening()) {
  waitWithoutReload();
  showWaiting();
  setTimeout(
    () => {
      document
        .querySelector('#opening [data-part="outline"]')
        ?.removeAttribute("opacity");
    },
    Math.max(0, OUTLINE_AFTER - performance.now())
  );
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
