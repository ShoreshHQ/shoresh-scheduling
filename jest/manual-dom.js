// Synthetic shadow watches every lwc:dom="manual" element (the week editor's live line) through
// one MutationObserver kept for the whole test file, and jsdom's observer holds each node it
// watches strongly (a browser holds them weakly), so each page with such an element stayed in
// memory to the end of the file: campSetup.test.js kept about 22 MB a test and ran out at 4 GB
// (2026-12-31, measured with forced collection). That observer is noted here and lets go after each
// test (jest/manual-dom-release.js); it watches again whatever the next page marks. Loaded before
// LWC, which keeps its own copy of observe as it loads. Tests only, like jest/slot-change.js.
// jsdom's disconnect never empties its node list, so this reaches in and does: it stops every
// test file, saying so, if jsdom changes.
const { observe } = MutationObserver.prototype;
const holding = new Set();

MutationObserver.prototype.observe = function (target, options) {
  if (target.$domManual$) {
    holding.add(this);
  }
  return observe.call(this, target, options);
};

globalThis.releaseManualDom = () => {
  holding.forEach((observer) => {
    const impl =
      observer[
        Object.getOwnPropertySymbols(observer).find(
          (symbol) => symbol.description === "impl"
        )
      ];
    if (!impl || !Array.isArray(impl._nodeList)) {
      throw new Error(
        "jest/manual-dom.js: jsdom's MutationObserver no longer holds a node list; check this file."
      );
    }
    observer.disconnect();
    impl._nodeList.length = 0;
  });
  holding.clear();
};
