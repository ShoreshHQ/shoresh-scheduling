// The green Publish menu (Greg 2026-12-25): everything that takes the week out, its pop-overs
// (c-rail-sub) and their keys. Synthetic data only.
import { createElement } from "lwc";
import PublishMenu from "c/publishMenu";
import { buildTerms } from "c/terms";
import { flush } from "test-support/flush";

const OUT = {
  disabled: false,
  choices: [
    { kind: "week", label: "Whole week", options: [] },
    {
      kind: "day",
      label: "Day",
      options: [{ key: "2026-06-29", label: "Monday" }]
    }
  ]
};
const VERSIONS = {
  versions: [
    { id: "v1", name: "Before the trip", createdAt: "2026-06-20T14:04:00.000Z" }
  ],
  terms: buildTerms([])
};
const PUBLISHED = {
  at: "2026-10-18T14:04:00.000Z",
  word: "Published from Manual Build ",
  by: " by Pat",
  zone: "America/New_York",
  changedSince: false
};

async function render(props = {}) {
  const element = createElement("c-publish-menu", { is: PublishMenu });
  Object.assign(element, { out: OUT, versions: VERSIONS, ...props });
  document.body.appendChild(element);
  await flush();
  return element;
}
const q = (element, selector) => element.shadowRoot.querySelector(selector);
const inner = (node, id) => node.shadowRoot.querySelector(`[data-id="${id}"]`);
const word = (element) => inner(q(element, '[data-id="menu"]'), "button");
const row = (element, id) => inner(q(element, `[data-id="${id}"]`), "button");
const isOpen = (button) => button.getAttribute("aria-expanded") === "true";
async function click(target) {
  target.click();
  await flush();
}
async function key(target, name) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key: name, bubbles: true, composed: true })
  );
  await flush();
}
const heardFrom = (element, type) => {
  const heard = jest.fn();
  element.addEventListener(type, (event) => heard(event.detail));
  return heard;
};

