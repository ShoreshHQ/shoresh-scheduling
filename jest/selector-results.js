// nwsapi (jsdom's selector engine) keeps, for each selector, the last element it was matched
// from and the elements it found. With room for 10000 selectors (jest/selector-cache.js), those
// kept a whole detached page alive for each old test (review 2026-11-29). Each test starts with
// none kept; the compiled selectors stay, so selector-cache.js's speed-up for axe stays. Tests only.
const implSymbol = Object.getOwnPropertySymbols(document).find(
  (symbol) => symbol.description === "impl"
);

afterEach(() => {
  const impl = implSymbol && document[implSymbol];
  for (const key of ["_nwsapi", "_nwsapiDontThrow"]) {
    const engine = impl && impl[key];
    if (engine && engine.selectResolvers) engine.selectResolvers.clear();
  }
});
