import { createElement } from "lwc";
import Said from "c/said";

const flush = () => Promise.resolve();

function make(props = {}) {
  const el = createElement("c-said", { is: Said });
  Object.assign(el, props);
  document.body.appendChild(el);
  return el;
}

const line = (el) => el.shadowRoot.querySelector('[data-id="said"]');

afterEach(() => {
  while (document.body.firstChild) document.body.firstChild.remove();
});

describe("c-said", () => {
  it("CORE-6.42: the same words said again change what the live region holds, so they are read again", async () => {
    const el = make();
    el.say("Couldn't clear. Try again.");
    await flush();
    const first = line(el).textContent;
    el.say("Couldn't clear. Try again.");
    await flush();
    const second = line(el).textContent;
    el.say("Couldn't clear. Try again.");
    await flush();
    expect(second).not.toBe(first);
    expect(line(el).textContent).toBe(first);
    expect(first.trim()).toBe("Couldn't clear. Try again.");
    expect(second.replace(/\u00a0$/, "")).toBe("Couldn't clear. Try again.");
    expect(el.saying).toBe("Couldn't clear. Try again.");
  });

  it("CORE-6.42: drawn again without anything happening, it says nothing new", async () => {
    const el = make();
    el.say("Saved.");
    await flush();
    const said = line(el).textContent;
    // Anything that draws it again: a property set to what it already is, a class changed.
    el.urgent = true;
    await flush();
    el.urgent = false;
    await flush();
    expect(line(el).textContent).toBe(said);
  });

  it("CORE-6.42: cleared, it holds nothing to read", async () => {
    const el = make();
    el.say("Saved.");
    await flush();
    el.clear();
    await flush();
    expect(line(el).textContent).toBe("");
    expect(el.saying).toBe("");
  });

  it("a problem is read at once; anything else when the reader is free", async () => {
    const el = make({ urgent: true });
    await flush();
    expect(line(el).getAttribute("role")).toBe("alert");
    // An alert speaks by itself; aria-live on it too is read twice by some readers.
    expect(line(el).hasAttribute("aria-live")).toBe(false);
    el.urgent = false;
    await flush();
    expect(line(el).getAttribute("role")).toBe("status");
    expect(line(el).getAttribute("aria-live")).toBe("polite");
  });

  it("CORE-6.42: two says before the page is drawn again can't cancel each other out", async () => {
    const el = make();
    el.say("Saved.");
    await flush();
    el.say("Saved.");
    await flush();
    const onPage = line(el).textContent;
    el.say("Cedar saved");
    el.say("Saved.");
    await flush();
    expect(line(el).textContent).not.toBe(onPage);
    expect(el.saying).toBe("Saved.");
  });

  it("is heard only, never shown", async () => {
    const el = make();
    await flush();
    expect(line(el).className).toBe("slds-assistive-text");
  });
});
