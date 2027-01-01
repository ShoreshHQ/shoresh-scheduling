import { createElement, LightningElement } from "lwc";
import { pressed } from "c/pressed";
import { press, cursorNow } from "test-support/press";
import { flush } from "test-support/flush";

// A small screen: a heading, a search box the person can move to meanwhile, and a Save that,
// once its work is done, is drawn again as Try again or Done (the pressed button taken away).
class Screen extends LightningElement {}

/**
 * The screen is built by hand in its shadow root (plain DOM, as synthetic shadow gives
 * owner.template), so each case decides exactly which places exist after the work.
 */
function mount() {
  const element = createElement("c-pressed-screen", { is: Screen });
  document.body.appendChild(element);
  const add = (tag, attributes) => {
    const node = document.createElement(tag);
    Object.entries(attributes).forEach(([name, value]) =>
      node.setAttribute(name, value)
    );
    element.shadowRoot.appendChild(node);
  };
  add("h1", { tabindex: "-1", "data-heading": "" });
  add("input", { "data-id": "search" });
  add("button", { "data-id": "save" });
  return element;
}

const $ = (element, selector) => element.shadowRoot.querySelector(selector);
const settle = () => flush();

// A component's `this`: its host is what is connected; its template is what it draws.
const ownerOf = (element) => ({
  get isConnected() {
    return element.isConnected;
  },
  template: element.shadowRoot
});

/** Save's handler: when its work is done the button goes, and Try again or Done comes. */
function wire(element, outcome, { cursor, otherwise = "[data-heading]" } = {}) {
  const owner = ownerOf(element);
  const runs = [];
  const handler = (event) => {
    const button = event.currentTarget;
    const run = pressed(owner, event, {
      work: async () => {
        // A wait, as a server's answer takes: press() looks at the cursor during it.
        await flush();
        const result = await outcome();
        button.remove();
        const next = document.createElement("button");
        next.dataset.id = result ? "done" : "retry";
        next.textContent = result ? "Done" : "Try Again";
        next.addEventListener("click", handler);
        element.shadowRoot.appendChild(next);
        return result;
      },
      cursor:
        cursor ||
        ((result) => (result ? '[data-id="done"]' : '[data-id="retry"]')),
      otherwise
    });
    runs.push(run.catch(() => undefined));
  };
  $(element, '[data-id="save"]').addEventListener("click", handler);
  return runs;
}

afterEach(() => {
  while (document.body.firstChild) {
    document.body.removeChild(document.body.firstChild);
  }
});

