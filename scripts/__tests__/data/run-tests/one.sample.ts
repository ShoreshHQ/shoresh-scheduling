// A sample for run-tests.test.js: node's runner, given a name that matches nothing, still passes
// this file's own entry. Not a test of anything.
import { test } from "node:test";

test("adds", () => {
  if (1 + 1 !== 2) throw new Error("no");
});
