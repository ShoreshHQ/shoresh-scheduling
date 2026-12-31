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
    el.urgent = false;
    el.shownClass = "note";
    await flush();
    el.shownClass = "";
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
    expect(line(el).getAttribute("aria-live")).toBe("assertive");
    el.urgent = false;
    await flush();
    expect(line(el).getAttribute("role")).toBe("status");
    expect(line(el).getAttribute("aria-live")).toBe("polite");
  });

  it("heard only unless shown, and then in the screen's own class", async () => {
    const el = make();
    await flush();
    expect(line(el).className).toBe("slds-assistive-text");
    el.visible = true;
    el.shownClass = "scheduler-refusal";
    await flush();
    expect(line(el).className).toBe("scheduler-refusal");
  });
});
