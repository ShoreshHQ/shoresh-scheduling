import { createElement } from "lwc";
import Dot from "c/dot";
import { flush } from "test-support/flush";

function render(props = {}) {
  const element = createElement("c-dot", { is: Dot });
  Object.assign(element, { label: "Not set up for Bunk 2", ...props });
  document.body.appendChild(element);
  return element;
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);
const tip = (element) => q(element, '[data-id="dot-tip"]');

describe("c-dot", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("shows no words, but screen readers read them", () => {
    const element = render();
    expect(tip(element)).toBeNull();
    const words = q(element, '[data-id="dot-words"]');
    expect(words.textContent).toBe("Not set up for Bunk 2");
    expect(words.className).toContain("slds-assistive-text");
    expect(q(element, ".dot").getAttribute("aria-hidden")).toBe("true");
  });

  it("hovering shows the words; leaving hides them", async () => {
    const element = render();
    q(element, '[data-id="dot"]').dispatchEvent(new CustomEvent("mouseenter"));
    await flush();
    expect(tip(element).textContent).toBe("Not set up for Bunk 2");
    // The tooltip repeats the assistive text, so screen readers skip it.
    expect(tip(element).parentElement.getAttribute("aria-hidden")).toBe("true");
    q(element, '[data-id="dot"]').dispatchEvent(new CustomEvent("mouseleave"));
    await flush();
    expect(tip(element)).toBeNull();
  });

  it("on its own it is a tab stop, and focus shows the words", async () => {
    const element = render({ focusable: true });
    const dot = q(element, '[data-id="dot"]');
    expect(dot.getAttribute("tabindex")).toBe("0");
    dot.dispatchEvent(new CustomEvent("focus"));
    await flush();
    expect(tip(element).textContent).toBe("Not set up for Bunk 2");
    dot.dispatchEvent(new CustomEvent("blur"));
    await flush();
    expect(tip(element)).toBeNull();
  });

  it("a tap shows the words and isn't taken as a click on the row", async () => {
    const element = render();
    const rowClick = jest.fn();
    element.addEventListener("click", rowClick);
    q(element, '[data-id="dot"]').click();
    await flush();
    expect(tip(element)).not.toBeNull();
    expect(rowClick).not.toHaveBeenCalled();
    q(element, '[data-id="dot"]').click();
    await flush();
    expect(tip(element)).toBeNull();
  });

  it("Escape closes the words, and stops there: it mustn't also close a typing box; they come back when the pointer next arrives", async () => {
    const element = render();
    const dot = q(element, '[data-id="dot"]');
    dot.dispatchEvent(new CustomEvent("mouseenter"));
    await flush();
    expect(tip(element)).not.toBeNull();
    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      cancelable: true
    });
    window.dispatchEvent(escape);
    await flush();
    expect(escape.defaultPrevented).toBe(true);
    expect(tip(element)).toBeNull();
    dot.dispatchEvent(new CustomEvent("mouseleave"));
    dot.dispatchEvent(new CustomEvent("mouseenter"));
    await flush();
    expect(tip(element)).not.toBeNull();
  });

  it("on touch, where a tap also counts as hovering, a second tap hides the words", async () => {
    const element = render();
    const dot = q(element, '[data-id="dot"]');
    dot.dispatchEvent(new CustomEvent("mouseenter"));
    dot.click();
    await flush();
    expect(tip(element)).not.toBeNull();
    dot.click();
    await flush();
    expect(tip(element)).toBeNull();
  });

  it("an overlap is drawn as two linked rings, not the same-name dot (not by colour alone)", () => {
    const element = render({
      label: "Overlaps another week",
      shape: "overlap"
    });
    expect(q(element, ".dot")).toBeNull();
    const mark = q(element, '[data-id="overlap-mark"]');
    expect(mark.querySelectorAll("circle").length).toBe(2);
    expect(mark.getAttribute("aria-hidden")).toBe("true");
    expect(q(element, '[data-id="dot-words"]').textContent).toBe(
      "Overlaps another week"
    );
    // The default stays the single dot.
    const plain = render();
    expect(q(plain, ".dot")).not.toBeNull();
    expect(q(plain, '[data-id="overlap-mark"]')).toBeNull();
  });
});