describe("c-publish-menu", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("Publish comes first, then Print, Excel and Versions, each a row that opens beside it", async () => {
    const element = await render();
    await click(word(element));
    expect(isOpen(word(element))).toBe(true);
    const rows = [
      ...element.shadowRoot.querySelectorAll(
        '[data-id="publish"], [data-id="unpublish"], c-rail-sub'
      )
    ].map((one) => one.label || one.textContent.trim());
    expect(rows).toEqual(["Publish", "Print", "Excel", "Versions"]);
    ["print", "export"].forEach((id) =>
      expect(row(element, id).getAttribute("aria-haspopup")).toBe("menu")
    );
    // Versions has a box to type in, so it is read out as a dialog.
    expect(row(element, "versions-row").getAttribute("aria-haspopup")).toBe(
      "dialog"
    );
    await expect(element).toBeAccessible();
  });

  it("the open Versions box is not a child of the menu: a menu holds only rows (axe aria-required-children)", async () => {
    const element = await render();
    await click(word(element));
    await click(row(element, "versions-row"));
    expect(q(element, "c-versions")).not.toBeNull();
    await expect(element).toBeAccessible();
  });

  it("Versions is a button beside the menu's rows, not a row inside it; the arrow keys still reach it", async () => {
    const element = await render();
    await click(word(element));
    const menu = q(element, '[data-id="menu"]');
    const rows = menu.shadowRoot.querySelector('[role="menu"]');
    const versions = q(element, '[data-id="versions-row"]');
    // The rows' own slot holds Publish, Print and Excel; Versions is in the box's other slot.
    expect(versions.getAttribute("slot")).toBe("panel");
    expect(row(element, "versions-row").getAttribute("role")).toBeNull();
    expect(rows.querySelector("slot:not([name])")).not.toBeNull();
    expect(rows.querySelector('slot[name="panel"]')).toBeNull();
    await key(row(element, "export"), "ArrowDown");
    expect(element.shadowRoot.activeElement).toBe(versions);
  });

  describe("keys with the Versions button beside the rows", () => {
    async function opened() {
      const element = await render();
      await click(word(element));
      return element;
    }
    const active = (element) => element.shadowRoot.activeElement;
    const versionsButton = (element) => row(element, "versions-row");

    it("Down from Excel reaches Versions; Down from Versions wraps to Publish", async () => {
      const element = await opened();
      await key(row(element, "export"), "ArrowDown");
      expect(active(element)).toBe(q(element, '[data-id="versions-row"]'));
      await key(versionsButton(element), "ArrowDown");
      expect(active(element)).toBe(q(element, '[data-id="publish"]'));
    });

    it("Up from Versions goes back to Excel; Up from Publish wraps to Versions", async () => {
      const element = await opened();
      await key(versionsButton(element), "ArrowUp");
      expect(active(element)).toBe(q(element, '[data-id="export"]'));
      await key(q(element, '[data-id="publish"]'), "ArrowUp");
      expect(active(element)).toBe(q(element, '[data-id="versions-row"]'));
    });

    it("Home goes to Publish and End to Versions", async () => {
      const element = await opened();
      await key(row(element, "print"), "End");
      expect(active(element)).toBe(q(element, '[data-id="versions-row"]'));
      await key(versionsButton(element), "Home");
      expect(active(element)).toBe(q(element, '[data-id="publish"]'));
    });

    it("Escape on Versions shuts the menu and the word has focus", async () => {
      const element = await opened();
      await key(versionsButton(element), "Escape");
      expect(isOpen(word(element))).toBe(false);
      expect(active(element)).toBe(q(element, '[data-id="menu"]'));
    });

    it("Tab on Versions shuts the menu, as it does on every other row", async () => {
      const element = await opened();
      await key(versionsButton(element), "Tab");
      expect(isOpen(word(element))).toBe(false);
    });
  });

  it("Publish closes the menu even though its own click holds the row (the screen holds Publish while the server is asked)", async () => {
    const element = await render();
    // The screen holds Publish as soon as the click is heard, and Lightning draws that before
    // the menu's own listener hears the same click (real browser, 2026-12-26: the menu stayed
    // open under the question, and the next Enter closed it instead of opening the question).
    element.addEventListener("publish", () => {
      q(element, '[data-id="publish"]').disabled = true;
    });
    await click(word(element));
    expect(isOpen(word(element))).toBe(true);
    await click(q(element, '[data-id="publish"]'));
    expect(isOpen(word(element))).toBe(false);
  });

  it("a week that can't be published yet still prints and lists its versions", async () => {
    const element = await render({ held: true });
    expect(q(element, '[data-id="publish"]').disabled).toBe(true);
    expect(word(element).disabled).toBe(false);
    expect(row(element, "print").disabled).toBe(false);
    expect(row(element, "versions-row").disabled).toBe(false);
  });

  it("a published week says when, and offers Unpublish; changed since, the button carries the mark", async () => {
    const element = await render({ label: "Published", published: PUBLISHED });
    expect(word(element).textContent.trim()).toBe("Published");
    expect(q(element, '[data-id="published"]').textContent).toContain("by Pat");
    expect(q(element, '[data-id="menu"]').mark).toBe(false);
    const unpublish = heardFrom(element, "unpublish");
    await click(q(element, '[data-id="unpublish"]'));
    expect(unpublish).toHaveBeenCalledTimes(1);
    element.published = { ...PUBLISHED, changedSince: true };
    await flush();
    expect(q(element, '[data-id="menu"]').mark).toBe(true);
    expect(q(element, '[data-id="changed-since"]').label).toBe("Changed since");
  });

  it.each([
    ["print", "print"],
    ["export", "excel"]
  ])("%s takes out the whole week, or one day", async (id, way) => {
    const element = await render();
    const takeout = heardFrom(element, "takeout");
    await click(word(element));
    await click(row(element, id));
    const sub = q(element, `[data-id="${id}"]`);
    await click(sub.querySelector('[data-id="week"]'));
    expect(takeout).toHaveBeenLastCalledWith(
      expect.objectContaining({ way, kind: "week" })
    );
    expect(isOpen(word(element))).toBe(false);
    await click(word(element));
    await click(row(element, id));
    await click(sub.querySelector(".kind-row"));
    // Opening a kind keeps the menu open.
    expect(isOpen(word(element))).toBe(true);
    await click(sub.querySelector(".options [data-value]"));
    expect(takeout).toHaveBeenLastCalledWith(
      expect.objectContaining({ way, kind: "day", key: "2026-06-29" })
    );
  });

  it("nothing to take out holds Print and Excel", async () => {
    const element = await render({ out: null });
    expect(row(element, "print").disabled).toBe(true);
    expect(row(element, "export").disabled).toBe(true);
  });

  it("Right opens a row's pop-over; Left, then Escape, go back one step at a time", async () => {
    const element = await render();
    await click(word(element));
    await key(row(element, "print"), "ArrowRight");
    expect(isOpen(row(element, "print"))).toBe(true);
    const first = q(element, '[data-id="print"] [data-id="week"]');
    expect(element.shadowRoot.activeElement).toBe(first);
    await key(first, "ArrowLeft");
    expect(isOpen(row(element, "print"))).toBe(false);
    expect(isOpen(word(element))).toBe(true);
    await key(row(element, "print"), "ArrowRight");
    await key(first, "Escape");
    expect(isOpen(row(element, "print"))).toBe(false);
    expect(isOpen(word(element))).toBe(true);
    await key(row(element, "print"), "Escape");
    expect(isOpen(word(element))).toBe(false);
  });

  it("only one pop-over is open; the pointer passing over another row closes nothing", async () => {
    const element = await render();
    await click(word(element));
    await click(row(element, "print"));
    row(element, "versions-row").dispatchEvent(
      new CustomEvent("mouseenter", { bubbles: true })
    );
    await flush();
    expect(isOpen(row(element, "print"))).toBe(true);
    await click(row(element, "export"));
    expect(isOpen(row(element, "print"))).toBe(false);
    expect(isOpen(row(element, "export"))).toBe(true);
  });

  it("hands on everything the Versions list asks of the screen", async () => {
    const element = await render();
    await click(word(element));
    await click(row(element, "versions-row"));
    const list = q(element, "c-versions");
    expect(list.versions).toEqual(VERSIONS.versions);
    for (const type of ["open", "rename", "delete", "save", "apply", "copy"]) {
      const heard = heardFrom(element, type);
      list.dispatchEvent(new CustomEvent(type, { detail: { id: "v1" } }));
      expect(heard).toHaveBeenCalledWith({ id: "v1" });
    }
  });
});
