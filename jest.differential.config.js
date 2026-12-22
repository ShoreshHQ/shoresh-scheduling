// The engine differential and benchmark (rulebook/differential/README.md): the JavaScript engine
// against the Rust engine's WebAssembly, which must be built first. Not part of the default run
// (jest.config.js ignores rulebook/differential/), since that job has no Rust; CI's "Core engine
// as WebAssembly" job runs it after building the .wasm.
const base = require("./jest.config");

module.exports = {
  ...base,
  roots: ["<rootDir>/rulebook/differential"],
  testPathIgnorePatterns: ["/node_modules/"],
  collectCoverageFrom: [],
  coverageThreshold: undefined,
  // The full run builds thousands of camps in one test.
  testTimeout: 60 * 60 * 1000
};
