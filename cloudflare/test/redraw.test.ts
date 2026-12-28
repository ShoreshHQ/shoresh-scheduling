/** A place drawn again (`page/redraw.ts`): what stays is the same element, and what goes is gone. */
import assert from "node:assert/strict";
import { beforeEach, it } from "node:test";
import { redraw, type Held, type Part } from "../page/redraw.ts";
import { pageOf } from "./seats-open-run.ts";

let at: HTMLElement;
beforeEach(() => {
  Object.assign(globalThis, { document: pageOf() });
  at = document.createElement("div");
});
const row = (key: string, ...holds: Held[]): Part => ({ is: "p", key, holds });
const html = (): string => at.innerHTML;
const elements = (): Element[] => [...at.children];

it("draws text as text, never as html", () => {
  redraw(at, [row("a", "<b>x</b>"), "& <i>"]);
  assert.equal(html(), "<p>&lt;b&gt;x&lt;/b&gt;</p>&amp; &lt;i&gt;");
});

it("keeps an element by its key when others come, go and change places", () => {
  const rows = (keys: string): Part[] =>
    Array.from(keys, (key) => row(key, key));
  redraw(at, rows("abcd"));
  const first = new Map(elements().map((one) => [one.textContent, one]));
  for (const keys of ["bcd", "dcba", "xaybz", "", "ab", "ba", "cabd"]) {
    const there = new Map(elements().map((one) => [one.textContent, one]));
    redraw(at, rows(keys));
    assert.equal(at.textContent, keys);
    elements().forEach((one) => {
      const was = there.get(one.textContent);
      assert.ok(was === undefined || was === one, keys);
    });
  }
  assert.notEqual(elements()[1], first.get("a"));
});

it("moves nothing that stays where it was, so the cursor stays on it", () => {
  redraw(at, [row("a"), row("b"), row("c")]);
  const moved: Node[] = [];
  const insert = at.insertBefore.bind(at);
  at.insertBefore = (node, before) => {
    moved.push(node);
    return insert(node, before);
  };
  redraw(at, [row("b"), row("c"), row("d")]);
  assert.deepEqual(moved, [elements()[2]]);
});

it("changes and takes off attributes, and gives a component only what changed", () => {
  const given: unknown[] = [];
  const part = (
    attributes: Record<string, string | null>,
    name: string
  ): Part => ({
    is: () =>
      Object.defineProperty(document.createElement("c-one"), "name", {
        set: (value) => given.push(value)
      }),
    attributes,
    has: { name }
  });
  redraw(at, [part({ class: "x", disabled: "" }, "Ada")]);
  redraw(at, [part({ class: "y", disabled: null }, "Ada")]);
  assert.equal(html(), '<c-one class="y"></c-one>');
  redraw(at, [part({}, "Bea")]);
  assert.equal(html(), "<c-one></c-one>");
  assert.deepEqual(given, ["Ada", "Bea"]);
});

it("a component has all it is given before it is on the page, where it draws itself at once", () => {
  const steps: string[] = [];
  const one = document.createElement("c-one");
  Object.defineProperty(one, "name", {
    set: () => steps.push(one.parentNode === null ? "given" : "given late")
  });
  redraw(at, [{ is: "p", holds: [{ is: () => one, has: { name: "Ada" } }] }]);
  assert.deepEqual(steps, ["given"]);
});

it("a press does what the last drawing says, once", () => {
  const did: string[] = [];
  const button = (does: string): Part => ({
    is: "button",
    on: { click: () => did.push(does) }
  });
  redraw(at, [button("first")]);
  redraw(at, [button("second")]);
  at.querySelector("button")?.click();
  assert.deepEqual(did, ["second"]);
});

it("something else in the same place is another element", () => {
  redraw(at, [null, { is: "span" }]);
  const [was] = elements();
  redraw(at, ["text", { is: "span" }]);
  assert.equal(elements()[0], was);
  redraw(at, [null, { is: "b" }]);
  assert.equal(html(), "<b></b>");
});
