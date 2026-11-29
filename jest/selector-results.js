// nwsapi (jsdom's selector engine) keeps, for each selector, the last element it was matched
// from and the elements it found. With room for 10000 selectors (jest/selector-cache.js), those
// kept a whole detached page alive for each old test (review 2026-11-29). Each test starts with
// none kept; the compiled selectors stay, so selector-cache.js's speed-up for axe stays. Tests only.
// It reaches into jsdom and nwsapi, so it stops every test file, saying so, if they change.
const implSymbol = Object.getOwnPropertySymbols(document).find(
  (symbol) => symbol.description === "impl"
);
const impl = implSymbol && document[implSymbol];
const engines = impl
  ? ["_nwsapi", "_nwsapiDontThrow"].map((key) => impl[key]).filter(Boolean)
  : [];
if (
  !engines.length ||
  engines.some(
    (engine) =>
      !engine.selectResolvers ||
      typeof engine.selectResolvers.clear !== "function"
  )
) {
  throw new Error(
    "jest/selector-results.js: jsdom's document no longer holds nwsapi engines with selectResolvers; check this file."
  );
}

afterEach(() => {
  // jsdom may make the plain engine on first use; clear whichever exist now.
  for (const key of ["_nwsapi", "_nwsapiDontThrow"]) {
    const engine = impl[key];
    if (engine && engine.selectResolvers) engine.selectResolvers.clear();
  }
});
