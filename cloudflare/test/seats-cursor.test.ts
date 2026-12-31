/** Where the cursor goes after a change, once what was drawn has drawn itself (app/seats/cursor.ts). */
import assert from "node:assert/strict";
import { it } from "node:test";
import { placeCursor, type Room } from "../app/seats/cursor.ts";

interface Fake {
  disabled?: boolean;
  focused: number;
  focus: () => void;
}
const fake = (disabled = false): Fake => {
  const one: Fake = { disabled, focused: 0, focus: () => (one.focused += 1) };
  return one;
};
const roomOf = (
  there: Readonly<Record<string, Fake>>,
  at: Fake | null = null
): Room => ({
  querySelector: (selector) => (there[selector] ?? null) as never,
  activeElement: at as never
});

it("WCAG 2.4.3: puts the cursor on the first place that is there, when it was lost", () => {
  const green = fake();
  const build = fake();
  assert.equal(
    placeCursor(roomOf({ green, build }), ["gone", "green", "build"]),
    true
  );
  assert.deepEqual([green.focused, build.focused], [1, 0]);
});

it("keeps the cursor where the person has put it, and puts it again where it already is", () => {
  const green = fake();
  const elsewhere = fake();
  assert.equal(
    placeCursor(roomOf({ green }, elsewhere), ["green"]),
    false,
    "moved from elsewhere"
  );
  assert.equal(green.focused, 0);
  assert.equal(placeCursor(roomOf({ green }, green), ["green"]), true);
});

it("goes to the next place when the first is off, and nowhere when there is none", () => {
  const off = fake(true);
  const build = fake();
  assert.equal(placeCursor(roomOf({ off, build }), ["off", "build"]), true);
  assert.deepEqual([off.focused, build.focused], [0, 1]);
  assert.equal(placeCursor(roomOf({}), ["none"]), false);
});
