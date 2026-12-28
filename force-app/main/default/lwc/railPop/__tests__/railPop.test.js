import { createElement } from "lwc";
import RailPop from "c/railPop";
import RailPopFixture from "c/railPopFixture";
import { flush } from "test-support/flush";

function page() {
  const element = createElement("c-rail-pop-fixture", { is: RailPopFixture });
  document.body.appendChild(element);
  return element;
}

const q = (element, selector) => element.shadowRoot.querySelector(selector);
const menuOf = (element) => q(element, '[data-id="edit-menu"]');
const word = (element) =>
  menuOf(element).shadowRoot.querySelector('[data-id="button"]');
const pop = (element) =>
  menuOf(element).shadowRoot.querySelector('[data-id="pop"]');
/** The element keyboard focus is on, inside the page (its rows are the page's own). */
const chosen = (element) => q(element, '[data-id="chosen"]').textContent;
const ones = (element) => q(element, '[data-id="ones"]').textContent;
const focused = (element) => element.shadowRoot.activeElement;
const key = (target, name, extra = {}) =>
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: name,
      bubbles: true,
      composed: true,
      ...extra
    })
  );

describe("c-rail-pop", () => {
  afterEach(() => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }
  });

  it("is one rail item: a word and its chevron, never raised while closed", async () => {
    const element = createElement("c-rail-pop", {
      is: RailPop
    });
    element.label = "Versions";
    document.body.appendChild(element);
    await flush();
    const button = element.shadowRoot.querySelector('[data-id="button"]');
    expect(button.textContent.trim()).toBe("Versions");
    expect(button.className).toBe("scheduler-item");
    expect(button.querySelector("svg.scheduler-chevron")).not.toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(element.shadowRoot.querySelector('[data-id="pop"]').hidden).toBe(
      true
    );
    await expect(element).toBeAccessible();
  });

  it("says a cut word in full with focus or the pointer on it; Escape puts it away", async () => {
    const element = createElement("c-rail-pop", { is: RailPop });
    element.label = "Specialty Camps";
    document.body.appendChild(element);
    const button = element.shadowRoot.querySelector('[data-id="button"]');
    const whole = () => element.shadowRoot.querySelector('[data-id="whole"]');
    const drawn = { scrollWidth: 95, clientWidth: 95 };
    const label = button.querySelector(".label");
    ["scrollWidth", "clientWidth"].forEach((side) =>
      Object.defineProperty(label, side, { get: () => drawn[side] })
    );
    button.focus();
    await flush();
    expect(whole()).toBeNull();
    // On a phone only its arrow may be left.
    drawn.clientWidth = 0;
    button.dispatchEvent(new CustomEvent("mouseenter"));
    await flush();
    expect(whole().textContent).toBe("Specialty Camps");
    // Only the pointer is on it: focus is somewhere else.
    button.blur();
    key(document.body, "Escape");
    await flush();
    expect(whole()).toBeNull();
    button.focus();
    await flush();
    expect(whole().textContent).toBe("Specialty Camps");
  });

  // A long program, set or "Assign against" name ran past the rail and scrolled the page at
  // 1440, 768 and on a phone (UI pass, 2026-11-10): a picker's choice now stops at a limit.
  it("a picker's long choice ends in … at the picker's limit, so the rail keeps to the frame", async () => {
    const element = createElement("c-rail-pop", {
      is: RailPop
    });
    element.label =
      "Day Camp Kindergarten Through Second Grade Explorers Program · Generated Schedule";
    document.body.appendChild(element);
    await flush();
    const label = element.shadowRoot.querySelector('[data-id="button"] .label');
    expect(label.textContent).toBe(element.label);
    const css = (bundle) =>
      require("fs").readFileSync(
        require("path").join(__dirname, `../../${bundle}/${bundle}.css`),
        "utf8"
      );
    const rule = css("railPop").match(/\.label\s*{[^}]*}/)[0];
    expect(rule).toMatch(/max-width: var\(--scheduler-pop-label-max, none\);/);
    expect(rule).toMatch(/text-overflow: ellipsis;/);
    expect(css("railPicker")).toMatch(
      /--scheduler-pop-label-max: var\(\s*--scheduler-bar-label-max,\s*min\(20em, calc\(100vw - 10rem\)\)\s*\);/
    );
    // Open, the menu shows each name whole, wrapping inside the screen.
    expect(css("railPop").match(/\.pop\s*{[^}]*}/)[0]).toMatch(
      /max-width: var\(--scheduler-pop-across, var\(--scheduler-pop-max, none\)\);/
    );
    expect(css("railPicker")).toMatch(
      /--scheduler-pop-max: min\(32em, calc\(100vw - 4rem\)\);/
    );
    expect(css("railPicker").match(/\.scheduler-pop-row\s*{[^}]*}/)[0]).toMatch(
      /white-space: normal;/
    );
    // Where a rail opens its menus across itself (narrow screens), the menu keeps the rail's width.
    for (const rail of ["scheduleBar"]) {
      expect(css(rail)).toMatch(
        /--scheduler-pop-host: static;\s*--scheduler-pop-across: none;/
      );
    }
  });

  it("a count is set as a value, with the needs-a-look mark before it", async () => {
    const element = createElement("c-rail-pop", {
      is: RailPop
    });
    Object.assign(element, { label: "of 35 placed", count: 29, mark: true });
    document.body.appendChild(element);
    await flush();
    const button = element.shadowRoot.querySelector('[data-id="button"]');
    expect(button.querySelector("b").textContent).toBe("29");
    expect(button.textContent.replace(/\s+/g, " ").trim()).toBe(
      "29of 35 placed"
    );
    const mark = button.querySelector(".scheduler-look-mark");
    expect(mark.getAttribute("aria-hidden")).toBe("true");
  });

  it("opens as a menu on its first row, and is raised while open", async () => {
    const element = page();
    await flush();
    word(element).click();
    await flush();
    expect(word(element).getAttribute("aria-expanded")).toBe("true");
    expect(word(element).getAttribute("aria-haspopup")).toBe("menu");
    expect(word(element).className).toContain("scheduler-raised");
    expect(pop(element).hidden).toBe(false);
    // The menu is its rows alone, inside the drawn box, so a box beside them (slot="panel")
    // is never a child of the menu.
    const rows = pop(element).querySelector('[data-id="rows"]');
    expect(rows.getAttribute("role")).toBe("menu");
    // A real box, not display: contents, which not every browser keeps the role on.
    expect(rows.getAttribute("style")).toBeNull();
    expect(pop(element).getAttribute("role")).toBeNull();
    expect(focused(element).dataset.id).toBe("one");
    await expect(element).toBeAccessible();
  });

  it("Down and Up move past a held row, and wrap; Home and End go to the ends", async () => {
    const element = page();
    await flush();
    key(word(element), "ArrowDown");
    await flush();
    expect(focused(element).dataset.id).toBe("one");
    key(focused(element), "ArrowDown");
    expect(focused(element).dataset.id).toBe("more");
    key(focused(element), "ArrowDown");
    expect(focused(element).dataset.id).toBe("three");
    key(focused(element), "ArrowDown");
    expect(focused(element).dataset.id).toBe("one");
    key(focused(element), "ArrowUp");
    expect(focused(element).dataset.id).toBe("three");
    key(focused(element), "Home");
    expect(focused(element).dataset.id).toBe("one");
    key(focused(element), "End");
    expect(focused(element).dataset.id).toBe("three");
  });

  it("Up on the word opens it on the last row", async () => {
    const element = page();
    await flush();
    key(word(element), "ArrowUp");
    await flush();
    expect(focused(element).dataset.id).toBe("three");
  });

  it("Escape closes it with focus back on the word", async () => {
    const element = page();
    await flush();
    word(element).click();
    await flush();
    key(focused(element), "Escape");
    await flush();
    expect(pop(element).hidden).toBe(true);
    expect(word(element).getAttribute("aria-expanded")).toBe("false");
    expect(focused(element)).toBe(menuOf(element));
    expect(menuOf(element).shadowRoot.activeElement).toBe(word(element));
  });

  it("choosing a row does its work, says select with its value, and closes on the word", async () => {
    const element = page();
    await flush();
    word(element).click();
    await flush();
    q(element, '[data-id="three"]').click();
    await flush();
    expect(chosen(element)).toBe("three");
    expect(pop(element).hidden).toBe(true);
    expect(menuOf(element).shadowRoot.activeElement).toBe(word(element));
    // A row with its own onclick does its own work.
    word(element).click();
    await flush();
    q(element, '[data-id="one"]').click();
    await flush();
    expect(ones(element)).toBe("1");
    expect(chosen(element)).toBe("three");
  });

  it("a row that opens rows under it keeps the menu open", async () => {
    const element = page();
    await flush();
    word(element).click();
    await flush();
    q(element, '[data-id="more"]').click();
    await flush();
    expect(pop(element).hidden).toBe(false);
    expect(q(element, '[data-id="m1"]')).not.toBeNull();
    q(element, '[data-id="m1"]').click();
    await flush();
    expect(chosen(element)).toBe("m1");
    expect(pop(element).hidden).toBe(true);
  });

  it("a click outside closes it", async () => {
    const element = page();
    await flush();
    word(element).click();
    await flush();
    q(element, '[data-id="after"]').click();
    await flush();
    expect(pop(element).hidden).toBe(true);
  });

  it("Tab closes it", async () => {
    const element = page();
    await flush();
    word(element).click();
    await flush();
    key(focused(element), "Tab");
    await flush();
    expect(pop(element).hidden).toBe(true);
  });

  it("a held menu doesn't open", async () => {
    const element = createElement("c-rail-pop", {
      is: RailPop
    });
    Object.assign(element, { label: "Edit", menu: true, disabled: true });
    document.body.appendChild(element);
    await flush();
    const button = element.shadowRoot.querySelector('[data-id="button"]');
    expect(button.disabled).toBe(true);
    key(button, "ArrowDown");
    await flush();
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("CORE-6.40: held for a moment, it keeps the focus and says why, and opens nothing", async () => {
    const element = createElement("c-rail-pop", {
      is: RailPop
    });
    Object.assign(element, { label: "Week 1", menu: true });
    document.body.appendChild(element);
    await flush();
    const button = element.shadowRoot.querySelector('[data-id="button"]');
    button.focus();
    Object.assign(element, { disabled: true, heldFor: "One moment." });
    await flush();
    expect(element.shadowRoot.activeElement).toBe(button);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    const why = element.shadowRoot.querySelector('[data-id="held"]');
    expect(why.textContent).toBe("One moment.");
    expect(button.getAttribute("aria-describedby")).toBe(why.id);
    button.click();
    key(button, "ArrowDown");
    await flush();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    await expect(element).toBeAccessible();
    element.disabled = false;
    await flush();
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    button.click();
    await flush();
    expect(button.getAttribute("aria-expanded")).toBe("true");
  });
});
