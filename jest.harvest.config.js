// The rulebook's harvest (rulebook/README.md): the engine's own tests, run with c/engine and
// c/terms replaced by stand-ins that write down each test's first week. Not run by CI.
const base = require("./jest.config");

module.exports = {
  ...base,
  moduleNameMapper: {
    "^c/engine$": "<rootDir>/rulebook/harvest/engineSpy.js",
    "^c/terms$": "<rootDir>/rulebook/harvest/termsSpy.js",
    ...base.moduleNameMapper
  }
};