describe("c/pressed", () => {
  it("CORE-6.43: refuses to run without being told where the cursor goes", () => {
    const owner = ownerOf(mount());
    const work = jest.fn();
    expect(() => pressed(owner, null, { work, otherwise: "h1" })).toThrow(
      /where the cursor goes after/
    );
    expect(() => pressed(owner, null, { work, cursor: () => null })).toThrow(
      /otherwise/
    );
    expect(() =>
      pressed(owner, null, { cursor: () => null, otherwise: "h1" })
    ).toThrow(/no work/);
    expect(() => pressed(owner, null)).toThrow();
    expect(work).not.toHaveBeenCalled();
  });

  it("CORE-6.43: after success the cursor is on the place the press named", async () => {
    const element = mount();
    wire(element, async () => true);
    const at = await press($(element, '[data-id="save"]'));
    expect(at.dataset.id).toBe("done");
  });

  it("CORE-6.43: after a failure the cursor is on its Try again", async () => {
    const element = mount();
    wire(element, async () => false);
    const at = await press($(element, '[data-id="save"]'));
    expect(at.dataset.id).toBe("retry");
  });

  it("CORE-6.43: the same failure again (Try again pressed again) still lands on a real place", async () => {
    const element = mount();
    wire(element, async () => false);
    const first = await press($(element, '[data-id="save"]'));
    const second = await press(first);
    expect(second.dataset.id).toBe("retry");
    const third = await press(second);
    expect(third.dataset.id).toBe("retry");
    expect(third).not.toBe(first);
  });

  it("CORE-6.43: work that throws: the cursor still gets its place, and the error is thrown again", async () => {
    const element = mount();
    const owner = ownerOf(element);
    const button = $(element, '[data-id="save"]');
    button.focus();
    const cursor = jest.fn(() => "[data-id=search]");
    const run = pressed(
      owner,
      { currentTarget: button },
      {
        work: async () => {
          button.remove();
          throw new Error("Offline.");
        },
        cursor,
        otherwise: "[data-heading]"
      }
    );
    await expect(run).rejects.toThrow("Offline.");
    expect(cursor).toHaveBeenCalledWith(undefined, expect.any(Error));
    expect(cursorNow().dataset.id).toBe("search");
  });

  it("CORE-6.43: the screen left meanwhile: nothing is done, and nothing thrown", async () => {
    const element = mount();
    const owner = ownerOf(element);
    const button = $(element, '[data-id="save"]');
    button.focus();
    const cursor = jest.fn(() => "[data-heading]");
    let finish;
    const run = pressed(
      owner,
      { currentTarget: button },
      {
        work: () => new Promise((resolve, reject) => (finish = reject)),
        cursor,
        otherwise: "[data-heading]"
      }
    );
    document.body.removeChild(element);
    finish(new Error("Offline."));
    await expect(run).resolves.toBeUndefined();
    expect(cursor).not.toHaveBeenCalled();
  });

  it("CORE-6.43: the place named gone afterwards: the cursor goes to the stated otherwise", async () => {
    const element = mount();
    wire(element, async () => true, { cursor: () => '[data-id="nowhere"]' });
    const at = await press($(element, '[data-id="save"]'));
    expect(at.hasAttribute("data-heading")).toBe(true);
  });

  it("CORE-6.43: no place named (null): the cursor goes to the stated otherwise", async () => {
    const element = mount();
    wire(element, async () => true, { cursor: () => null });
    const at = await press($(element, '[data-id="save"]'));
    expect(at.hasAttribute("data-heading")).toBe(true);
  });

  it("CORE-6.43: a cursor the person moved while the work ran stays where they put it", async () => {
    const element = mount();
    let finish;
    wire(element, () => new Promise((resolve) => (finish = resolve)));
    const save = $(element, '[data-id="save"]');
    save.focus();
    save.click();
    await settle();
    $(element, '[data-id="search"]').focus();
    finish(true);
    await settle();
    expect(cursorNow().dataset.id).toBe("search");
  });

  it("CORE-6.43: a cursor still on the pressed button (kept, not taken away) is moved", async () => {
    const element = mount();
    const owner = ownerOf(element);
    const button = $(element, '[data-id="save"]');
    button.focus();
    await pressed(
      owner,
      { currentTarget: button },
      {
        work: async () => true,
        cursor: () => '[data-id="search"]',
        otherwise: "[data-heading]"
      }
    );
    expect(cursorNow().dataset.id).toBe("search");
  });

  it("CORE-6.43: the place is looked for after the screen has drawn", async () => {
    const element = mount();
    const owner = ownerOf(element);
    const button = $(element, '[data-id="save"]');
    button.focus();
    const run = pressed(
      owner,
      { currentTarget: button },
      {
        work: async () => {
          // Drawn a few turns after the answer, as LWC draws a screen and its children.
          Promise.resolve()
            .then(() => undefined)
            .then(() => undefined)
            .then(() => undefined)
            .then(() => {
              const done = document.createElement("button");
              done.dataset.id = "done";
              element.shadowRoot.appendChild(done);
            });
          return true;
        },
        cursor: () => '[data-id="done"]',
        otherwise: "[data-heading]"
      }
    );
    await run;
    expect(cursorNow().dataset.id).toBe("done");
  });
});

