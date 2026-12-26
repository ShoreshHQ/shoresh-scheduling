import { isUndoKey, keysOf, nothingFocused, takesTyping } from "c/undo";

const key = (name, more = {}) => ({ key: name, ...more });
const typed = (tag, type) => {
  const node = document.createElement(tag);
  if (type) node.type = type;
  return takesTyping(node);
};

it("Ctrl or Cmd with Z undoes; with Shift, or Y, redoes; never with Alt or alone", () => {
  const says = (event) =>
    ["undo", "redo"].filter((which) => isUndoKey(event, which));
  expect(says(key("z", { metaKey: true }))).toEqual(["undo"]);
  expect(says(key("z", { ctrlKey: true }))).toEqual(["undo"]);
  expect(says(key("Z", { metaKey: true, shiftKey: true }))).toEqual(["redo"]);
  expect(says(key("y", { ctrlKey: true }))).toEqual(["redo"]);
  expect(says(key("z"))).toEqual([]);
  expect(says(key("z", { metaKey: true, altKey: true }))).toEqual([]);
  expect(says(key("x", { metaKey: true }))).toEqual([]);
});

it("the keys are written as this computer writes them", () => {
  const nav = jest.spyOn(window.navigator, "platform", "get");
  nav.mockReturnValue("MacIntel");
  expect([keysOf("undo").hint, keysOf("redo").hint]).toEqual(["⌘Z", "⇧⌘Z"]);
  nav.mockReturnValue("Win32");
  expect([keysOf("undo").hint, keysOf("redo").hint]).toEqual([
    "Ctrl+Z",
    "Ctrl+Shift+Z"
  ]);
  nav.mockRestore();
});

it("a box typed in keeps its own Undo; a checkbox or a button has none", () => {
  expect([
    typed("input"),
    typed("input", "search"),
    typed("textarea"),
    typed("lightning-input")
  ]).toEqual([true, true, true, true]);
  expect([
    typed("input", "checkbox"),
    typed("button"),
    takesTyping(window)
  ]).toEqual([false, false, false]);
});

it("nothing is focused when the key comes from the page itself", () => {
  expect(nothingFocused({ target: document.body })).toBe(true);
  expect(nothingFocused({ target: window })).toBe(true);
  expect(nothingFocused({ target: document.createElement("button") })).toBe(
    false
  );
});
