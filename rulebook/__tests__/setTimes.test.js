/**
 * The set-time cases are what harvest/makeSetTimes.js makes: a shared clash example added or
 * changed (staticresources/RuleExamples.json, which today's Apex and screens pass) reaches the
 * Rust core too, and no case is edited by hand in the file. The cases themselves run in the Rust
 * runner and the WebAssembly check; today's Apex runs only the clash examples (register 175).
 */
const fs = require("fs");
const { FILE, made } = require("../harvest/makeSetTimes");

describe("the set-time cases", () => {
  it("are the ones made from their sources (npm run rulebook:setTimes)", () => {
    // Compared as records: the file is laid out by prettier.
    expect(JSON.parse(fs.readFileSync(FILE, "utf8"))).toEqual(
      JSON.parse(made())
    );
  });
});