describe("c/pressed while the work runs", () => {
  /** Save pressed; its work waits for finish(). */
  function pressSave() {
    const element = mount();
    const owner = ownerOf(element);
    const save = $(element, '[data-id="save"]');
    let finish;
    const work = jest.fn(() => new Promise((resolve) => (finish = resolve)));
    const handler = (event) =>
      pressed(owner, event, {
        work,
        cursor: () => '[data-id="search"]',
        otherwise: "[data-heading]"
      });
    save.addEventListener("click", handler);
    save.focus();
    save.click();
    return { element, save, work, finish: (r) => finish(r) };
  }

  it("CORE-6.43: the pressed button keeps the cursor while it works, not disabled, and says it is busy", async () => {
    const { save, finish } = pressSave();
    await settle();
    expect(cursorNow()).toBe(save);
    expect(save.disabled).toBe(false);
    expect(save.getAttribute("aria-disabled")).toBe("true");
    finish(true);
    await settle();
    expect(save.hasAttribute("aria-disabled")).toBe(false);
    expect(cursorNow().dataset.id).toBe("search");
  });

  it("CORE-6.43: pressing it again while it works does nothing", async () => {
    const { save, work, finish } = pressSave();
    await settle();
    save.click();
    save.click();
    await settle();
    expect(work).toHaveBeenCalledTimes(1);
    finish(true);
    await settle();
    save.focus();
    save.click();
    await settle();
    expect(work).toHaveBeenCalledTimes(2);
  });

  it("CORE-6.43: a busy mark the screen had before is put back after", async () => {
    const element = mount();
    const save = $(element, '[data-id="save"]');
    save.setAttribute("aria-disabled", "false");
    await pressed(
      ownerOf(element),
      { currentTarget: save },
      {
        work: async () => {
          expect(save.getAttribute("aria-disabled")).toBe("true");
        },
        cursor: () => null,
        otherwise: "[data-heading]"
      }
    );
    expect(save.getAttribute("aria-disabled")).toBe("false");
  });
});

describe("press() in tests", () => {
  it("CORE-6.43: fails when the cursor is on nothing while the work runs", async () => {
    const element = mount();
    const save = $(element, '[data-id="save"]');
    // The cursor dropped to the page for the whole wait (as a browser does from a disabled one).
    save.addEventListener("click", () => save.blur());
    await expect(press(save)).rejects.toThrow(
      /round 1, .*on nothing \(the button was blurred to nothing\)/
    );
  });

  it("CORE-6.43: fails when the button is disabled while the work runs (jsdom keeps the cursor on it)", async () => {
    const element = mount();
    const save = $(element, '[data-id="save"]');
    save.addEventListener("click", () => {
      save.disabled = true;
    });
    await expect(press(save)).rejects.toThrow(/round 1, .*was disabled/);
  });

  it("CORE-6.43: fails when the cursor ends on a disabled button", async () => {
    const element = mount();
    const save = $(element, '[data-id="save"]');
    const search = $(element, '[data-id="search"]');
    save.addEventListener("click", () =>
      flush().then(() => {
        search.focus();
        search.disabled = true;
      })
    );
    await expect(press(save)).rejects.toThrow(/which is disabled/);
  });

  it("refuses to press what the cursor can't be put on", async () => {
    const element = mount();
    const save = $(element, '[data-id="save"]');
    save.disabled = true;
    await expect(press(save)).rejects.toThrow(/can't be put on/);
  });

  it("CORE-6.43: fails when the button is taken away later in the wait, and says so", async () => {
    const element = mount();
    const save = $(element, '[data-id="save"]');
    // Taken away well into the work (as a list reread redraws it), never put back.
    save.addEventListener("click", () =>
      flush()
        .then(flush)
        .then(() => save.remove())
    );
    await expect(press(save)).rejects.toThrow(
      /round \d, .*on nothing \(the button was .*taken away/
    );
  });

  it("puts the cursor on the element before clicking, as a person does", async () => {
    const element = mount();
    const save = $(element, '[data-id="save"]');
    let focusedAtClick = null;
    save.addEventListener("click", () => (focusedAtClick = cursorNow()));
    await press(save);
    expect(focusedAtClick).toBe(save);
  });
});
