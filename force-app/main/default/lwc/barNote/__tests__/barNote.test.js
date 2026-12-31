/** A message in the bar: cut to its place, whole on hover and focus, its button never cut. */
import { createElement } from "lwc";
import BarNoteFixture from "c/barNoteFixture";
import { flush } from "test-support/flush";

const SAID = "Locked: Bunk 3 · Monday · Period 2";

/** One with these words, in a place too narrow for them or not (jest draws no layout). */
async function render({
  cut,
  heard,
  heardAs = null,
  wholeAtFoot,
  withButton = true
}) {
  jest
    .spyOn(HTMLElement.prototype, "scrollWidth", "get")
    .mockImplementation(function () {
      const { host } = this.getRootNode();
      return cut && !(wholeAtFoot && host?.hasAttribute("data-foot"))
        ? 200
        : 100;
    });
  jest.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
  const page = createElement("c-bar-note-fixture", { is: BarNoteFixture });
  page.words = SAID;
  page.heardAs = heardAs;
  page.withButton = withButton;
  document.body.appendChild(page);
  if (heard) {
    page.shadowRoot.addEventListener("barnote", heard);
  }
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

  // WEEK-6.4 (a refusal is read without a hover)
  it.each([
    [
      "a problem cut on the bar goes to the window's foot, whole",
      "alert",
      true,
      false
    ],
    // A message with a button: Undo is decided on from its words (Greg, 2026-12-30).
    [
      "a message with a button, cut on the bar, goes to the window's foot, whole",
      null,
      true,
      true
    ],
    ["a message with no button stays on the bar, cut", null, false, false]
  ])("%s", async (_, heardAs, atFoot, withButton = true) => {
    const resized = [];
    global.ResizeObserver = class {
      constructor(measure) {
        this.measure = measure;
      }
      observe(on) {
        resized.push([on, this.measure]);
      }
      disconnect() {}
    };
    const element = await render({
      cut: true,
      heardAs,
      wholeAtFoot: true,
      withButton
    });
    delete global.ResizeObserver;
    expect(element.hasAttribute("data-foot")).toBe(atFoot);
    expect(part(element, "words").tabIndex).toBe(atFoot ? -1 : 0);
    // A wider screen (the side menu closed) has room for it on the bar again.
    jest
      .spyOn(HTMLElement.prototype, "scrollWidth", "get")
      .mockReturnValue(100);
    const words = part(element, "words");
    resized.filter(([on]) => on !== words).forEach(([, measure]) => measure());
    await flush();
    expect(element.hasAttribute("data-foot")).toBe(false);
  });

  it("goes when the pointer leaves", async () => {
    const element = await render({ cut: true });
    part(element, "words").dispatchEvent(new CustomEvent("mouseenter"));
    await flush();
    element.dispatchEvent(new CustomEvent("mouseleave"));
    await flush();
    expect(part(element, "whole")).toBeNull();
  });

  // One message at a time (c/barFit): the one behind is still read out, and nothing to press.
  it("behind another it is no stop for the keyboard, and its button goes until it is back", async () => {
    const notes = [];
    const heard = (event) => notes.push(event.detail);
    const element = await render({ cut: true, heard });
    const [note] = notes;
    expect(note.onlyWay).toBe(false);
    note.show(false);
    await flush();
    const button = element.shadowRoot.querySelector(".action");
    expect(button.hidden).toBe(true);
    expect(part(element, "words").tabIndex).toBe(-1);
    expect(element.textContent).toContain(SAID);
    note.show(true);
    await flush();
    expect(button.hidden).toBe(false);
    note.left = jest.fn();
    document.body.replaceChildren();
    expect(note.left).toHaveBeenCalledTimes(1);
  });

  it("is held while its words or button have focus, and let go for another frame or window", async () => {
    const inFront = jest.spyOn(document, "hasFocus").mockReturnValue(true);
    const notes = [];
    const element = await render({
      cut: true,
      heard: (event) => notes.push(event.detail)
    });
    const [note] = notes;
    note.freed = jest.fn();
    const button = element.querySelector("button");
    button.focus();
    expect(note.held).toBe(true);
    part(element, "words").focus();
    expect(note.held).toBe(true);
    expect(note.freed).not.toHaveBeenCalled();
    inFront.mockReturnValue(false);
    part(element, "words").blur();
    expect(note.held).toBe(false);
    expect(note.freed).toHaveBeenCalledTimes(1);
    button.focus();
    expect(note.held).toBe(true);
  });

  it("is accessible, cut and shown whole", async () => {
    const element = await render({ cut: true });
    part(element, "words").dispatchEvent(new CustomEvent("focus"));
    await flush();
    await expect(element).toBeAccessible();
  });
});
