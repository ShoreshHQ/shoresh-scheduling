// Fails on purpose: jest/__tests__/page-elements.test.js runs it in a Jest of its own.
import { createElement } from "lwc";
import EmptyState from "c/emptyState";
import RailPopFixture from "c/railPopFixture";

const shown = () => {
  const page = createElement("c-empty-state", { is: EmptyState });
  page.title = "Nobody here";
  document.body.appendChild(page);
  return page;
};
const part = () => {
  const page = shown();
  page.dataset.id = "start";
  return page.shadowRoot.querySelector("*");
};

const inside = () => shown().shadowRoot.querySelector("p, svg, button");
const buttons = () => {
  const page = createElement("c-rail-pop-fixture", { is: RailPopFixture });
  document.body.appendChild(page);
  return page.shadowRoot.querySelectorAll("button");
};

it("a button, toBe", () => expect(buttons()[0]).toBe(buttons()[1]));
it("focus, toBe", () => {
  const [one, two] = ["before", "after"].map((id) =>
    [...buttons()].find((button) => button.dataset.id === id)
  );
  one.focus();
  expect(one.getRootNode().activeElement).toBe(two);
});
it("a button, toEqual", () => expect({ a: buttons()[0] }).toEqual({ a: 1 }));
it("inside, toBeNull", () => expect(inside()).toBeNull());
it("toBe", () => expect(part()).toBe(shown()));
it("not.toBe", () => {
  const one = part();
  expect(one).not.toBe(one);
});
it("toBe null", () => expect(null).toBe(shown()));
it("toEqual in a list", () => expect([part()]).toEqual([{ at: shown() }]));
it("toStrictEqual", () => expect({ a: shown() }).toStrictEqual({ a: null }));
it("toBeNull", () => expect(shown()).toBeNull());
it("toHaveLength", () => expect([shown()]).toHaveLength(2));
it("toHaveBeenCalledWith", () => {
  const heard = jest.fn();
  heard(shown());
  expect(heard).toHaveBeenCalledWith(part());
});
it("resolves", () => expect(Promise.resolve(shown())).resolves.toBe(part()));
it("words, as Jest says them", () => expect("one").toBe("two"));
it("passes", () => {
  const one = shown();
  expect(one).toBe(one);
  expect([one]).toEqual([one]);
  expect(one).not.toBeNull();
});
