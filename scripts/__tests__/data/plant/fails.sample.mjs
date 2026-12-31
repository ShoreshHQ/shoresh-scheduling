// A sample for plant.test.js: one test failing with its own message, one with node's bare assert,
// and one cancelled by a broken hook. Not a test of anything.
import assert from "node:assert";
import { describe, it, before } from "node:test";

it("says its own words", () => assert.equal(1, 2, "covered at 1440"));
it("bare assert", () => {
  const shown = "";
  assert.ok(shown === "covered at 1440");
});
describe("after a broken hook", () => {
  before(() => {
    throw new Error("hook broke");
  });
  it("never runs: covered at 1440", () => {});
});
