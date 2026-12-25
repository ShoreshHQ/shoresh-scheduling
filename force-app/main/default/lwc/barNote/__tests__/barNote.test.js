/** A message in the bar: cut to its place, whole on hover and focus, its button never cut. */
import { createElement } from "lwc";
import BarNoteFixture from "c/barNoteFixture";
import { flush } from "test-support/flush";

const SAID = "Bunk 3 · Monday · Period 2 is locked.";

/** One with these words, in a place too narrow for them or not (jest draws no layout). */
async function render({ cut }) {
  jest
    .spyOn(HTMLElement.prototype, "scrollWidth", "get")
    .mockReturnValue(cut ? 200 : 100);
  jest.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
  const page = createElement("c-bar-note-fixture", { is: BarNoteFixture });
  page.words = SAID;
  document.body.appendChild(page);
  await flush();
  return page.shadowRoot.querySelector("c-bar-note");
}
const part = (element, id) =>
  element.shadowRoot.querySelector(`[data-id="${id}"]`);

describe("c-bar-note", () => {
  afterEach(() => {
    document.body.replaceChildren();
    jest.restoreAllMocks();
  });

  it("words that fit are no stop for the keyboard and show nothing more", async () => {
    const element = await render({ cut: false });
    expect(part(element, "words").tabIndex).toBe(-1);
    part(element, "words").dispatchEvent(new CustomEvent("mouseenter"));
    await flush();
    expect(part(element, "whole")).toBeNull();
  });

  it.each(["mouseenter", "focus"])(
    "cut words show whole on %s, without the button's",
    async (how) => {
      const element = await render({ cut: true });
      expect(part(element, "words").tabIndex).toBe(0);
      part(element, "words").dispatchEvent(new CustomEvent(how));
      await flush();
      expect(part(element, "whole").textContent).toBe(SAID);
      expect(element.textContent).toContain("Undo");
    }
  );

  it("Escape puts the whole words away, and nothing else on the page hears it", async () => {
    const element = await render({ cut: true });
    part(element, "words").dispatchEvent(new CustomEvent("focus"));
    await flush();
    const heard = jest.fn();
    document.body.addEventListener("keydown", heard);
    const escape = () =>
      part(element, "words").dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          composed: true
        })
      );
    escape();
    await flush();
    expect(part(element, "whole")).toBeNull();
    expect(heard).not.toHaveBeenCalled();
    escape();
    expect(heard).toHaveBeenCalledTimes(1);
    document.body.removeEventListener("keydown", heard);
  });

  it("goes when the pointer leaves", async () => {
    const element = await render({ cut: true });
    part(element, "words").dispatchEvent(new CustomEvent("mouseenter"));
    await flush();
    element.dispatchEvent(new CustomEvent("mouseleave"));
    await flush();
    expect(part(element, "whole")).toBeNull();
  });

  it("is accessible, cut and shown whole", async () => {
    const element = await render({ cut: true });
    part(element, "words").dispatchEvent(new CustomEvent("focus"));
    await flush();
    await expect(element).toBeAccessible();
  });
});
