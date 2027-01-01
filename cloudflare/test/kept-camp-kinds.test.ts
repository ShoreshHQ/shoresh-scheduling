/** The camp's object refuses a kind of row it doesn't know, so its list must be the app's own. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { KEPT_KINDS } from "../../screens/records/kept-camp.ts";
// First: it says where the app's `c/` names are.
import "./app-doors.ts";

const { KINDS } = await import("../app/door/shared/kept-kinds.ts");

it("knows every kind of row the app keeps, and no other", () => {
  assert.deepEqual([...KEPT_KINDS], Object.keys(KINDS));
});
